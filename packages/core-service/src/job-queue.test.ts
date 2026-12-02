import { describe, expect, it } from 'vitest';
import { JobQueue } from './job-queue.js';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** A job that runs until released or aborted. */
function blockingJob(gate: Promise<void>) {
  return (signal: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      void gate.then(resolve);
      signal.addEventListener('abort', () => {
        reject(new Error('aborted'));
      });
    });
}

describe('JobQueue', () => {
  it('runs jobs in order and respects the concurrency limit', async () => {
    const queue = new JobQueue({ concurrency: 1 });
    const order: number[] = [];
    const gate = deferred();
    queue.enqueue({
      kind: 'a',
      run: async (s) => {
        await blockingJob(gate.promise)(s);
        order.push(1);
      },
    });
    queue.enqueue({
      kind: 'b',
      run: () => {
        order.push(2);
        return Promise.resolve();
      },
    });
    expect(queue.stats()).toEqual({ queued: 1, running: 1 });
    gate.resolve();
    await queue.onIdle();
    expect(order).toEqual([1, 2]);
    expect(queue.stats()).toEqual({ queued: 0, running: 0 });
  });

  it('runs up to `concurrency` jobs at once', () => {
    const queue = new JobQueue({ concurrency: 2 });
    const gate = deferred();
    for (let i = 0; i < 3; i++) queue.enqueue({ kind: 'x', run: blockingJob(gate.promise) });
    expect(queue.stats()).toEqual({ queued: 1, running: 2 });
    gate.resolve();
  });

  it('records success and failure', async () => {
    const queue = new JobQueue();
    const ok = queue.enqueue({ kind: 'ok', run: () => Promise.resolve() });
    const bad = queue.enqueue({ kind: 'bad', run: () => Promise.reject(new Error('boom')) });
    await queue.onIdle();
    expect(queue.get(ok)?.status).toBe('succeeded');
    expect(queue.get(bad)).toMatchObject({ status: 'failed', error: 'boom' });
  });

  it('cancels a queued job without running it', async () => {
    const queue = new JobQueue();
    const gate = deferred();
    queue.enqueue({ kind: 'first', run: blockingJob(gate.promise) });
    let ran = false;
    const second = queue.enqueue({
      kind: 'second',
      run: () => {
        ran = true;
        return Promise.resolve();
      },
    });
    expect(queue.cancel(second)).toBe(true);
    gate.resolve();
    await queue.onIdle();
    expect(ran).toBe(false);
    expect(queue.get(second)?.status).toBe('cancelled');
  });

  it('aborts a running job through its signal', async () => {
    const queue = new JobQueue();
    const id = queue.enqueue({ kind: 'long', run: blockingJob(new Promise(() => undefined)) });
    expect(queue.cancel(id)).toBe(true);
    await queue.onIdle();
    expect(queue.get(id)?.status).toBe('cancelled');
    expect(queue.cancel(id)).toBe(false);
  });

  it('shutdown cancels everything, waits for running jobs, then refuses new work', async () => {
    const queue = new JobQueue();
    const running = queue.enqueue({ kind: 'long', run: blockingJob(new Promise(() => undefined)) });
    const queued = queue.enqueue({ kind: 'next', run: () => Promise.resolve() });
    await expect(queue.shutdown({ graceMs: 1_000 })).resolves.toBe(true);
    expect(queue.get(running)?.status).toBe('cancelled');
    expect(queue.get(queued)?.status).toBe('cancelled');
    expect(() => queue.enqueue({ kind: 'late', run: () => Promise.resolve() })).toThrow(
      /shut down/,
    );
  });

  it('shutdown reports a job that ignores cancellation', async () => {
    const queue = new JobQueue();
    queue.enqueue({ kind: 'stubborn', run: () => new Promise(() => undefined) });
    await expect(queue.shutdown({ graceMs: 20 })).resolves.toBe(false);
  });

  it('keeps a bounded history of finished jobs', async () => {
    const queue = new JobQueue({ historyLimit: 2 });
    const ids = [1, 2, 3].map(() => queue.enqueue({ kind: 'x', run: () => Promise.resolve() }));
    await queue.onIdle();
    expect(ids.map((id) => queue.get(id)?.status)).toEqual([undefined, 'succeeded', 'succeeded']);
  });
});
