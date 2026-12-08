import type { DetectionReport, EngineResult } from '@qevritho/contracts';
import {
  isProcessAlive,
  killProcessTree,
  listDescendants,
  newId,
  treeSpawnOptions,
  type QevLogger,
} from '@qevritho/shared';
import { spawn } from 'node:child_process';
import { ChannelError, createChannel, type Channel } from './channel.js';
import type { EngineEvent, ExecutionHost, SessionConfig } from './contract.js';
import { ResolveSecretParams, SESSION_EVENT, SessionEventData } from './protocol.js';
import { ResultBuilder } from './results.js';
import type { WorkerLauncher, WorkerProcess } from './worker-process.js';

export interface WorkerHostOptions {
  /** The worker's JavaScript entry (e.g. `@qevritho/engine-browser/worker`). */
  entry: string;
  logger: QevLogger;
  /** Answers a worker's request for a secret value. */
  resolveSecret: (sessionId: string, ref: string) => Promise<string>;
  onEvent?: (sessionId: string, event: EngineEvent) => void;
  /** Node-compatible runtime. Default: this process's executable (Electron runs it as Node). */
  execPath?: string;
  env?: Record<string, string>;
  /** How long an action may take after cancel before the worker is killed. Default 5 s. */
  cancelGraceMs?: number;
  /** Starts the worker another way (the desktop app). Default: a child process over stdio. */
  launcher?: WorkerLauncher;
}

/** The local ExecutionHost (TESTING_ENGINE_ARCHITECTURE §2) for this machine. */
export function localHost(toolsDir: string): ExecutionHost {
  const platform = process.platform;
  if (platform !== 'win32' && platform !== 'darwin' && platform !== 'linux') {
    throw new Error(`Unsupported platform: ${platform}`);
  }
  return { kind: 'local', platform, toolsDir };
}

/** A worker in a child process of this one, speaking over stdio. */
function spawnChildWorker(options: WorkerHostOptions): WorkerProcess {
  const child = spawn(options.execPath ?? process.execPath, [options.entry], {
    ...treeSpawnOptions(),
    stdio: ['pipe', 'pipe', 'pipe'],
    // Electron's executable behaves as plain Node with this set; plain Node ignores it.
    env: { ...process.env, ...options.env, ELECTRON_RUN_AS_NODE: '1' },
  });
  child.stdin.on('error', () => undefined);
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8');
    let newline = stderr.indexOf('\n');
    while (newline !== -1) {
      const line = stderr.slice(0, newline).trim();
      stderr = stderr.slice(newline + 1);
      if (line !== '') options.logger.debug({ line }, 'engine worker stderr');
      newline = stderr.indexOf('\n');
    }
  });
  return {
    get pid() {
      return child.pid;
    },
    input: child.stdout,
    write: (text) => !child.stdin.destroyed && child.stdin.write(text),
    onExit: (listener) => {
      child.once('exit', (code) => {
        listener(code);
      });
    },
  };
}

/**
 * Core side of one engine worker process. Every session and action goes through here, and so does
 * cleanup: `kill()` removes the worker with every process under it (browsers included), so a
 * cancelled run leaves no orphans (spec Rule 6).
 */
export class WorkerHost {
  readonly #child: WorkerProcess;
  readonly #channel: Channel;
  readonly #options: WorkerHostOptions;
  #exited = false;
  readonly #exit: Promise<number | null>;

