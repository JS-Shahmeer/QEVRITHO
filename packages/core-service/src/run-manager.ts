import {
  AgentRun,
  type AgentEngine,
  type AgentEngineSession,
  type AgentLimits,
  type AgentLlm,
  type LlmAnswer,
  type LlmQuestion,
} from '@qevritho/agent';
import { estimateCostUsdMicros, routeRole, withUsageRecording } from '@qevritho/ai-providers';
import {
  canTransitionRun,
  isTerminalRunState,
  RunBudget,
  type LLMProvider,
  type RunSecrets,
  type RunStartInput,
  type RunState,
  type TestRun,
} from '@qevritho/contracts';
import {
  AgentRepository,
  ApprovalsRepository,
  ProjectsRepository,
  ProvidersRepository,
  RunsRepository,
  type Db,
} from '@qevritho/database';
import {
  localHost,
  WorkerHost,
  type ScopePolicy,
  type WorkerHostOptions,
  type WorkerLauncher,
} from '@qevritho/engine-sdk';
import { BudgetMeter } from '@qevritho/safety';
import { QevError, Redactor, type QevLogger } from '@qevritho/shared';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EvidenceService } from './evidence-handlers.js';
import type { LlmProviderFactory } from './provider-handlers.js';
import { DbRunStore } from './run-store.js';
import type { SafetyService } from './safety-handlers.js';

/** A browser engine for one run, and how to shut it down. Tests pass a fake. */
export interface RunEngine extends AgentEngine {
  dispose(): Promise<void>;
}

export interface RunEngineRequest {
  runId: string;
  artifactsDir: string;
  scope: ScopePolicy;
  /** Answers `secret:NAME` requests from the engine. */
  resolveSecret: (ref: string) => string;
  onScreencast: (base64: string) => void;
}

export type RunEngineFactory = (request: RunEngineRequest) => Promise<RunEngine>;

export interface RunManagerOptions {
  db: Db;
  now: () => number;
  logger: QevLogger;
  dataDir: string | undefined;
  emit: (topic: string, payload: unknown) => void;
  evidence: EvidenceService;
  safety: SafetyService;
  createProvider: LlmProviderFactory;
  engine?: RunEngineFactory;
  /** How engine workers are started (the desktop app asks main). Default: child processes. */
  launchWorker?: WorkerLauncher;
  /** Smaller limits for tests. */
  limits?: Partial<AgentLimits>;
}

const VIEWPORT = '1366x768';

/** Where the browser engine worker's entry is (main only starts a worker from this file). */
export function browserWorkerEntry(): string {
  return fileURLToPath(import.meta.resolve('@qevritho/engine-browser/worker'));
}

export interface WorkerEngineOptions {
  logger: QevLogger;
  toolsDir: string;
  entry?: string;
  launcher?: WorkerLauncher;
}

/** Starts a browser engine worker, with the launcher when there is one. */
export function startBrowserWorker(
  options: WorkerEngineOptions,
  hooks: Pick<WorkerHostOptions, 'resolveSecret' | 'onEvent'>,
): Promise<WorkerHost> {
  return WorkerHost.launch({
    entry: options.entry ?? browserWorkerEntry(),
    logger: options.logger,
    ...(options.launcher === undefined ? {} : { launcher: options.launcher }),
    ...hooks,
  });
}

/** Where on-demand tools (the downloaded Chromium) live. */
export function toolsDirFor(dataDir: string | undefined): string {
  return join(dataDir ?? tmpdir(), 'tools');
}

/** The real engine: the browser engine in its own worker process. */
export function workerEngineFactory(options: WorkerEngineOptions): RunEngineFactory {
  return async (request) => {
    const host = await startBrowserWorker(options, {
      resolveSecret: (_sessionId, ref) => Promise.resolve(request.resolveSecret(ref)),
      onEvent: (_sessionId, event) => {
        if (event.type !== 'screencast') return;
        const frame = event.data as { base64?: unknown };
        if (typeof frame.base64 === 'string') request.onScreencast(frame.base64);
      },
    });
    try {
      const report = await host.detect(localHost(options.toolsDir));
      if (report.status !== 'ok') {
        throw new QevError(
          'unavailable',
          report.remediation ?? 'No supported browser was found on this computer.',
        );
      }
    } catch (error) {
      await host.kill();
      throw error;
    }
    return {
      browser: 'chromium',
      viewport: VIEWPORT,
      open: async (): Promise<AgentEngineSession> => {
        const sessionId = await host.openSession({
          runId: request.runId,
          artifactsDir: request.artifactsDir,
          scope: request.scope,
          options: { toolsDir: options.toolsDir },
        });
        // Low-rate frames for the live agent screen. Passive, and not one of the agent's actions.
        await host
          .act(sessionId, 'browser.screencast', { action: 'start', fps: 2 })
          .catch(() => undefined);
        return {
          act: (capability, input, signal) => host.act(sessionId, capability, input, signal),
          close: () => host.closeSession(sessionId).catch(() => undefined),
        };
      },
      dispose: async () => {
        await host.shutdown(2_000).catch(() => undefined);
        await host.kill();
      },
    };
  };
}

