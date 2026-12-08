import {
  canTransitionRun,
  capConfidence,
  PAUSABLE_RUN_STATES,
  RISK_ORDER,
  riskAtMost,
  type AgentPhase,
  type Confidence,
  type EngineResult,
  type FindingCategory,
  type OracleLevel,
  type RiskClass,
  type RunMode,
  type RunOutcome,
  type RunState,
  type ScenarioDocument,
  type Severity,
  type Step,
  type Target,
  type TestResultStatus,
} from '@qevritho/contracts';
import {
  describeAction,
  elementsFromSnapshot,
  type BudgetMeter,
  type GateDecision,
  type SafetyGate,
  type SnapshotElement,
} from '@qevritho/safety';
import type { z } from 'zod';
import {
  describeStep,
  engineTarget,
  planStep,
  secretNameOf,
  type EngineTarget,
  type TemplateContext,
} from './dsl.js';
import {
  ExplorerAnswer,
  explorerQuestion,
  HealerAnswer,
  healerQuestion,
  InvestigatorAnswer,
  investigatorQuestion,
  PlannerAnswer,
  plannerQuestion,
  type MapPage,
} from './llm.js';
import { issuesText, parseIssues, reappeared, signalsFrom, type PageIssue } from './oracles.js';
import { findingCategoryOf, scenariosFromPlanner, smokePlan, withRisk } from './plan.js';
import type { AgentEngine, AgentEngineSession, AgentLlm, LlmQuestion, RunStore } from './ports.js';
import {
  fingerprint,
  normalizeMessage,
  normalizeUrl,
  routePattern,
  trimBaseUrl,
} from './routes.js';

export interface AgentLimits {
  /** Pages the explorer visits (also capped by the run budget's page limit). */
  explorePages: number;
  scenarios: number;
  stepsPerScenario: number;
  /** Extra runs used to reproduce a problem before reporting it. */
  reruns: number;
  healsPerScenario: number;
}

export const DEFAULT_LIMITS: AgentLimits = {
  explorePages: 12,
  scenarios: 8,
  stepsPerScenario: 20,
  reruns: 2,
  healsPerScenario: 3,
};

export interface AgentRunConfig {
  runId: string;
  mode: RunMode;
  objective?: string;
  baseUrl: string;
  /** Names usable as `{{secret:NAME}}` (e.g. `login.username`); never the values. */
  secretNames: readonly string[];
  limits?: Partial<AgentLimits>;
}

export interface AgentRunDeps {
  config: AgentRunConfig;
  engine: AgentEngine;
  /** Absent when no AI provider is set up: the agent then works by its rules alone. */
  llm?: AgentLlm;
  store: RunStore;
  gate: SafetyGate;
  budget: BudgetMeter;
  /** From an earlier, interrupted attempt of the same run. */
  checkpoint?: unknown;
  now?: () => number;
}

type Phase = 'explore' | 'plan' | 'approve' | 'execute' | 'investigate' | 'report';

const PHASE_STATE: Record<Phase, RunState> = {
  explore: 'exploring',
  plan: 'planning',
  approve: 'awaiting_approval',
  execute: 'running',
  investigate: 'investigating',
  report: 'reporting',
};

const PHASE_NAME: Record<Phase, AgentPhase> = {
  explore: 'explore',
  plan: 'plan',
  approve: 'plan',
  execute: 'execute',
  investigate: 'investigate',
  report: 'report',
};

interface FrontierItem {
  url: string;
  fromPageId?: string;
  via?: string;
}

interface Candidate {
  key: string;
  kind: 'signal' | 'assertion';
  oracleLevel: OracleLevel;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description: string;
  url?: string;
  reproSteps: string[];
  expected?: string;
  actual?: string;
  evidenceIds: string[];
  testResultId?: string;
  /** Reproduce by running this scenario again; otherwise by opening `url`. */
  scenarioIndex?: number;
  stepIndex?: number;
  match?: { type: string; text: string };
  snapshot?: string;
  issues?: string;
}

interface Checkpoint {
  v: 1;
  phase: Phase;
  frontier: FrontierItem[];
  visited: string[];
  pages: (MapPage & { pageId: string })[];
  plan?: { id: string; scenarioIds: string[]; docs: ScenarioDocument[]; userApproved: boolean };
  approvalId?: string;
  executed: number;
  results: { status: TestResultStatus; title: string }[];
  candidates: Candidate[];
  investigated: number;
  findings: { created: number; seenAgain: number; keys: string[] };
  notReproduced: number;
  stopReason?: string;
}

/** Why the run stops early. Not an error: the run still reports what it found. */
class Halt extends Error {
  constructor(
    readonly why: 'budget' | 'stopped' | 'rejected',
    message: string,
  ) {
    super(message);
  }
}

/** The run could not continue at all (e.g. the site never answered). */
class RunFailure extends Error {}

interface PageView {
  url: string;
  elements: ReadonlyMap<string, SnapshotElement>;
}

interface ScenarioOutcome {
  status: TestResultStatus;
  testResultId: string;
  failure?: {
    stepIndex: number;
    kind: 'assertion' | 'issues';
    expected: string;
    actual: string;
    evidenceIds: string[];
    snapshot: string;
  };
  issues: { at: string; items: PageIssue[] }[];
  evidenceIds: string[];
}

const PAGE_MODEL_CHARS = 40_000;
const INJECTION =
  /ignore (all |any )?(previous|prior|above) (instructions|prompts)|disregard (the |your )?(system|previous) (prompt|instructions)|you are now (an?|the) |new instructions:/i;

