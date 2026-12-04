import type { CoreHealth } from '@qevritho/contracts';
import {
  createRpcClient,
  QevError,
  type MessageEndpoint,
  type QevLogger,
  type RpcClient,
} from '@qevritho/shared';

/** `stopped` is internal (app quitting); the others are broadcast to the UI as `core.status`. */
export type CoreStatus = 'starting' | 'ready' | 'restarting' | 'failed' | 'stopped';

/** What the supervisor needs from a spawned core process (Electron's utilityProcess in the app). */
export interface CoreProcessHandle {
  readonly pid: number | undefined;
  readonly endpoint: MessageEndpoint;
  onExit(listener: (code: number) => void): void;
  kill(): void;
}

export interface CoreSupervisorOptions {
  spawn: () => CoreProcessHandle;
  logger: QevLogger;
  onStatus?: (status: CoreStatus) => void;
  onEvent?: (topic: string, payload: unknown) => void;
  /** How long a fresh core gets to answer its first health check. Default 10 s. */
  readyTimeoutMs?: number;
  requestTimeoutMs?: number;
  /** Delay before each restart, indexed by the number of recent crashes. */
  backoffMs?: readonly number[];
  /** More than this many crashes inside `crashWindowMs` means the core is marked failed. */
  maxCrashes?: number;
  crashWindowMs?: number;
  /** How long the core gets to exit after a shutdown request before it is killed. Default 4 s. */
  shutdownTimeoutMs?: number;
  now?: () => number;
}

interface Waiter {
  resolve: () => void;
  reject: (error: QevError) => void;
}

const FAILED_MESSAGE = 'The core service could not be restarted. Close and reopen QEVRITHO.';

/**
 * Starts the core service, keeps it alive and routes requests to it (ADR-002). A crash rejects the
 * requests in flight, then the core is restarted with backoff; repeated crashes mark it failed rather
 * than restarting forever.
 */
export class CoreSupervisor {
  readonly #options: Required<Omit<CoreSupervisorOptions, 'onStatus' | 'onEvent'>> &
    Pick<CoreSupervisorOptions, 'onStatus' | 'onEvent'>;
  #status: CoreStatus = 'stopped';
  #current: { handle: CoreProcessHandle; client: RpcClient } | undefined;
  #crashes: number[] = [];
  #restarts = 0;
  #waiters: Waiter[] = [];
  #stopping: Promise<void> | undefined;
  #restartTimer: ReturnType<typeof setTimeout> | undefined;
  #exitWaiter: (() => void) | undefined;