/** The AI for one run, with the key main decrypted. Every call is recorded with the run's session. */
class ProviderLlm implements AgentLlm {
  constructor(
    private readonly provider: LLMProvider,
    private readonly providerId: string,
    private readonly providers: ProvidersRepository,
  ) {}

  async ask(question: LlmQuestion, signal: AbortSignal): Promise<LlmAnswer> {
    const route = routeRole(question.role, this.providers.assignments());
    if (route.providerId !== this.providerId) {
      throw new Error('This role uses another AI provider, which this run has no key for.');
    }
    let structured: unknown;
    let usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
    let failure: string | undefined;
    for await (const event of this.provider.generate(
      {
        role: question.role,
        purpose: question.purpose,
        system: question.system,
        messages: [{ role: 'user', content: question.content }],
        responseSchema: question.schema,
        maxOutputTokens: question.maxOutputTokens,
        ...(route.effort === undefined ? {} : { effort: route.effort }),
      },
      route.modelId,
      signal,
    )) {
      if (event.type === 'error') failure = event.message;
      if (event.type === 'done') {
        structured = event.structured;
        usage = { ...event.usage, cacheWriteTokens: event.usage.cacheWriteTokens ?? 0 };
        if (event.stopReason === 'refused') failure = 'The model declined to answer.';
        if (event.stopReason === 'max_tokens') failure = 'The answer was cut off.';
      }
    }
    if (failure !== undefined) throw new Error(failure);
    if (structured === undefined) throw new Error('The answer had no structured part.');
    return {
      value: structured,
      usage: {
        inputTokens: usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens,
        outputTokens: usage.outputTokens,
        costUsd: (estimateCostUsdMicros(route.modelId, usage) ?? 0) / 1_000_000,
      },
    };
  }
}

interface LiveRun {
  /** Set once the engine is ready; until then pause and stop are remembered. */
  agent?: AgentRun;
  store?: DbRunStore;
  stopRequested: boolean;
  done: Promise<void>;
}

/** Run states an agent can pick up again (after a pause, or after the app was closed). */
const RESUMABLE: readonly RunState[] = ['paused', 'planning', 'awaiting_approval', 'reporting'];

/**
 * Starts and controls agent runs (work package 13). One worker process per run; the run's secrets
 * live in memory only while it runs and are masked in its evidence.
 */
export class RunManager {
  readonly #o: RunManagerOptions;
  readonly #runs: RunsRepository;
  readonly #projects: ProjectsRepository;
  readonly #providers: ProvidersRepository;
  readonly #agentRepo: AgentRepository;
  readonly #approvals: ApprovalsRepository;
  readonly #engine: RunEngineFactory;
  readonly #live = new Map<string, LiveRun>();
  #closing = false;

  constructor(options: RunManagerOptions) {
    this.#o = options;
    this.#runs = new RunsRepository(options.db, options.now);
    this.#projects = new ProjectsRepository(options.db, options.now);
    this.#providers = new ProvidersRepository(options.db, options.now);
    this.#agentRepo = new AgentRepository(options.db, options.now);
    this.#approvals = new ApprovalsRepository(options.db, options.now);
    this.#engine =
      options.engine ??
      workerEngineFactory({
        logger: options.logger,
        toolsDir: toolsDirFor(options.dataDir),
        ...(options.launchWorker === undefined ? {} : { launcher: options.launchWorker }),
      });
  }