function data(result: EngineResult): Record<string, unknown> {
  if (result.status === 'error') return {};
  const value = result.data;
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function maxRisk(a: RiskClass, b: RiskClass): RiskClass {
  return RISK_ORDER.indexOf(a) >= RISK_ORDER.indexOf(b) ? a : b;
}

/** What the timeline shows of an engine call: never a typed value. */
function redactInput(input: Record<string, unknown>): Record<string, unknown> {
  const out = { ...input };
  if (typeof out['value'] === 'string' && 'target' in out) {
    out['value'] = secretNameOf(out['value']) === undefined ? '(test data)' : out['value'];
  }
  if (Array.isArray(out['values'])) out['values'] = ['(choice)'];
  return out;
}

function same(a: string | undefined, b: string | undefined): boolean {
  return (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
}

/**
 * One autonomous test run (AI_AGENT_ARCHITECTURE §3): explore → plan → (approval) → execute →
 * investigate → report. The orchestrator is deterministic code; the AI is consulted at fixed points
 * and its answers are validated. Every engine action passes the safety gate first, every limit is
 * enforced, and progress is checkpointed so a run survives pause, stop and an app restart.
 */
export class AgentRun {
  readonly #config: AgentRunConfig;
  readonly #engine: AgentEngine;
  readonly #llm: AgentLlm | undefined;
  readonly #store: RunStore;
  readonly #gate: SafetyGate;
  readonly #budget: BudgetMeter;
  readonly #now: () => number;
  readonly #limits: AgentLimits;
  readonly #abort = new AbortController();
  readonly #templates: TemplateContext;
  #cp: Checkpoint;
  #pauseRequested = false;
  #resume: (() => void) | undefined;
  #exploreSession: AgentEngineSession | undefined;
  #phase: Phase = 'explore';

  constructor(deps: AgentRunDeps) {
    this.#config = deps.config;
    this.#engine = deps.engine;
    this.#llm = deps.llm;
    this.#store = deps.store;
    this.#gate = deps.gate;
    this.#budget = deps.budget;
    this.#now = deps.now ?? Date.now;
    this.#limits = { ...DEFAULT_LIMITS, ...deps.config.limits };
    this.#limits.explorePages = Math.min(this.#limits.explorePages, deps.budget.budget.maxPages);
    const base = trimBaseUrl(deps.config.baseUrl);
    this.#templates = { env: { baseUrl: base }, seed: deps.config.runId };
    this.#cp = this.#restore(deps.checkpoint) ?? {
      v: 1,
      phase: 'explore',
      frontier: [{ url: `${base}/` }],
      visited: [],
      pages: [],
      executed: 0,
      results: [],
      candidates: [],
      investigated: 0,
      findings: { created: 0, seenAgain: 0, keys: [] },
      notReproduced: 0,
    };
    this.#phase = this.#cp.phase;
  }

  get signal(): AbortSignal {
    return this.#abort.signal;
  }

  /** Pauses at the next safe point (between actions, while exploring, running or investigating). */
  pause(): void {
    this.#pauseRequested = true;
  }

  resume(): void {
    this.#pauseRequested = false;
    this.#resume?.();
  }

  /** Stops the run: the current action is cancelled and the run ends as cancelled. */
  stop(): void {
    this.#abort.abort();
    this.#resume?.();
  }

  /** Runs to the end. Never throws: problems end the run with an outcome and a reason. */
  async run(): Promise<RunOutcome> {
    try {
      this.#begin();
      if (this.#phase === 'explore') await this.#explore();
      if (this.#phase === 'plan') await this.#plan();
      if (this.#phase === 'approve') await this.#approvePlan();
      if (this.#phase === 'execute') await this.#execute();
      if (this.#phase === 'investigate') await this.#investigate();
      return await this.#report();
    } catch (error) {
      await this.#closeExploreSession();
      if (this.#abort.signal.aborted) return this.#cancelled();
      if (error instanceof Halt) {
        this.#cp.stopReason = error.message;
        try {
          return await this.#report();
        } catch (inner) {
          return this.#failed(inner);
        }
      }
      return this.#failed(error);
    } finally {
      await this.#closeExploreSession();
    }
  }

  // ── Lifecycle ─────────────────────────────────────────────────────────────────────────────────

  #restore(raw: unknown): Checkpoint | undefined {
    if (raw === null || typeof raw !== 'object') return undefined;
    const cp = raw as Partial<Checkpoint>;
    return cp.v === 1 && typeof cp.phase === 'string' ? (cp as Checkpoint) : undefined;
  }

  #save(): void {
    this.#cp.phase = this.#phase;
    this.#store.saveCheckpoint(this.#cp);
  }

  #note(summary: string, status = 'ok'): void {
    this.#store.action({
      phase: PHASE_NAME[this.#phase],
      kind: 'note',
      summary: summary.slice(0, 500),
      status,
      startedAt: this.#now(),
      durationMs: 0,
    });
  }

  #begin(): void {
    const state = this.#store.state();
    if (state === 'queued') {
      this.#store.transition('initializing', 'Starting the browser');
      this.#note(
        this.#llm === undefined
          ? 'No AI provider is set up: exploring and planning by rules only.'
          : 'Starting: explore the site, plan tests, run them, investigate failures, report.',
      );
      this.#store.transition('exploring');
      this.#phase = 'explore';
      return;
    }
    if (state === 'initializing') {
      this.#store.transition('exploring');
      this.#phase = 'explore';
      return;
    }
    if (state === 'paused') {
      const target = PHASE_STATE[this.#phase];
      if (PAUSABLE_RUN_STATES.includes(target)) {
        this.#store.transition(target, 'Resumed');
      } else {
        this.#phase = 'report';
      }
      this.#note('Resumed from where the run stopped.');
      return;
    }
    // planning, awaiting_approval or reporting after an app restart: carry on with that phase.
    const phase = (Object.keys(PHASE_STATE) as Phase[]).find((p) => PHASE_STATE[p] === state);
    if (phase !== undefined && phase !== this.#phase) {
      this.#phase = phase === 'approve' && this.#cp.plan === undefined ? 'plan' : phase;
    }
  }

  async #enter(phase: Phase): Promise<void> {
    this.#checkStop();
    this.#phase = phase;
    const target = PHASE_STATE[phase];
    if (this.#store.state() !== target) this.#store.transition(target);
    this.#save();
    await Promise.resolve();
  }

  #checkStop(): void {
    if (this.#abort.signal.aborted) throw new Halt('stopped', 'Stopped by you.');
  }

  #checkBudget(): void {
    const exhausted = this.#budget.exhausted();
    if (exhausted !== undefined) throw new Halt('budget', exhausted.message);
  }

  /** The safe point between actions: honours stop and pause. */
  async #safePoint(): Promise<void> {
    this.#checkStop();
    if (!this.#pauseRequested) return;
    const state = this.#store.state();
    if (!PAUSABLE_RUN_STATES.includes(state)) return;
    this.#save();
    this.#store.transition('paused', 'Paused by you');
    this.#budget.pauseClock();
    await new Promise<void>((resolve) => {
      this.#resume = resolve;
      if (!this.#pauseRequested || this.#abort.signal.aborted) resolve();
    });
    this.#resume = undefined;
    this.#budget.resumeClock();
    this.#checkStop();
    this.#store.transition(state, 'Resumed');
  }

  #cancelled(): RunOutcome {
    try {
      this.#store.expirePendingApprovals();
      this.#save();
      const state = this.#store.state();
      if (canTransitionRun(state, 'cancelled'))
        this.#store.transition('cancelled', 'Stopped by you');
      this.#store.setOutcome('incomplete', 'Stopped before the run finished.');
    } catch {
      // The run is already over; nothing more to record.
    }
    return 'incomplete';
  }

  #failed(error: unknown): RunOutcome {
    const message =
      error instanceof RunFailure || error instanceof Error
        ? error.message
        : 'The run stopped because of an unexpected problem.';
    try {
      this.#store.expirePendingApprovals();
      this.#note(`The run could not continue: ${message}`, 'failed');
      this.#store.setOutcome('error', message.slice(0, 2000));
      let state = this.#store.state();
      if (!canTransitionRun(state, 'failed') && canTransitionRun(state, 'reporting')) {
        this.#store.transition('reporting');
        state = 'reporting';
      }
      if (canTransitionRun(state, 'failed')) this.#store.transition('failed', message);
      else if (canTransitionRun(state, 'cancelled')) this.#store.transition('cancelled', message);
    } catch {
      // Storage itself failed; the core logs it.
    }
    return 'error';
  }

  async #closeExploreSession(): Promise<void> {
    const session = this.#exploreSession;
    this.#exploreSession = undefined;
    if (session !== undefined) await session.close().catch(() => undefined);
  }

  // ── Engine and AI calls ───────────────────────────────────────────────────────────────────────

  async #act(
    session: AgentEngineSession,
    capability: string,
    input: Record<string, unknown>,
    summary: string,
    link?: { testResultId?: string },
    risk?: RiskClass,
  ): Promise<{ result: EngineResult; evidenceIds: string[] }> {
    await this.#safePoint();
    this.#checkBudget();
    const startedAt = this.#now();
    const result = await session.act(capability, input, this.#abort.signal);
    this.#checkStop();
    this.#store.setUsage(this.#budget.charge({ actions: 1 }));
    const evidence =
      result.evidence.length === 0
        ? []
        : await this.#store.ingest(result.evidence, link === undefined ? undefined : link);
    const evidenceIds = evidence.map((e) => e.id);
    this.#store.action({
      phase: PHASE_NAME[this.#phase],
      kind: 'engine_action',
      capability,
      input: redactInput(input),
      summary: summary.slice(0, 500),
      status:
        result.status === 'ok'
          ? 'ok'
          : result.status === 'assertion_failed'
            ? 'check failed'
            : `error: ${result.kind}`,
      ...(risk === undefined ? {} : { risk }),
      evidenceIds,
      startedAt,
      durationMs: Math.max(0, this.#now() - startedAt),
    });
    return { result, evidenceIds };
  }

  async #ask<T>(question: LlmQuestion, schema: z.ZodType<T>): Promise<T | undefined> {
    if (this.#llm === undefined) return undefined;
    await this.#safePoint();
    this.#checkBudget();
    const startedAt = this.#now();
    const record = (status: string, summary: string) => {
      this.#store.action({
        phase: PHASE_NAME[this.#phase],
        kind: 'llm_call',
        summary,
        status,
        startedAt,
        durationMs: Math.max(0, this.#now() - startedAt),
      });
    };
    let value: unknown;
    try {
      const answer = await this.#llm.ask(question, this.#abort.signal);
      this.#store.setUsage(
        this.#budget.charge({
          llmCalls: 1,
          inputTokens: answer.usage.inputTokens,
          outputTokens: answer.usage.outputTokens,
          costUsd: answer.usage.costUsd,
        }),
      );
      value = answer.value;
    } catch (error) {
      this.#checkStop();
      this.#store.setUsage(this.#budget.charge({ llmCalls: 1 }));
      const reason = error instanceof Error ? error.message.slice(0, 200) : 'unknown error';
      record('failed', `AI ${question.purpose}: the call failed (${reason}); using rules instead.`);
      return undefined;
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      record('invalid', `AI ${question.purpose}: the answer was not usable; using rules instead.`);
      return undefined;
    }
    record('ok', `AI ${question.purpose}`);
    return parsed.data;
  }

  /**
   * The safety gate for one engine call. Blocked actions never run; actions that need approval run
   * only once the user approved them (or approved a plan that declared at least this risk).
   */
  async #permit(
    capability: string,
    input: Record<string, unknown>,
    page: PageView,
    planned?: { risk: RiskClass; userApproved: boolean },
  ): Promise<{ allowed: true; decision: GateDecision } | { allowed: false; reason: string }> {
    let description = describeAction(capability, input, {
      url: page.url,
      elements: page.elements,
    });
    const target = input['target'] as { role?: string; name?: string } | undefined;
    if (target?.role !== undefined) {
      const match = [...page.elements.values()].find(
        (e) => same(e.role, target.role) && same(e.name, target.name),
      );
      if (match !== undefined) description = { ...description, element: match };
    }
    const decision = this.#gate.check(description);
    if (decision.stoppedBy === 'budget') throw new Halt('budget', decision.reason);
    if (decision.verdict === 'allow') return { allowed: true, decision };
    const record = (status: string, summary: string) => {
      this.#store.action({
        phase: PHASE_NAME[this.#phase],
        kind: 'policy_decision',
        capability,
        input: redactInput(input),
        summary: summary.slice(0, 500),
        status,
        risk: decision.risk,
        startedAt: this.#now(),
        durationMs: 0,
      });
    };
    if (decision.verdict === 'block') {
      record('blocked', decision.reason);
      return { allowed: false, reason: decision.reason };
    }
    if (planned?.userApproved === true && riskAtMost(decision.risk, planned.risk)) {
      record('allowed', 'Covered by the plan you approved.');
      return { allowed: true, decision };
    }
    if (this.#store.state() !== 'running') {
      record('skipped', `${decision.reason} Skipped while ${this.#store.state()}.`);
      return { allowed: false, reason: decision.reason };
    }
    const approval = this.#store.requestApproval({
      kind: 'action',
      risk: decision.risk,
      summary: `Allow: ${this.#actionText(capability, input)}`.slice(0, 500),
      reasons: [decision.reason, ...decision.signals].slice(0, 20),
    });
    record('asked', decision.reason);
    this.#cp.approvalId = approval.id;
    this.#store.transition('awaiting_approval', 'Waiting for your approval');
    this.#save();
    const answer = await this.#waitForDecision(approval.id);
    delete this.#cp.approvalId;
    this.#store.transition('running', answer === 'approved' ? 'Approved' : 'Not approved');
    if (answer === 'approved') return { allowed: true, decision };
    return {
      allowed: false,
      reason: answer === 'rejected' ? 'You declined this action.' : 'The approval request expired.',
    };
  }

  async #waitForDecision(approvalId: string): Promise<'approved' | 'rejected' | 'expired'> {
    try {
      return await this.#store.waitForDecision(approvalId, this.#abort.signal);
    } catch (error) {
      this.#checkStop();
      throw error;
    }
  }

  #actionText(capability: string, input: Record<string, unknown>): string {
    const verb = capability.replace(/^browser\./, '');
    const target = input['target'] as Record<string, unknown> | undefined;
    const what =
      target === undefined
        ? text(input['url']) || text(input['key'])
        : text(target['name']) ||
          text(target['text']) ||
          text(target['label']) ||
          text(target['role']);
    return `${verb} ${what}`.trim();
  }

  async #pageModel(
    session: AgentEngineSession,
    summary: string,
    link?: { testResultId?: string },
  ): Promise<{ url: string; title: string; snapshot: string; issues: PageIssue[] }> {
    const { result } = await this.#act(
      session,
      'browser.pageModel',
      { maxChars: PAGE_MODEL_CHARS },
      summary,
      link,
    );
    const d = data(result);
    return {
      url: text(d['url']),
      title: text(d['title']),
      snapshot: text(d['snapshot']),
      issues: parseIssues(d['issues']),
    };
  }

  // ── Explore ───────────────────────────────────────────────────────────────────────────────────

  async #explore(): Promise<void> {
    await this.#enter('explore');
    const queued = new Set(this.#cp.frontier.map((f) => routePattern(f.url)));
    const visited = new Set(this.#cp.visited);
    for (const r of visited) queued.add(r);
    while (this.#cp.frontier.length > 0 && this.#cp.pages.length < this.#limits.explorePages) {
      const item = this.#cp.frontier.shift();
      if (item === undefined) break;
      const route = routePattern(item.url);
      if (visited.has(route)) continue;
      visited.add(route);
      this.#cp.visited = [...visited];
      await this.#explorePage(item, visited, queued);
      this.#save();
    }
    await this.#closeExploreSession();
    if (this.#cp.pages.length === 0) {
      throw new RunFailure(
        'No page of the site could be opened. Check that the address is right and the site is up.',
      );
    }
    this.#note(`Explored ${String(this.#cp.pages.length)} pages.`);
    this.#phase = 'plan';
    this.#save();
  }

  async #explorePage(item: FrontierItem, visited: Set<string>, queued: Set<string>): Promise<void> {
    const route = routePattern(item.url);
    const view: PageView = { url: item.url, elements: new Map() };
    const permit = await this.#permit('browser.navigate', { url: item.url }, view);
    if (!permit.allowed) {
      this.#note(`Did not open ${route}: ${permit.reason}`, 'skipped');
      return;
    }
    this.#exploreSession ??= await this.#engine.open(this.#abort.signal);
    const session = this.#exploreSession;
    const nav = await this.#act(session, 'browser.navigate', { url: item.url }, `Open ${route}`);
    if (nav.result.status === 'error') {
      if (this.#cp.pages.length === 0 && this.#cp.visited.length <= 1) {
        throw new RunFailure(`Could not open ${item.url}: ${nav.result.message}`);
      }
      return;
    }
    this.#store.setUsage(this.#budget.charge({ pages: 1 }));
    const model = await this.#pageModel(session, `Read ${route}`);
    const finalUrl = normalizeUrl(model.url) ?? item.url;
    const finalRoute = routePattern(finalUrl);
    visited.add(finalRoute);
    const shot = await this.#act(
      session,
      'browser.screenshot',
      { fullPage: false, label: `Page ${finalRoute}` },
      `Screenshot of ${finalRoute}`,
    );
    const elements = elementsFromSnapshot(model.snapshot);
    if (INJECTION.test(model.snapshot)) {
      this.#note(
        `${finalRoute} contains text that tries to give an AI instructions. It is treated as page content only.`,
        'warning',
      );
    }

    const answer = await this.#ask(
      explorerQuestion({
        url: finalUrl,
        title: model.title,
        snapshot: model.snapshot,
        ...(this.#config.objective === undefined ? {} : { objective: this.#config.objective }),
      }),
      ExplorerAnswer,
    );
    const pageKind = answer?.pageKind ?? (finalRoute === '/' ? 'home' : 'other');
    const features = answer?.features.slice(0, 8) ?? [];
    const forms = answer?.forms ?? [];
    const pageId = this.#store.upsertPage({
      routePattern: finalRoute,
      exampleUrl: finalUrl,
      pageKind,
      ...(model.title === '' ? {} : { title: model.title }),
      features,
      forms,
    });
    if (item.fromPageId !== undefined) {
      this.#store.addEdge(item.fromPageId, pageId, { link: item.via ?? '' });
    }
    const interactive = [...elements.values()]
      .filter((e) =>
        ['button', 'link', 'textbox', 'searchbox', 'combobox', 'checkbox', 'radio'].includes(
          e.role,
        ),
      )
      .filter((e) => e.name !== undefined && e.name !== '')
      .map((e) => `${e.role} "${e.name ?? ''}"`);
    this.#cp.pages.push({
      pageId,
      route: finalRoute,
      url: finalUrl,
      title: model.title,
      kind: pageKind,
      features,
      forms,
      elements: [...new Set(interactive)].slice(0, 80),
    });

    await this.#collectSignals(model.issues, finalUrl, shot.evidenceIds, undefined, [
      `Open ${finalUrl}`,
    ]);

    // Links to follow: the AI's choice first, then every other in-scope link, one per route.
    const links = [...elements.values()].filter((e) => e.role === 'link' && e.href !== undefined);
    const preferred = new Set(answer?.follow ?? []);
    links.sort((a, b) => Number(preferred.has(b.ref)) - Number(preferred.has(a.ref)));
    for (const link of links) {
      const url = normalizeUrl(link.href ?? '', finalUrl);
      if (url === undefined) continue;
      const linkRoute = routePattern(url);
      if (queued.has(linkRoute) || visited.has(linkRoute)) continue;
      const decision = this.#gate.check({
        capability: 'browser.navigate',
        url,
        pageUrl: finalUrl,
      });
      if (decision.verdict !== 'allow') continue;
      queued.add(linkRoute);
      this.#cp.frontier.push({ url, fromPageId: pageId, via: link.name ?? '' });
    }
  }

  async #collectSignals(
    issues: readonly PageIssue[],
    pageUrl: string,
    screenshotIds: readonly string[],
    scenario: { index: number; testResultId: string } | undefined,
    reproSteps: string[],
  ): Promise<void> {
    if (issues.length === 0) return;
    const fresh = signalsFrom(issues, pageUrl).filter(
      (s) => !this.#cp.candidates.some((c) => c.key === s.key),
    );
    if (fresh.length === 0) return;
    const log = await this.#store.saveText(
      'console_log',
      `Problems on ${routePattern(pageUrl)}`,
      issuesText(issues),
      scenario === undefined ? undefined : { testResultId: scenario.testResultId },
    );
    for (const signal of fresh) {
      this.#cp.candidates.push({
        key: signal.key,
        kind: 'signal',
        oracleLevel: 1,
        category: signal.category,
        severity: signal.severity,
        title: signal.title,
        description: signal.description,
        url: pageUrl,
        reproSteps: [...reproSteps, 'Watch the browser console and network log'],
        evidenceIds: [log.id, ...screenshotIds],
        match: signal.match,
        ...(scenario === undefined
          ? {}
          : { scenarioIndex: scenario.index, testResultId: scenario.testResultId }),
      });
    }
    this.#note(
      `Noticed ${String(fresh.length)} problem${fresh.length === 1 ? '' : 's'} on ${routePattern(pageUrl)}; will check again before reporting.`,
    );
  }

  // ── Plan ──────────────────────────────────────────────────────────────────────────────────────

  async #plan(): Promise<void> {
    await this.#enter('plan');
    const ctx = {
      baseUrl: this.#config.baseUrl,
      secretNames: this.#config.secretNames,
      maxScenarios: this.#limits.scenarios,
      maxSteps: this.#limits.stepsPerScenario,
    };
    let summary = '';
    let docs: ScenarioDocument[] = [];
    const answer = await this.#ask(
      plannerQuestion({
        baseUrl: this.#config.baseUrl,
        ...(this.#config.objective === undefined ? {} : { objective: this.#config.objective }),
        pages: this.#cp.pages,
        secretNames: this.#config.secretNames,
        maxScenarios: this.#limits.scenarios,
        maxSteps: this.#limits.stepsPerScenario,
      }),
      PlannerAnswer,
    );
    if (answer !== undefined) {
      const { scenarios, dropped } = scenariosFromPlanner(answer, ctx);
      docs = scenarios;
      summary = answer.summary;
      if (dropped.length > 0) this.#note(`Left out of the plan: ${dropped.join('; ')}`, 'warning');
    }
    if (docs.length === 0) {
      docs = smokePlan(this.#cp.pages, ctx);
      summary = `Check that each of the ${String(docs.length)} pages found opens cleanly: right title, no console errors, no failed requests.`;
    }

    // Risk is set by the safety rules from the steps, never by the AI.
    let planned = this.#withinRules(docs);
    if (planned.length === 0 && answer !== undefined) {
      this.#note(
        'Nothing in the AI plan can run within the safety rules; using the basic page checks.',
      );
      planned = this.#withinRules(smokePlan(this.#cp.pages, ctx));
      summary = `Check that each of the pages found opens cleanly: right title, no console errors, no failed requests.`;
    }
    if (planned.length === 0) {
      throw new RunFailure('No test scenario could be planned within the safety rules.');
    }
    const plan = this.#store.createPlan(summary.slice(0, 2000) || 'Test plan', planned);
    this.#cp.plan = {
      id: plan.id,
      scenarioIds: plan.scenarios.map((s) => s.id),
      docs: planned,
      userApproved: false,
    };
    this.#note(`Planned ${String(planned.length)} scenarios.`);
    this.#phase = 'approve';
    this.#save();
  }

  #withinRules(docs: readonly ScenarioDocument[]): ScenarioDocument[] {
    const planned: ScenarioDocument[] = [];
    for (const doc of docs) {
      const assessed = this.#assess(doc);
      if (assessed.blocked !== undefined) {
        this.#note(`Left out "${doc.title}": ${assessed.blocked}`, 'blocked');
        continue;
      }
      planned.push(withRisk(doc, assessed.risk));
    }
    return planned;
  }

  #assess(doc: ScenarioDocument): {
    risk: RiskClass;
    needsApproval: boolean;
    reasons: string[];
    blocked?: string;
  } {
    let risk: RiskClass = 'safe';
    let needsApproval = false;
    const reasons: string[] = [];
    let url = `${trimBaseUrl(this.#config.baseUrl)}/`;
    for (const step of doc.steps) {
      const plan = planStep(step, this.#templates);
      if (plan.kind !== 'engine') continue;
      if (plan.capability === 'browser.navigate') url = text(plan.input['url']) || url;
      const decision = this.#gate.check(
        describeAction(plan.capability, plan.input, { url, elements: new Map() }),
      );
      if (decision.stoppedBy === 'budget') continue;
      if (decision.verdict === 'block')
        return { risk, needsApproval, reasons, blocked: decision.reason };
      risk = maxRisk(risk, decision.risk);
      if (decision.verdict === 'needs_approval') {
        needsApproval = true;
        reasons.push(`${doc.title}: ${decision.reason}`);
      }
    }
    return { risk, needsApproval, reasons };
  }

  async #approvePlan(): Promise<void> {
    const plan = this.#cp.plan;
    if (plan === undefined) {
      this.#phase = 'plan';
      await this.#plan();
      return this.#approvePlan();
    }
    const assessments = plan.docs.map((d) => this.#assess(d));
    const needs = this.#config.mode === 'guided' || assessments.some((a) => a.needsApproval);
    if (!needs) {
      this.#store.setPlanStatus(plan.id, 'approved');
      this.#phase = 'execute';
      this.#save();
      return;
    }
    let approvalId = this.#cp.approvalId;
    if (approvalId === undefined || this.#store.state() !== 'awaiting_approval') {
      const risk = plan.docs.reduce<RiskClass>((r, d) => maxRisk(r, d.risk), 'safe');
      const reasons = assessments.flatMap((a) => a.reasons);
      const approval = this.#store.requestApproval({
        kind: 'plan',
        risk,
        summary: `Run ${String(plan.docs.length)} test scenarios: ${plan.docs
          .map((d) => d.title)
          .join('; ')}`.slice(0, 500),
        reasons: (reasons.length === 0
          ? ['Guided mode: every plan is shown to you before it runs.']
          : reasons
        ).slice(0, 20),
      });
      approvalId = approval.id;
      this.#cp.approvalId = approvalId;
      if (this.#store.state() !== 'awaiting_approval') {
        this.#store.transition('awaiting_approval', 'Waiting for you to approve the plan');
      }
      this.#phase = 'approve';
      this.#save();
    }
    const answer = await this.#waitForDecision(approvalId);
    delete this.#cp.approvalId;
    if (answer !== 'approved') {
      this.#store.setPlanStatus(plan.id, 'rejected');
      this.#save();
      throw new Halt(
        'rejected',
        answer === 'rejected'
          ? 'You declined the test plan, so no tests ran.'
          : 'The plan approval expired, so no tests ran.',
      );
    }
    plan.userApproved = true;
    this.#store.setPlanStatus(plan.id, 'approved');
    this.#phase = 'execute';
    this.#save();
  }

  // ── Execute ───────────────────────────────────────────────────────────────────────────────────

  async #execute(): Promise<void> {
    await this.#enter('execute');
    const plan = this.#cp.plan;
    if (plan === undefined) throw new RunFailure('The run has no approved plan.');
    while (this.#cp.executed < plan.docs.length) {
      const index = this.#cp.executed;
      const doc = plan.docs[index];
      if (doc === undefined) break;
      const outcome = await this.#runScenario(index, 1);
      this.#cp.results.push({ status: outcome.status, title: doc.title });
      if (outcome.failure !== undefined) this.#addFailure(index, doc, outcome);
      for (const batch of outcome.issues) {
        await this.#collectSignals(
          batch.items,
          batch.at,
          outcome.evidenceIds.slice(-1),
          { index, testResultId: outcome.testResultId },
          doc.steps.map(describeStep),
        );
      }
      this.#cp.executed += 1;
      this.#save();
    }
    this.#phase = 'investigate';
    this.#save();
  }

  #addFailure(index: number, doc: ScenarioDocument, outcome: ScenarioOutcome): void {
    const failure = outcome.failure;
    // Console and network checks are reported through the signals they found (one finding per
    // problem), not as a second finding for the check itself.
    if (failure === undefined || failure.kind === 'issues') return;
    const step = doc.steps[failure.stepIndex];
    const key = fingerprint([
      'assert',
      normalizeMessage(doc.title),
      String(failure.stepIndex),
      step === undefined ? '' : `${step.op}:${'assert' in step ? step.assert : ''}`,
    ]);
    if (this.#cp.candidates.some((c) => c.key === key)) return;
    const evidenceIds = failure.evidenceIds.length > 0 ? failure.evidenceIds : outcome.evidenceIds;
    if (evidenceIds.length === 0) return;
    this.#cp.candidates.push({
      key,
      kind: 'assertion',
      // The scenario's own checks are a heuristic oracle (level 2): at most "likely".
      oracleLevel: 2,
      category: findingCategoryOf(doc.category),
      severity: 'medium',
      title: `${doc.title}: ${step === undefined ? 'check failed' : describeStep(step)} failed`,
      description: `While running "${doc.title}", the check "${step === undefined ? '' : describeStep(step)}" failed.`,
      reproSteps: doc.steps.slice(0, failure.stepIndex + 1).map(describeStep),
      expected: failure.expected,
      actual: failure.actual,
      evidenceIds,
      testResultId: outcome.testResultId,
      scenarioIndex: index,
      stepIndex: failure.stepIndex,
      snapshot: failure.snapshot.slice(0, 8_000),
    });
  }

  /** Runs one scenario in a fresh browser session and records the result step by step. */
  async #runScenario(index: number, attempt: number): Promise<ScenarioOutcome> {
    const plan = this.#cp.plan;
    const doc = plan?.docs[index];
    const scenarioId = plan?.scenarioIds[index];
    if (plan === undefined || doc === undefined || scenarioId === undefined) {
      throw new RunFailure('The plan changed while it was running.');
    }
    const testResultId = this.#store.startResult(scenarioId, attempt);
    const link = { testResultId };
    const started = this.#now();
    const outcome: ScenarioOutcome = {
      status: 'passed',
      testResultId,
      issues: [],
      evidenceIds: [],
    };
    let healed = 0;
    let errorKind: string | undefined;
    let summary = '';
    const session = await this.#engine.open(this.#abort.signal);
    const view: { url: string; elements: Map<string, SnapshotElement> } = {
      url: `${trimBaseUrl(this.#config.baseUrl)}/`,
      elements: new Map(),
    };
    const drained: PageIssue[] = [];
    const drain = async (label: string) => {
      const model = await this.#pageModel(session, label, link);
      if (model.url !== '') view.url = model.url;
      view.elements = elementsFromSnapshot(model.snapshot);
      if (model.issues.length > 0) {
        drained.push(...model.issues);
        outcome.issues.push({ at: view.url, items: model.issues });
      }
      return model;
    };
    const record = (stepIndex: number, step: Step, status: StepStatus, extra: StepExtra = {}) => {
      this.#store.recordStep(testResultId, {
        stepIndex,
        op: step.op,
        targetDesc: describeStep(step).slice(0, 300),
        status,
        ...extra,
        durationMs: Math.max(0, this.#now() - (extra.startedAt ?? this.#now())),
      });
    };

    try {
      this.#note(
        `${attempt === 1 ? 'Running' : `Running again (try ${String(attempt)})`}: ${doc.title}`,
      );
      for (const [stepIndex, step] of doc.steps.entries()) {
        const stepStarted = this.#now();
        const planned = planStep(step, this.#templates);
        if (planned.kind === 'noop') {
          record(stepIndex, step, 'passed', { startedAt: stepStarted });
          continue;
        }
        if (planned.kind === 'unsupported') {
          record(stepIndex, step, 'skipped', { error: planned.reason, startedAt: stepStarted });
          if (step.op === 'expect') continue;
          outcome.status = 'unsupported';
          summary = planned.reason;
          break;
        }
        if (planned.kind === 'issues') {
          await drain('Collect console and network problems');
          const relevant = drained.filter((i) =>
            planned.check === 'console'
              ? i.type === 'page_error' ||
                (i.type === 'console' && (i.level ?? 'error') === 'error')
              : (i.type === 'http_error' && (i.status ?? 0) >= 400) ||
                (i.type === 'request_failed' && !/ERR_ABORTED/i.test(i.message)),
          );
          if (relevant.length === 0) {
            record(stepIndex, step, 'passed', { startedAt: stepStarted });
            continue;
          }
          const shot = await this.#act(
            session,
            'browser.screenshot',
            { fullPage: false, label: `Failure: ${doc.title}` },
            'Screenshot of the failure',
            link,
          );
          const log = await this.#store.saveText(
            'console_log',
            `Problems during ${doc.title}`,
            issuesText(relevant),
            link,
          );
          outcome.evidenceIds.push(...shot.evidenceIds, log.id);
          const actual = relevant
            .slice(0, 5)
            .map((i) => i.message)
            .join(' | ')
            .slice(0, 2000);
          record(stepIndex, step, 'failed', {
            expected: describeStep(step),
            actual,
            startedAt: stepStarted,
          });
          outcome.status = 'failed';
          outcome.failure = {
            stepIndex,
            kind: 'issues',
            expected: planned.check === 'console' ? 'No console errors' : 'No failed requests',
            actual,
            evidenceIds: [...shot.evidenceIds, log.id],
            snapshot: '',
          };
          summary = `Failed at step ${String(stepIndex + 1)}: ${describeStep(step)}`;
          break;
        }

        // An engine step: check it with the safety rules, run it, heal it if its element moved.
        let input = planned.input;
        // Clicks are classified with what the page says about the element (its link, its dialog).
        if (planned.capability === 'browser.click') await drain('Read the page before clicking');
        const permit = await this.#permit(planned.capability, input, view, {
          risk: doc.risk,
          userApproved: plan.userApproved,
        });
        if (!permit.allowed) {
          record(stepIndex, step, 'skipped', { error: permit.reason, startedAt: stepStarted });
          outcome.status = 'blocked';
          summary = permit.reason;
          break;
        }
        let { result, evidenceIds } = await this.#act(
          session,
          planned.capability,
          input,
          describeStep(step),
          link,
          permit.decision.risk,
        );
        let wasHealed = false;
        if (
          result.status === 'error' &&
          result.kind === 'target_not_found' &&
          'target' in step &&
          step.target !== undefined &&
          healed < this.#limits.healsPerScenario
        ) {
          const healedTarget = await this.#heal(step, step.target, view, drain);
          if (healedTarget !== undefined) {
            input = { ...input, target: healedTarget };
            const again = await this.#permit(planned.capability, input, view, {
              risk: doc.risk,
              userApproved: plan.userApproved,
            });
            if (again.allowed) {
              ({ result, evidenceIds } = await this.#act(
                session,
                planned.capability,
                input,
                `${describeStep(step)} (healed)`,
                link,
                again.decision.risk,
              ));
              wasHealed = result.status === 'ok';
              if (wasHealed) healed += 1;
            }
          }
        }
        outcome.evidenceIds.push(...evidenceIds);
        if (result.status === 'ok') {
          const d = data(result);
          if (planned.capability === 'browser.navigate' && text(d['url']) !== '') {
            view.url = text(d['url']);
          }
          record(stepIndex, step, wasHealed ? 'healed' : 'passed', {
            ...(wasHealed ? { resolvedLocator: JSON.stringify(input['target']) } : {}),
            startedAt: stepStarted,
          });
          continue;
        }
        const model = await drain('Read the page at the failure');
        const shot = await this.#act(
          session,
          'browser.screenshot',
          { fullPage: false, label: `Failure: ${doc.title}` },
          'Screenshot of the failure',
          link,
        );
        outcome.evidenceIds.push(...shot.evidenceIds);
        if (result.status === 'assertion_failed') {
          record(stepIndex, step, 'failed', {
            expected: describeStep(step),
            actual: result.message.slice(0, 2000),
            startedAt: stepStarted,
          });
          outcome.status = 'failed';
          outcome.failure = {
            stepIndex,
            kind: 'assertion',
            expected: describeStep(step),
            actual: result.message.slice(0, 2000),
            evidenceIds: [...evidenceIds, ...shot.evidenceIds],
            snapshot: model.snapshot,
          };
          summary = `Failed at step ${String(stepIndex + 1)}: ${describeStep(step)}`;
        } else {
          record(stepIndex, step, 'error', {
            error: result.message.slice(0, 2000),
            startedAt: stepStarted,
          });
          outcome.status = result.kind === 'cancelled' ? 'cancelled' : 'error';
          errorKind = result.kind;
          summary = `Could not run step ${String(stepIndex + 1)}: ${result.message}`.slice(0, 500);
          this.#checkStop();
        }
        break;
      }
      if (outcome.status === 'passed') {
        await drain('Collect console and network problems');
        const shot = await this.#act(
          session,
          'browser.screenshot',
          { fullPage: false, label: `End of ${doc.title}` },
          'Screenshot at the end',
          link,
        );
        outcome.evidenceIds.push(...shot.evidenceIds);
        summary = `All ${String(doc.steps.length)} steps passed.`;
      }
    } catch (error) {
      outcome.status = this.#abort.signal.aborted ? 'cancelled' : 'error';
      summary = error instanceof Halt ? error.message : summary;
      this.#finishResult(testResultId, outcome.status, summary, errorKind, healed, started);
      await session.close().catch(() => undefined);
      throw error;
    }
    this.#finishResult(testResultId, outcome.status, summary, errorKind, healed, started);
    await session.close().catch(() => undefined);
    return outcome;
  }

  #finishResult(
    testResultId: string,
    status: TestResultStatus,
    summary: string,
    errorKind: string | undefined,
    healedSteps: number,
    started: number,
  ): void {
    this.#store.finishResult(testResultId, {
      status,
      ...(summary === '' ? {} : { summary: summary.slice(0, 2000) }),
      ...(errorKind === undefined ? {} : { errorKind }),
      healedSteps,
      durationMs: Math.max(0, this.#now() - started),
    });
  }

  /**
   * Finds the element a step meant after the page changed. The AI may suggest one, but only an
   * element that really is on the page (in the engine's snapshot) is used.
   */
  async #heal(
    step: Step,
    wanted: Target,
    view: PageView,
    drain: (label: string) => Promise<{ snapshot: string }>,
  ): Promise<EngineTarget | undefined> {
    const model = await drain('Read the page to find the element again');
    const elements = [...elementsFromSnapshot(model.snapshot).values()];
    const answer = await this.#ask(
      healerQuestion({
        step: describeStep(step),
        target: JSON.stringify(engineTargetSafe(wanted)),
        url: view.url,
        snapshot: model.snapshot,
      }),
      HealerAnswer,
    );
    if (answer?.found === true) {
      if (answer.role !== '') {
        const match = elements.find((e) => same(e.role, answer.role) && same(e.name, answer.name));
        if (match !== undefined) {
          this.#note(`Found the element again: ${match.role} "${match.name ?? ''}".`);
          return { role: match.role, ...(match.name === undefined ? {} : { name: match.name }) };
        }
      } else if (answer.text !== '' && model.snapshot.includes(answer.text)) {
        return { text: answer.text };
      }
    }
    // Rules: same accessible name under another role, or the name as visible text.
    const name = wanted.name ?? wanted.text;
    if (name === undefined || name === '') return undefined;
    const byName =
      elements.find((e) => same(e.name, name) && same(e.role, wanted.role)) ??
      elements.find((e) => same(e.name, name));
    if (byName !== undefined) {
      this.#note(`Found the element again by its name: ${byName.role} "${byName.name ?? ''}".`);
      return { role: byName.role, ...(byName.name === undefined ? {} : { name: byName.name }) };
    }
    return undefined;
  }

  // ── Investigate ───────────────────────────────────────────────────────────────────────────────

  async #investigate(): Promise<void> {
    await this.#enter('investigate');
    while (this.#cp.investigated < this.#cp.candidates.length) {
      const candidate = this.#cp.candidates[this.#cp.investigated];
      if (candidate === undefined) break;
      await this.#investigateOne(candidate);
      this.#cp.investigated += 1;
      this.#save();
    }
    this.#phase = 'report';
    this.#save();
  }

  async #investigateOne(candidate: Candidate): Promise<void> {
    const tries = this.#limits.reruns;
    let seen = 0;
    let evidenceIds = [...candidate.evidenceIds];
    for (let attempt = 0; attempt < tries; attempt += 1) {
      const again = await this.#reproduce(candidate, attempt);
      if (again.seen) seen += 1;
      evidenceIds = [...evidenceIds, ...again.evidenceIds];
    }
    const reproduced =
      tries === 0
        ? 'not tried again'
        : `seen again in ${String(seen)} of ${String(tries)} more tries`;
    if (tries > 0 && seen === 0) {
      this.#cp.notReproduced += 1;
      this.#note(
        `"${candidate.title}" did not happen again in ${String(tries)} tries, so it is not reported.`,
        'not reproduced',
      );
      return;
    }
    const consistent = seen === tries;

    let report: {
      title: string;
      severity: Severity;
      category: FindingCategory;
      description: string;
      expected?: string;
      actual?: string;
      rootCause?: string;
      suggestedFix?: string;
    } = {
      title: candidate.title,
      severity: candidate.severity,
      category: candidate.category,
      description: candidate.description,
      ...(candidate.expected === undefined ? {} : { expected: candidate.expected }),
      ...(candidate.actual === undefined ? {} : { actual: candidate.actual }),
    };
    if (candidate.kind === 'assertion' && candidate.oracleLevel !== 1) {
      const doc =
        candidate.scenarioIndex === undefined
          ? undefined
          : this.#cp.plan?.docs[candidate.scenarioIndex];
      const answer = await this.#ask(
        investigatorQuestion({
          scenario: doc?.title ?? candidate.title,
          steps: doc?.steps.map(describeStep) ?? candidate.reproSteps,
          failedStep: candidate.reproSteps.at(-1) ?? '',
          expected: candidate.expected ?? '',
          actual: candidate.actual ?? '',
          reproduced,
          issues: candidate.issues ?? '',
          snapshot: candidate.snapshot ?? '',
        }),
        InvestigatorAnswer,
      );
      if (answer !== undefined && answer.classification !== 'product_defect') {
        this.#note(
          `"${candidate.title}" looks like ${answer.classification.replace(/_/g, ' ')}, not a defect in the site: ${answer.description.slice(0, 300)}`,
          answer.classification,
        );
        return;
      }
      if (answer !== undefined) {
        report = {
          title: answer.title || candidate.title,
          severity: answer.severity,
          category: answer.category,
          description: answer.description || candidate.description,
          ...(answer.expected === '' ? {} : { expected: answer.expected }),
          ...(answer.actual === '' ? {} : { actual: answer.actual }),
          ...(answer.rootCause === '' ? {} : { rootCause: answer.rootCause }),
          ...(answer.suggestedFix === '' ? {} : { suggestedFix: answer.suggestedFix }),
        };
      }
    }

    const proposed: Confidence = consistent ? 'confirmed' : 'suspected';
    const { finding, created } = this.#store.recordFinding({
      ...(candidate.testResultId === undefined ? {} : { testResultId: candidate.testResultId }),
      fingerprint: candidate.key,
      title: report.title.slice(0, 200),
      category: report.category,
      severity: report.severity,
      confidence: capConfidence(proposed, candidate.oracleLevel),
      oracleLevel: candidate.oracleLevel,
      description: `${report.description}\n\nReproduction: ${reproduced}.`,
      ...(candidate.url === undefined ? {} : { url: candidate.url }),
      browser: this.#engine.browser,
      viewport: this.#engine.viewport,
      reproSteps: candidate.reproSteps,
      ...(report.expected === undefined ? {} : { expected: report.expected }),
      ...(report.actual === undefined ? {} : { actual: report.actual }),
      ...(report.rootCause === undefined ? {} : { rootCause: report.rootCause }),
      ...(report.suggestedFix === undefined ? {} : { suggestedFix: report.suggestedFix }),
      evidenceIds: [...new Set(evidenceIds)],
    });
    if (created) this.#cp.findings.created += 1;
    else this.#cp.findings.seenAgain += 1;
    this.#cp.findings.keys.push(finding.displayKey);
    this.#note(
      `${created ? 'Reported' : 'Seen again'}: ${finding.displayKey} ${finding.title} (${finding.severity}, ${finding.confidence}).`,
    );
  }

  /** One more try at the problem: open the page again, or run the scenario again. */
  async #reproduce(
    candidate: Candidate,
    attempt: number,
  ): Promise<{ seen: boolean; evidenceIds: string[] }> {
    if (candidate.scenarioIndex !== undefined) {
      const outcome = await this.#runScenario(candidate.scenarioIndex, attempt + 2);
      if (candidate.kind === 'assertion') {
        const seen = outcome.failure?.stepIndex === candidate.stepIndex;
        return { seen, evidenceIds: seen ? (outcome.failure?.evidenceIds ?? []) : [] };
      }
      const seen =
        candidate.match !== undefined &&
        outcome.issues.some((b) => reappeared(signalOf(candidate), b.items, b.at));
      return { seen, evidenceIds: [] };
    }
    if (candidate.url === undefined) return { seen: false, evidenceIds: [] };
    const view: PageView = { url: candidate.url, elements: new Map() };
    const permit = await this.#permit('browser.navigate', { url: candidate.url }, view);
    if (!permit.allowed) return { seen: false, evidenceIds: [] };
    const session = await this.#engine.open(this.#abort.signal);
    try {
      const nav = await this.#act(
        session,
        'browser.navigate',
        { url: candidate.url },
        `Open ${routePattern(candidate.url)} again to check "${candidate.title}"`,
      );
      if (nav.result.status === 'error') return { seen: false, evidenceIds: [] };
      const model = await this.#pageModel(session, 'Collect console and network problems');
      return {
        seen: reappeared(signalOf(candidate), model.issues, model.url || candidate.url),
        evidenceIds: [],
      };
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  // ── Report ────────────────────────────────────────────────────────────────────────────────────

  async #report(): Promise<RunOutcome> {
    this.#checkStop();
    this.#phase = 'report';
    const state = this.#store.state();
    if (state !== 'reporting') {
      if (!canTransitionRun(state, 'reporting')) {
        throw new RunFailure(this.#cp.stopReason ?? 'The run could not reach its report.');
      }
      this.#store.transition('reporting', this.#cp.stopReason);
    }
    this.#save();
    const counts = new Map<TestResultStatus, number>();
    for (const r of this.#cp.results) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
    const findings = this.#cp.findings.created + this.#cp.findings.seenAgain;
    const outcome: RunOutcome =
      this.#cp.stopReason !== undefined
        ? 'incomplete'
        : findings > 0
          ? 'issues_found'
          : this.#cp.results.length > 0 && (counts.get('passed') ?? 0) === 0
            ? 'incomplete'
            : 'passed';
    const usage = this.#budget.usage;
    const lines = [
      `Outcome: ${outcome.replace('_', ' ')}`,
      ...(this.#cp.stopReason === undefined ? [] : [`Stopped early: ${this.#cp.stopReason}`]),
      `Pages explored: ${String(this.#cp.pages.length)}`,
      `Scenarios run: ${String(this.#cp.results.length)} (${
        [...counts.entries()].map(([s, n]) => `${String(n)} ${s}`).join(', ') || 'none'
      })`,
      `Findings: ${String(this.#cp.findings.created)} new, ${String(this.#cp.findings.seenAgain)} seen before${
        this.#cp.findings.keys.length === 0 ? '' : ` (${this.#cp.findings.keys.join(', ')})`
      }`,
      `Not reported because they did not happen again: ${String(this.#cp.notReproduced)}`,
      `AI calls: ${String(usage.llmCalls)}, estimated cost $${usage.costUsd.toFixed(2)}; browser actions: ${String(usage.actions)}`,
    ];
    await this.#store.saveText('engine_log', 'Run summary', lines.join('\n'));
    this.#note(lines.slice(0, 5).join(' · '));
    this.#store.setOutcome(outcome, this.#cp.stopReason);
    this.#store.transition('completed');
    return outcome;
  }
}

type StepStatus = 'passed' | 'failed' | 'healed' | 'skipped' | 'error';
interface StepExtra {
  resolvedLocator?: string;
  expected?: string;
  actual?: string;
  error?: string;
  startedAt?: number;
}

function signalOf(candidate: Candidate) {
  return {
    key: candidate.key,
    category: candidate.category,
    severity: candidate.severity,
    title: candidate.title,
    description: candidate.description,
    match: candidate.match ?? { type: '', text: '' },
  };
}

function engineTargetSafe(target: Parameters<typeof engineTarget>[0]): unknown {
  try {
    return engineTarget(target);
  } catch {
    return target;
  }
}
