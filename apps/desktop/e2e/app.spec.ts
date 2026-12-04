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
 * Launches the BUILT app (`pnpm build` first) and checks the security boundary from the renderer's
 * point of view: the UI loads from app://, has no Node access, and the bridge refuses anything that
 * is not an allowlisted, schema-valid request.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');

// Chromium refuses to start its sandbox as root (e.g. some containers); CI runners are not root.
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let app: ElectronApplication;
let page: Page;

type Envelope = { ok: boolean; data?: unknown; error?: { kind: string; message: string } };

/** Calls the bridge with arbitrary (possibly forbidden) input, bypassing the typed renderer API. */
async function rawInvoke(channel: unknown, payload: unknown): Promise<Envelope> {
  return page.evaluate(
    async ([c, p]) => {
      const bridge = (
        globalThis as unknown as {
          qevritho: { invoke: (c: unknown, p: unknown) => Promise<unknown> };
        }
      ).qevritho;
      return (await bridge.invoke(c, p)) as Envelope;
    },
    [channel, payload] as const,
  );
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

// Routes live in the URL fragment (hash router), so only the document part must stay fixed.
const APP_URL = /^app:\/\/qevritho\/index\.html(#.*)?$/;

test('loads the UI from the app:// protocol, not file:// or http', () => {
  expect(page.url()).toMatch(APP_URL);
});

test('shows app info obtained through the secure bridge', async () => {
  const info = page.getByTestId('app-info');
  await expect(info).toBeVisible();
  await expect(info).toContainText('Electron');
});

test('renderer has no Node.js access', async () => {
  const globals = await page.evaluate(() => {
    const w = globalThis as Record<string, unknown>;
    return {
      require: typeof w['require'],
      process: typeof w['process'],
      module: typeof w['module'],
      bridgeKeys: Object.keys(w['qevritho'] as object).sort(),
      bridgeFrozen: Object.isFrozen(w['qevritho']),
    };
  });
  expect(globals).toEqual({
    require: 'undefined',
    process: 'undefined',
    module: 'undefined',
    bridgeKeys: ['invoke', 'subscribe'],
    bridgeFrozen: true,
  });
});

test('a valid allowlisted request succeeds', async () => {
  const result = await rawInvoke('app.info', {});
  expect(result.ok).toBe(true);
});

const forbiddenRequests: readonly [unknown, unknown][] = [
  ['fs.readFile', { path: 'C:\\Windows\\win.ini' }],
  ['shell.exec', { command: 'calc.exe' }],
  ['__proto__', {}],
  [42, {}],
];
for (const [channel, payload] of forbiddenRequests) {
  test(`rejects the unknown channel ${String(channel)}`, async () => {
    const result = await rawInvoke(channel, payload);
    expect(result.ok).toBe(false);
    expect(result.error?.kind).toBe('validation');
    expect(result.error?.message).toBe('Request rejected: unknown channel.');
  });
}

test('rejects a schema-invalid payload on a real channel', async () => {
  const result = await rawInvoke('projects.get', { projectId: '../../etc/passwd' });
  expect(result.ok).toBe(false);
  expect(result.error?.kind).toBe('validation');
});

test('reports unimplemented channels honestly', async () => {
  const result = await rawInvoke('runs.control', {
    runId: '01J00000000000000000000099',
    action: 'pause',
  });
  expect(result.ok).toBe(false);
  expect(result.error?.kind).toBe('unavailable');
  expect(result.error?.message).toMatch(/^Not implemented yet/);
});

test('blocks navigation away from the app', async () => {
  await page.evaluate(() => {
    (globalThis as unknown as { location: { href: string } }).location.href =
      'https://example.com/';
  });
  await page.waitForTimeout(500);
  expect(page.url()).toMatch(APP_URL);
});

test('blocks path traversal through the app protocol', async () => {
  const status = await page.evaluate(async () => {
    // out/main/index.js really exists one level above the renderer root.
    const attempts = ['app://qevritho/%2e%2e/main/index.js', 'app://qevritho/..%2Fmain%2Findex.js'];
    return Promise.all(attempts.map(async (url) => (await fetch(url)).status));
  });
  expect(status).toEqual([404, 404]);
});