  private constructor(child: WorkerProcess, options: WorkerHostOptions) {
    this.#child = child;
    this.#options = options;
    this.#exit = new Promise((resolve) => {
      child.onExit((code) => {
        this.#exited = true;
        resolve(code);
      });
    });
    this.#channel = createChannel({
      input: child.input,
      output: { write: (line) => child.write(line) },
      onRequest: async (method, params) => {
        if (method !== 'resolveSecret') {
          throw new ChannelError('validation', `The core does not answer "${method}".`);
        }
        const { sessionId, ref } = ResolveSecretParams.parse(params);
        return { value: await options.resolveSecret(sessionId, ref) };
      },
      onEvent: (name, data) => {
        if (name !== SESSION_EVENT) return;
        const parsed = SessionEventData.safeParse(data);
        if (parsed.success) options.onEvent?.(parsed.data.sessionId, parsed.data.event);
      },
      onMalformed: () => {
        options.logger.warn('engine worker: ignored a malformed line');
      },
    });
  }

  /** Starts a worker child process for one engine, over stdio. */
  static start(options: WorkerHostOptions): WorkerHost {
    return new WorkerHost(spawnChildWorker(options), options);
  }

  /** Starts a worker for one engine with `options.launcher`, or as a child process without one. */
  static async launch(options: WorkerHostOptions): Promise<WorkerHost> {
    if (options.launcher === undefined) return WorkerHost.start(options);
    const child = await options.launcher({ entry: options.entry, env: options.env ?? {} });
    return new WorkerHost(child, options);
  }

  get pid(): number | undefined {
    return this.#child.pid;
  }

  get exited(): boolean {
    return this.#exited;
  }

  async detect(host: ExecutionHost): Promise<DetectionReport> {
    return (await this.#channel.request(
      'detect',
      { host },
      { timeoutMs: 60_000 },
    )) as DetectionReport;
  }

  async install(host: ExecutionHost): Promise<DetectionReport> {
    return (await this.#channel.request('install', { host })) as DetectionReport;
  }

  async openSession(config: SessionConfig): Promise<string> {
    const { sessionId } = (await this.#channel.request(
      'openSession',
      { config },
      { timeoutMs: 120_000 },
    )) as { sessionId: string };
    return sessionId;
  }

  /**
   * Runs one action. When `signal` aborts, the worker is asked to cancel; if it hasn't answered
   * within the grace period it is killed with its whole process tree.
   */
  async act(
    sessionId: string,
    capability: string,
    input: unknown,
    signal?: AbortSignal,
  ): Promise<EngineResult> {
    const result = new ResultBuilder();
    if (signal?.aborted === true) return result.error('cancelled', 'Cancelled before it started.');
    const actionId = newId();
    const request = this.#channel.request('act', { sessionId, actionId, capability, input });
    let onAbort: (() => void) | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    const cancelled = new Promise<EngineResult>((resolve) => {
      onAbort = () => {
        void this.#channel.request('cancel', { actionId }).catch(() => undefined);
        killTimer = setTimeout(() => {
          void this.kill().then(() => {
            resolve(result.error('cancelled', 'Cancelled; the engine was stopped.'));
          });
        }, this.#options.cancelGraceMs ?? 5_000);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([
        request.then(
          (value) => value as EngineResult,
          (error: unknown) =>
            signal?.aborted === true
              ? result.error('cancelled', 'Cancelled; the engine was stopped.')
              : result.error(
                  'engine_failure',
                  error instanceof Error ? error.message : 'The engine failed.',
                ),
        ),
        cancelled,
      ]);
    } finally {
      if (killTimer !== undefined) clearTimeout(killTimer);
      if (onAbort !== undefined) signal?.removeEventListener('abort', onAbort);
    }
  }

  async closeSession(sessionId: string): Promise<void> {
    await this.#channel.request('closeSession', { sessionId }, { timeoutMs: 30_000 });
  }

  /** Asks the worker to close its sessions and exit; kills it if it doesn't within `graceMs`. */
  async shutdown(graceMs = 10_000): Promise<void> {
    const pid = this.#child.pid;
    if (this.#exited || pid === undefined) return;
    // Snapshot first: once the worker exits, its orphans would be re-parented and untraceable.
    const descendants = await listDescendants(pid);
    await this.#channel.request('shutdown', {}, { timeoutMs: graceMs }).catch(() => undefined);
    if (!(await this.#waitForExitEvent(graceMs))) {
      await this.kill();
      return;
    }
    for (const survivor of descendants) {
      if (isProcessAlive(survivor)) await killProcessTree(survivor, { graceMs: 1_000 });
    }
  }

  /** Waits for the worker's own exit event (not just an OS poll), so `exited` is settled after. */
  async #waitForExitEvent(timeoutMs: number): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, timeoutMs);
    });
    try {
      return await Promise.race([this.#exit.then(() => true as const), timedOut]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Removes the worker and every process it started, on every OS. Safe to call repeatedly. */
  async kill(): Promise<void> {
    const pid = this.#child.pid;
    if (pid === undefined) return;
    const descendants = this.#exited ? [] : await listDescendants(pid);
    if (isProcessAlive(pid)) await killProcessTree(pid, { graceMs: 3_000 });
    this.#channel.failPending(new ChannelError('cancelled', 'The engine was stopped.'));
    // Anything that escaped the tree (e.g. a browser in its own process group) goes too.
    for (const survivor of descendants) {
      if (isProcessAlive(survivor)) await killProcessTree(survivor, { graceMs: 1_000 });
    }
    await this.#waitForExitEvent(5_000);
  }
}