  /** What main must decrypt before a run on this environment starts. */
  secretsFor(environmentId: string) {
    let provider: { providerId: string; kind: 'anthropic'; secretId: string } | null = null;
    try {
      const route = routeRole('default', this.#providers.assignments());
      const { secretId, kind } = this.#providers.secretOf(route.providerId);
      if (secretId !== null && kind === 'anthropic') {
        provider = { providerId: route.providerId, kind, secretId };
      }
    } catch {
      // No AI set up: the agent runs by its rules alone.
    }
    return { provider, login: this.#projects.loginSecretsOf(environmentId) };
  }

  begin(input: RunStartInput, secrets: RunSecrets): TestRun {
    if (input.mode === 'replay') {
      throw new QevError('unavailable', 'Replaying saved scenarios is not implemented yet.');
    }
    this.#projects.requireRunnable(input.projectId, input.environmentId);
    const run = this.#runs.create({
      projectId: input.projectId,
      environmentId: input.environmentId,
      mode: input.mode,
      trigger: 'user',
      ...(input.objective === undefined || input.objective === ''
        ? {}
        : { objective: input.objective }),
      ...(input.budget === undefined ? {} : { budget: definedOnly(input.budget) }),
    });
    this.#start(run, secrets, undefined);
    return run;
  }

  resume(runId: string, secrets: RunSecrets): TestRun {
    const live = this.#live.get(runId);
    if (live !== undefined) {
      live.agent?.resume();
      return this.#runs.get(runId);
    }
    const run = this.#runs.get(runId);
    if (!RESUMABLE.includes(run.state)) {
      throw new QevError('conflict', `This run can't be resumed: it is ${run.state}.`);
    }
    this.#start(run, secrets, this.#agentRepo.checkpoint(runId));
    return this.#runs.get(runId);
  }

  pause(runId: string): TestRun {
    const live = this.#live.get(runId);
    if (live?.agent === undefined) throw new QevError('conflict', 'This run is not running yet.');
    live.agent.pause();
    return this.#runs.get(runId);
  }

  async stop(runId: string): Promise<TestRun> {
    const live = this.#live.get(runId);
    if (live !== undefined) {
      live.stopRequested = true;
      live.agent?.stop();
      await live.done;
      return this.#runs.get(runId);
    }
    const run = this.#runs.get(runId);
    if (isTerminalRunState(run.state)) return run;
    if (run.state === 'reporting') {
      this.#runs.setOutcome(runId, 'incomplete', 'Stopped before the report was written.');
      return this.#transition(runId, 'failed', 'Stopped by you');
    }
    this.#approvals.expirePending(runId);
    this.#runs.setOutcome(runId, 'incomplete', 'Stopped before the run finished.');
    return this.#transition(runId, 'cancelled', 'Stopped by you');
  }

