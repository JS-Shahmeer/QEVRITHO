import { localHost, WorkerHost } from '@qevritho/engine-sdk';
import { createLogger, isProcessAlive, listDescendants } from '@qevritho/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureSites, type FixtureSites } from './test-support/fixture-site.js';

/**
 * The browser engine in its own worker process, as the core runs it. The key check (spec Rule 6):
 * cancelling a stuck run removes the worker and every browser process it started, on Windows too.
 */
const entry = fileURLToPath(new URL('../dist/worker.js', import.meta.url));
const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});
let sites: FixtureSites;
let artifactsDir: string;

beforeAll(async () => {
  sites = await startFixtureSites();
  artifactsDir = mkdtempSync(join(tmpdir(), 'qev-worker-'));
});
afterAll(async () => {
  await sites.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});

const sessionConfig = () => ({
  runId: 'run-worker',
  artifactsDir,
  scope: { allowedOrigins: [sites.shop], excludedPaths: [] },
});

async function waitUntilGone(pids: number[], timeoutMs = 15_000): Promise<number[]> {
  const deadline = Date.now() + timeoutMs;
  let alive = pids.filter((p) => isProcessAlive(p));
  while (alive.length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    alive = alive.filter((p) => isProcessAlive(p));
  }
  return alive;
}

describe('browser engine worker', { timeout: 120_000 }, () => {
  it('runs actions in a worker process', async () => {
    const host = WorkerHost.start({
      entry,
      logger,
      resolveSecret: () => Promise.reject(new Error('none')),
    });
    try {
      const report = await host.detect(localHost(artifactsDir));
      expect(report, JSON.stringify(report)).toMatchObject({ status: 'ok' });
      const session = await host.openSession(sessionConfig());
      await expect(
        host.act(session, 'browser.navigate', { url: `${sites.shop}/about` }),
      ).resolves.toMatchObject({ status: 'ok', data: { title: 'About' } });
      await host.closeSession(session);
    } finally {
      await host.shutdown();
    }
  });

  it('cancelling a stuck run leaves zero orphan processes', async () => {
    const host = WorkerHost.start({
      entry,
      logger,
      cancelGraceMs: 1_000,
      resolveSecret: () => Promise.reject(new Error('none')),
    });
    const workerPid = host.pid ?? 0;
    const session = await host.openSession(sessionConfig());
    await host.act(session, 'browser.navigate', { url: `${sites.shop}/` });
    const tree = await listDescendants(workerPid);
    expect(tree.length).toBeGreaterThan(0); // the browser and its helpers

    const controller = new AbortController();
    const stuck = host.act(
      session,
      'browser.navigate',
      { url: `${sites.shop}/hang` },
      controller.signal,
    );
    setTimeout(() => {
      controller.abort();
    }, 500);
    await expect(stuck).resolves.toMatchObject({ status: 'error', kind: 'cancelled' });

    // The run is cancelled: remove the worker with everything under it.
    await host.kill();
    expect(await waitUntilGone([workerPid, ...tree])).toEqual([]);
  });

  it('shuts down cleanly, closing the browser', async () => {
    const host = WorkerHost.start({
      entry,
      logger,
      resolveSecret: () => Promise.reject(new Error('none')),
    });
    const workerPid = host.pid ?? 0;
    const session = await host.openSession(sessionConfig());
    await host.act(session, 'browser.navigate', { url: `${sites.shop}/` });
    const tree = await listDescendants(workerPid);
    await host.shutdown(15_000);
    expect(await waitUntilGone([workerPid, ...tree])).toEqual([]);
  });
});