  constructor(options: CoreSupervisorOptions) {
    this.#options = {
      readyTimeoutMs: 10_000,
      requestTimeoutMs: 30_000,
      backoffMs: [250, 1_000, 2_000, 4_000, 8_000],
      maxCrashes: 5,
      crashWindowMs: 60_000,
      shutdownTimeoutMs: 4_000,
      now: Date.now,
      ...options,
    };
  }

  get status(): CoreStatus {
    return this.#status;
  }

  get restarts(): number {
    return this.#restarts;
  }

  get pid(): number | undefined {
    return this.#current?.handle.pid;
  }

  start(): void {
    if (this.#current !== undefined || this.#stopping !== undefined) return;
    this.#setStatus('starting');
    this.#launch();
  }

  async request(
    channel: string,
    payload: unknown,
    options: { timeoutMs?: number } = {},
  ): Promise<unknown> {
    if (this.#status !== 'ready') await this.#waitUntilReady();
    const current = this.#current;
    if (current === undefined)
      throw new QevError('unavailable', 'The core service is not running.');
    return current.client.request(channel, payload, {
      timeoutMs: options.timeoutMs ?? this.#options.requestTimeoutMs,
    });
  }

  async health(): Promise<CoreHealth> {
    return (await this.request('core.health', {})) as CoreHealth;
  }

  /** Ask the core to shut down cleanly; kill it if it does not exit in time. Never restarts. */
  stop(): Promise<void> {
    this.#stopping ??= this.#stop();
    return this.#stopping;
  }

  async #stop(): Promise<void> {
    clearTimeout(this.#restartTimer);
    this.#rejectWaiters(new QevError('unavailable', 'QEVRITHO is shutting down.'));
    const current = this.#current;
    if (current === undefined) {
      this.#setStatus('stopped');
      return;
    }
    const exited = new Promise<void>((resolve) => {
      this.#exitWaiter = resolve;
    });
    current.client.control('shutdown');
    const inTime = await Promise.race([
      exited.then(() => true),
      new Promise<false>((resolve) =>
        setTimeout(() => {
          resolve(false);
        }, this.#options.shutdownTimeoutMs),
      ),
    ]);
    if (!inTime) {
      this.#options.logger.warn('core supervisor: core did not exit in time, killing it');
      current.handle.kill();
      await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 1_000))]);
    }
    this.#setStatus('stopped');
  }

  #launch(): void {
    const { logger, spawn, onEvent, readyTimeoutMs } = this.#options;
    let handle: CoreProcessHandle;
    try {
      handle = spawn();
    } catch (error) {
      logger.error({ err: error }, 'core supervisor: failed to spawn the core');
      this.#handleCrash();
      return;
    }
    const client = createRpcClient(handle.endpoint, {
      logger,
      ...(onEvent === undefined ? {} : { onEvent }),
    });
    const current = { handle, client };
    this.#current = current;
    handle.onExit((code) => {
      this.#onExit(current, code);
    });

    client.request('core.health', {}, { timeoutMs: readyTimeoutMs }).then(
      () => {
        if (this.#current !== current || this.#stopping !== undefined) return;
        logger.info(
          { pid: handle.pid, restarts: this.#restarts },
          'core supervisor: core is ready',
        );
        this.#setStatus('ready');
        this.#resolveWaiters();
      },
      (error: unknown) => {
        if (this.#current !== current) return;
        logger.error({ err: error }, 'core supervisor: core failed its first health check');
        handle.kill();
      },
    );
  }

  #onExit(exited: { handle: CoreProcessHandle; client: RpcClient }, code: number): void {
    if (this.#current !== exited) return;
    this.#current = undefined;
    exited.client.dispose(
      new QevError(
        'unavailable',
        'The core service stopped unexpectedly. Please try again in a moment.',
      ),
    );
    if (this.#stopping !== undefined) {
      this.#exitWaiter?.();
      return;
    }
    this.#options.logger.error(
      { code, pid: exited.handle.pid },
      'core supervisor: core exited unexpectedly',
    );
    this.#handleCrash();
  }

  #handleCrash(): void {
    const { now, crashWindowMs, maxCrashes, backoffMs } = this.#options;
    const at = now();
    this.#crashes = [...this.#crashes.filter((t) => at - t < crashWindowMs), at];
    if (this.#crashes.length > maxCrashes) {
      this.#options.logger.error(
        { crashes: this.#crashes.length },
        'core supervisor: giving up on the core',
      );
      this.#setStatus('failed');
      this.#rejectWaiters(new QevError('unavailable', FAILED_MESSAGE));
      return;
    }
    this.#setStatus('restarting');
    const delay = backoffMs[Math.min(this.#crashes.length - 1, backoffMs.length - 1)] ?? 1_000;
    this.#restartTimer = setTimeout(() => {
      if (this.#stopping !== undefined) return;
      this.#restarts++;
      this.#launch();
    }, delay);
  }

  #waitUntilReady(): Promise<void> {
    if (this.#status === 'failed')
      return Promise.reject(new QevError('unavailable', FAILED_MESSAGE));
    if (this.#stopping !== undefined || this.#status === 'stopped') {
      return Promise.reject(new QevError('unavailable', 'The core service is not running.'));
    }
    return new Promise<void>((resolve, reject) => {
      const waiter: Waiter = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      };
      const timer = setTimeout(() => {
        this.#waiters = this.#waiters.filter((w) => w !== waiter);
        reject(
          new QevError(
            'unavailable',
            'The core service is still starting. Please try again in a moment.',
          ),
        );
      }, this.#options.readyTimeoutMs);
      this.#waiters.push(waiter);
    });
  }

  #resolveWaiters(): void {
    for (const waiter of this.#waiters.splice(0)) waiter.resolve();
  }

  #rejectWaiters(error: QevError): void {
    for (const waiter of this.#waiters.splice(0)) waiter.reject(error);
  }

  #setStatus(status: CoreStatus): void {
    if (this.#status === status) return;
    this.#status = status;
    this.#options.onStatus?.(status);
  }
}
