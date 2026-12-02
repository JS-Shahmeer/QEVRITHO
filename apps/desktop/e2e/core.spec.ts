import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Work package 4 acceptance: the core service runs in its own process, answers through the bridge,
 * and when it is killed the UI shows a banner while the supervisor brings it back.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let app: ElectronApplication;
let page: Page;

interface Health {
  ok: boolean;
  data?: { status: string; pid: number };
  error?: { kind: string };
}

function coreHealth(): Promise<Health> {
  return page.evaluate(async () => {
    const bridge = (
      globalThis as unknown as { qevritho: { invoke: (c: string, p: unknown) => Promise<unknown> } }
    ).qevritho;
    return (await bridge.invoke('core.health', {})) as Health;
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test.beforeAll(async () => {
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: {
      ...process.env,
      QEV_LOG_LEVEL: 'warn',
      QEV_USER_DATA_DIR: mkdtempSync(join(tmpdir(), 'qev-e2e-')),
    },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app.close();
});

test('the core service runs in a separate process and answers through the bridge', async () => {
  const health = await coreHealth();
  expect(health.ok).toBe(true);
  expect(health.data?.status).toBe('ready');
  const corePid = health.data?.pid ?? 0;
  const mainPid = await app.evaluate(() => process.pid);
  expect(corePid).toBeGreaterThan(0);
  expect(corePid).not.toBe(mainPid);
  await expect(page.getByTestId('core-status')).toHaveText('Running');
  await expect(page.getByTestId('core-pid')).toHaveText(String(corePid));
});

test('killing the core shows a banner, and the core comes back with a new process', async () => {
  const before = await coreHealth();
  const oldPid = before.data?.pid ?? 0;
  expect(oldPid).toBeGreaterThan(0);

  // Record every status the UI receives, so a fast restart cannot slip past the assertions.
  await page.evaluate(() => {
    const g = globalThis as unknown as {
      qevritho: { subscribe: (t: string, h: (p: { status: string }) => void) => () => void };
      __coreStatuses: string[];
    };
    g.__coreStatuses = [];
    g.qevritho.subscribe('core.status', ({ status }) => g.__coreStatuses.push(status));
  });

  process.kill(oldPid, 'SIGKILL');

  await expect
    .poll(
      () =>
        page.evaluate(() => (globalThis as unknown as { __coreStatuses: string[] }).__coreStatuses),
      {
        timeout: 15_000,
      },
    )
    .toEqual(['restarting', 'ready']);

  const banner = page.getByTestId('core-banner');
  await expect(banner).toContainText('recovered after a crash');
  await expect(page.getByTestId('core-status')).toHaveText('Running');

  const after = await coreHealth();
  expect(after.ok).toBe(true);
  expect(after.data?.pid).not.toBe(oldPid);
  await expect(page.getByTestId('core-pid')).toHaveText(String(after.data?.pid));
  expect(isAlive(oldPid)).toBe(false);

  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toBeHidden();
});

test('closing the app stops the core process (no orphans)', async () => {
  const health = await coreHealth();
  const corePid = health.data?.pid ?? 0;
  expect(isAlive(corePid)).toBe(true);
  await app.close();
  await expect.poll(() => isAlive(corePid), { timeout: 10_000 }).toBe(false);
});
