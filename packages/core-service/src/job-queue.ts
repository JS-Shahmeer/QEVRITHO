import { newId, type QevLogger } from '@qevritho/shared';

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';

export interface JobSpec {
  /** Short machine name such as `run.execute`; used in logs and the job list. */
  kind: string;
  /** The work. Must stop promptly when `signal` aborts (spec Rule 6: no hangs). */
  run: (signal: AbortSignal) => Promise<void>;
}

export interface JobRecord {
  id: string;
  kind: string;
  status: JobStatus;
  /** Present when the job failed; already safe to log. */
  error?: string;
}

interface JobEntry extends JobRecord {
  spec: JobSpec;
  controller: AbortController;
}

export interface JobQueueOptions {
  /** Jobs that may run at once. Default 1. */
  concurrency?: number;
  /** Finished jobs kept for `get`. Default 100. */
  historyLimit?: number;
  logger?: QevLogger;
}

/**
 * In-process FIFO job queue with a concurrency limit and cooperative cancellation (skeleton for
 * work package 13, which runs agent sessions through it). Jobs are not persisted yet.
 */
export class JobQueue {
  readonly #concurrency: number;
  readonly #historyLimit: number;
  readonly #logger: QevLogger | undefined;
  readonly #jobs = new Map<string, JobEntry>();
  readonly #queue: JobEntry[] = [];
  readonly #idleWaiters: (() => void)[] = [];
  #running = 0;
  #closed = false;

  constructor(options: JobQueueOptions = {}) {
    this.#concurrency = Math.max(1, options.concurrency ?? 1);
    this.#historyLimit = Math.max(0, options.historyLimit ?? 100);
    this.#logger = options.logger;
  }

  enqueue(spec: JobSpec): string {
    if (this.#closed) throw new Error('The job queue is shut down.');
    const entry: JobEntry = {
      id: newId(),
      kind: spec.kind,
      status: 'queued',
      spec,
      controller: new AbortController(),
    };
    this.#jobs.set(entry.id, entry);
    this.#queue.push(entry);
    this.#pump();
    return entry.id;
  }

  /** Cancel a queued or running job. Returns false if it is unknown or already finished. */
  cancel(id: string): boolean {
    const entry = this.#jobs.get(id);
    if (entry === undefined) return false;
    if (entry.status === 'queued') {
      this.#queue.splice(this.#queue.indexOf(entry), 1);
      this.#finish(entry, 'cancelled');
      return true;
    }
    if (entry.status === 'running') {
      entry.controller.abort();
      return true;
    }
    return false;
  }

  get(id: string): JobRecord | undefined {
    const entry = this.#jobs.get(id);
    if (entry === undefined) return undefined;
    return {
      id: entry.id,
      kind: entry.kind,
      status: entry.status,
      ...(entry.error === undefined ? {} : { error: entry.error }),
    };
  }

  stats(): { queued: number; running: number } {
    return { queued: this.#queue.length, running: this.#running };
  }

  /** Resolves when nothing is queued or running. */
  onIdle(): Promise<void> {
    if (this.#queue.length === 0 && this.#running === 0) return Promise.resolve();
    return new Promise((resolve) => this.#idleWaiters.push(resolve));
  }

  /**
   * Stop accepting jobs, cancel queued ones, abort running ones and wait up to `graceMs` for them to
   * stop. Resolves `true` if everything stopped in time.
   */
  async shutdown(options: { graceMs?: number } = {}): Promise<boolean> {
    this.#closed = true;
    for (const entry of this.#queue.splice(0)) this.#finish(entry, 'cancelled');
    for (const entry of this.#jobs.values())
      if (entry.status === 'running') entry.controller.abort();
    const graceMs = options.graceMs ?? 5_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<false>((resolve) => {
      timer = setTimeout(() => {
        resolve(false);
      }, graceMs);
    });
    const stopped = await Promise.race([this.onIdle().then(() => true as const), timedOut]);
    clearTimeout(timer);
    if (!stopped)
      this.#logger?.warn(
        { running: this.#running },
        'job queue: jobs did not stop within the grace period',
      );
    return stopped;
  }

  #pump(): void {
    while (this.#running < this.#concurrency && this.#queue.length > 0) {
      const entry = this.#queue.shift();
      if (entry !== undefined) this.#start(entry);
    }
    if (this.#running === 0 && this.#queue.length === 0) {
      for (const resolve of this.#idleWaiters.splice(0)) resolve();
    }
  }

  #start(entry: JobEntry): void {
    this.#running++;
    entry.status = 'running';
    const { signal } = entry.controller;
    void (async () => {
      try {
        await entry.spec.run(signal);
        this.#finish(entry, signal.aborted ? 'cancelled' : 'succeeded');
      } catch (error) {
        if (signal.aborted) {
          this.#finish(entry, 'cancelled');
        } else {
          this.#logger?.error({ jobId: entry.id, kind: entry.kind, err: error }, 'job failed');
          entry.error = error instanceof Error ? error.message : 'Unknown error';
          this.#finish(entry, 'failed');
        }
      } finally {
        this.#running--;
        this.#pump();
      }
    })();
  }

  #finish(entry: JobEntry, status: Exclude<JobStatus, 'queued' | 'running'>): void {
    entry.status = status;
    this.#trimHistory();
  }

  #trimHistory(): void {
    const finished = [...this.#jobs.values()].filter(
      (e) => e.status !== 'queued' && e.status !== 'running',
    );
    for (const entry of finished.slice(0, Math.max(0, finished.length - this.#historyLimit))) {
      this.#jobs.delete(entry.id);
    }
  }
}
