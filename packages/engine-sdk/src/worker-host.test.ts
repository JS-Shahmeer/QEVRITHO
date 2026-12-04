import { createLogger, isProcessAlive, listDescendants, waitForExit } from '@qevritho/shared';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import type { EngineEvent } from './contract.js';
import { localHost, WorkerHost } from './worker-host.js';

const entry = join(import.meta.dirname, '..', 'test-fixtures', 'demo-worker.mjs');
const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});
const hosts: WorkerHost[] = [];
// Killing lists processes first; on Windows that runs PowerShell, which can take seconds on CI.
afterEach(async () => {
  for (const h of hosts.splice(0)) await h.kill();
}, 60_000);

const config = {
  runId: 'run-1',
  artifactsDir: '/tmp/never-written',
  scope: { allowedOrigins: ['https://shop.example.com'], excludedPaths: [] },
};

function start(secrets: Record<string, string> = {}) {
  const events: [string, EngineEvent][] = [];
  const host = WorkerHost.start({
    entry,
    logger,
    cancelGraceMs: 1_000,
    resolveSecret: (_session, ref) => {
      const value = secrets[ref];
      return value === undefined
        ? Promise.reject(new Error('unknown secret'))
        : Promise.resolve(value);
    },
    onEvent: (sessionId, event) => events.push([sessionId, event]),
  });
  hosts.push(host);
  return { host, events };
}

describe('WorkerHost', () => {
  it('detects, opens a session, acts and streams events over stdio', async () => {
    const { host, events } = start();
    await expect(host.detect(localHost('/tools'))).resolves.toMatchObject({
      engineId: 'demo',
      status: 'ok',
    });
    const session = await host.openSession(config);
    const result = await host.act(session, 'demo.echo', { text: 'hello' });
    expect(result).toMatchObject({
      status: 'ok',
      data: { text: 'hello', origins: ['https://shop.example.com'] },
    });
    expect(events).toEqual([[session, { type: 'echoed', data: 'hello' }]]);
  }, 30_000);

  it('validates action input and rejects unknown capabilities with structured errors', async () => {
    const { host } = start();
    const session = await host.openSession(config);
    await expect(host.act(session, 'demo.echo', { text: 42 })).resolves.toMatchObject({
      status: 'error',
      kind: 'configuration_error',
    });
    await expect(host.act(session, 'demo.fly', {})).resolves.toMatchObject({
      status: 'error',
      kind: 'unsupported',
    });
  }, 30_000);

  it('lets the worker resolve secret references through the core', async () => {
    const { host } = start({ 'secret:pw': 'hunter2hunter2' });
    const session = await host.openSession(config);
    await expect(host.act(session, 'demo.secret', { ref: 'secret:pw' })).resolves.toMatchObject({
      status: 'ok',
      data: { length: 14 },
    });
  }, 30_000);

  it('cancels a cooperative action without killing the worker', async () => {
    const { host } = start();
    const session = await host.openSession(config);
    const controller = new AbortController();
    const pending = host.act(session, 'demo.wait', { ms: 60_000 }, controller.signal);
    setTimeout(() => {
      controller.abort();
    }, 100);
    await expect(pending).resolves.toMatchObject({ status: 'error', kind: 'cancelled' });
    expect(host.exited).toBe(false);
  }, 30_000);

  it('kills a stuck worker on cancel and leaves no orphan processes', async () => {
    const { host } = start();
    const session = await host.openSession(config);
    const spawned = await host.act(session, 'demo.spawn', {});
    const childPid = (spawned as { data: { pid: number } }).data.pid;
    const workerPid = host.pid ?? 0;
    expect(await listDescendants(workerPid)).toContain(childPid);

    const controller = new AbortController();
    const pending = host.act(session, 'demo.stubborn', {}, controller.signal);
    controller.abort();
    await expect(pending).resolves.toMatchObject({ status: 'error', kind: 'cancelled' });

    expect(await waitForExit(workerPid, 10_000)).toBe(true);
    expect(await waitForExit(childPid, 10_000)).toBe(true);
    expect(isProcessAlive(childPid)).toBe(false);
  }, 60_000);

  it('shuts down cleanly, closing sessions and their processes', async () => {
    const { host } = start();
    const session = await host.openSession(config);
    const spawned = await host.act(session, 'demo.spawn', {});
    const childPid = (spawned as { data: { pid: number } }).data.pid;
    await host.shutdown(5_000);
    expect(host.exited).toBe(true);
    expect(await waitForExit(childPid, 10_000)).toBe(true);
  }, 60_000);
});