  /**
   * After the app restarted: a run that never really started is cancelled; one that was working is
   * paused, so the user can resume it. Planning, approvals and reports carry on when resumed.
   */
  recover(): void {
    for (const run of this.#runs.unfinished()) {
      if (this.#live.has(run.id)) continue;
      if (run.state === 'queued' || run.state === 'initializing') {
        this.#runs.setOutcome(run.id, 'incomplete', 'QEVRITHO closed before the run started.');
        this.#transition(run.id, 'cancelled', 'QEVRITHO closed before the run started');
      } else if (['exploring', 'running', 'investigating'].includes(run.state)) {
        this.#transition(run.id, 'paused', 'QEVRITHO closed during the run');
      }
    }
  }

  isLive(runId: string): boolean {
    return this.#live.has(runId);
  }

  /** Waits for a run started here to end (tests). */
  async settled(runId: string): Promise<void> {
    await this.#live.get(runId)?.done;
  }

  /**
   * The app is closing: freeze every run where it is (no more writes), and end the engines. The
   * runs are paused by `recover()` on the next start.
   */
  async shutdown(): Promise<void> {
    this.#closing = true;
    const live = [...this.#live.values()];
    for (const run of live) {
      run.store?.freeze();
      run.stopRequested = true;
      run.agent?.stop();
    }
    await Promise.all(live.map((r) => r.done));
  }

  #transition(runId: string, to: RunState, reason: string): TestRun {
    const run = this.#runs.transition(runId, to, reason);
    this.#o.emit('run.state', { runId, state: run.state, at: this.#o.now() });
    return run;
  }

  #start(run: TestRun, secrets: RunSecrets, checkpoint: unknown): void {
    if (this.#closing) throw new QevError('unavailable', 'QEVRITHO is closing.');
    const { project, environments } = this.#projects.get(run.projectId);
    const environment = environments.find((e) => e.id === run.environmentId);
    if (environment === undefined) throw new QevError('not_found', 'Environment not found.');
    const scope = this.#projects.requireRunnable(run.projectId, run.environmentId);

    const redactor = new Redactor();
    const secretValues = new Map<string, string>();
    if (secrets.login !== undefined) {
      secretValues.set('secret:login.username', secrets.login.username);
      secretValues.set('secret:login.password', secrets.login.password);
      redactor.addSecret(secrets.login.password);
      redactor.addSecret(secrets.login.username);
    }
    if (secrets.apiKey !== undefined) redactor.addSecret(secrets.apiKey);

    let llm: AgentLlm | undefined;
    const ai = this.secretsFor(run.environmentId).provider;
    if (secrets.apiKey !== undefined && ai !== null) {
      const sessionId = this.#agentRepo.sessionOf(run.id);
      const provider = withUsageRecording(
        this.#o.createProvider(ai.kind, secrets.apiKey),
        ai.providerId,
        (call) => this.#providers.recordCall({ ...call, agentSessionId: sessionId }),
        this.#o.now,
      );
      llm = new ProviderLlm(provider, ai.providerId, this.#providers);
    }

    const budget = new BudgetMeter(
      RunBudget.parse(run.budget),
      run.usage,
      this.#o.now(),
      this.#o.now,
    );
    const gate = this.#o.safety.gateFor(run.projectId, run.environmentId, budget);
    let store: DbRunStore | undefined;
    let engine: RunEngine | undefined;
    let artifactsDir: string | undefined;

    const entry: LiveRun = { stopRequested: false, done: Promise.resolve() };
    this.#live.set(run.id, entry);
    const done = (async () => {
      try {
        artifactsDir = await mkdtemp(join(tmpdir(), 'qev-run-'));
        store = new DbRunStore({
          db: this.#o.db,
          now: this.#o.now,
          runId: run.id,
          projectId: run.projectId,
          environmentId: run.environmentId,
          artifactsDir,
          evidence: this.#o.evidence,
          safety: this.#o.safety,
          redactor,
          browser: 'chromium',
          viewport: VIEWPORT,
          emit: this.#o.emit,
        });
        entry.store = store;
        engine = await this.#engine({
          runId: run.id,
          artifactsDir,
          scope: { allowedOrigins: scope.allowedOrigins, excludedPaths: scope.excludedPaths },
          resolveSecret: (ref) => {
            const value = secretValues.get(ref);
            if (value === undefined)
              throw new QevError('not_found', 'No saved value for that secret.');
            return value;
          },
          onScreencast: (base64) => {
            this.#o.emit('run.screencast', { runId: run.id, mime: 'image/jpeg', base64 });
          },
        });
        const agent = new AgentRun({
          config: {
            runId: run.id,
            mode: run.mode,
            ...(run.objective === undefined ? {} : { objective: run.objective }),
            baseUrl: environment.baseUrl,
            secretNames: secrets.login === undefined ? [] : ['login.username', 'login.password'],
            ...(this.#o.limits === undefined ? {} : { limits: this.#o.limits }),
          },
          engine,
          ...(llm === undefined ? {} : { llm }),
          store,
          gate,
          budget,
          ...(checkpoint === undefined ? {} : { checkpoint }),
          now: this.#o.now,
        });
        entry.agent = agent;
        if (entry.stopRequested) agent.stop();
        const outcome = await agent.run();
        this.#o.logger.info({ runId: run.id, outcome, project: project.id }, 'run ended');
      } catch (error) {
        this.#o.logger.warn({ err: error, runId: run.id }, 'run could not start');
        this.#failToStart(run.id, error);
      } finally {
        await engine?.dispose().catch(() => undefined);
        if (artifactsDir !== undefined) {
          await rm(artifactsDir, { recursive: true, force: true }).catch(() => undefined);
        }
        secretValues.clear();
        this.#live.delete(run.id);
      }
    })();
    entry.done = done;
  }

  #failToStart(runId: string, error: unknown): void {
    if (this.#closing) return;
    try {
      const run = this.#runs.get(runId);
      if (isTerminalRunState(run.state)) return;
      const message =
        error instanceof QevError || error instanceof Error
          ? error.message
          : 'The run could not start.';
      this.#runs.setOutcome(runId, 'error', message.slice(0, 2000));
      this.#transition(
        runId,
        canTransitionRun(run.state, 'failed') ? 'failed' : 'cancelled',
        message,
      );
    } catch (inner) {
      this.#o.logger.error({ err: inner, runId }, 'could not record a run that failed to start');
    }
  }
}

/** Drops keys whose value is undefined (a partial budget from the UI). */
function definedOnly<T extends object>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]?: Exclude<T[K], undefined>;
  };
}
