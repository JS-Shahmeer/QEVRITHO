import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Work package 6 acceptance: a key is stored encrypted (no plaintext anywhere on disk), is never
 * returned to the renderer, and revoke works.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
// Linux CI has no keyring, so Chromium falls back to its weak plain-text store and the UI must warn.
// Windows uses DPAPI and must report strong encryption.
const isLinux = process.platform === 'linux';
const launchArgs = isRoot ? ['--no-sandbox'] : [];
const KEY = 'sk-ant-api03-E2E-PLAINTEXT-MUST-NOT-LEAK-7Qx9';

let app: ElectronApplication;
let page: Page;
let userDataDir: string;

type Envelope = { ok: boolean; data?: unknown; error?: { kind: string; message: string } };

function rawInvoke(channel: string, payload: unknown): Promise<Envelope> {
  return page.evaluate(
    async ([c, p]) => {
      const bridge = (
        globalThis as unknown as {
          qevritho: { invoke: (c: string, p: unknown) => Promise<unknown> };
        }
      ).qevritho;
      return (await bridge.invoke(c, p)) as Envelope;
    },
    [channel, payload] as const,
  );
}

/** Every file in the data folder, as bytes, searched for the plaintext (DB, WAL, logs, caches). */
function filesContaining(dir: string, needle: string): string[] {
  const hits: string[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && readFileSync(full).includes(needle)) hits.push(full);
    }
  };
  walk(dir);
  return hits;
}

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-secrets-'));
  app = await electron.launch({
    args: [...launchArgs, mainEntry],
    env: { ...process.env, QEV_LOG_LEVEL: 'warn', QEV_USER_DATA_DIR: userDataDir },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app.close().catch(() => undefined);
});

async function openSettings(): Promise<void> {
  await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
}

test('saving a key through the UI never echoes the value back', async () => {
  await openSettings();
  if (isLinux) await expect(page.getByTestId('vault-weak')).toBeVisible();
  else await expect(page.getByTestId('vault-weak')).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('anthropic');
  await page.getByLabel('Value', { exact: true }).fill(KEY);
  await page.getByRole('button', { name: 'Save secret' }).click();
  await expect(page.getByText('Saved "anthropic"')).toBeVisible();
  await expect(page.getByLabel('Value', { exact: true })).toHaveValue('');
  await expect(page.getByTestId('secret-list')).toContainText('…7Qx9');

  const listed = await rawInvoke('secrets.list', {});
  expect(listed.ok).toBe(true);
  expect(JSON.stringify(listed)).not.toContain(KEY);
  expect(await page.content()).not.toContain(KEY);
});

test('the renderer cannot reach the vault channels that handle ciphertext', async () => {
  for (const channel of ['vault.ciphertext', 'vault.store', 'vault.list', 'vault.revoke']) {
    const result = await rawInvoke(channel, { secretId: '01J00000000000000000000001' });
    expect(result.ok).toBe(false);
    expect(result.error?.message).toBe('Request rejected: unknown channel.');
  }
});

test('the plaintext is nowhere on disk once the app has closed', async () => {
  await app.close();
  expect(existsSync(join(userDataDir, 'qevritho.db'))).toBe(true);
  expect(filesContaining(userDataDir, KEY)).toEqual([]);
  expect(filesContaining(userDataDir, 'E2E-PLAINTEXT-MUST-NOT-LEAK')).toEqual([]);

  // Reopen for the revoke test with the same data folder.
  app = await electron.launch({
    args: [...launchArgs, mainEntry],
    env: { ...process.env, QEV_LOG_LEVEL: 'warn', QEV_USER_DATA_DIR: userDataDir },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test('the saved key survives a restart and can be revoked', async () => {
  await openSettings();
  await expect(page.getByTestId('secret-list')).toContainText('anthropic');
  await page.getByRole('button', { name: 'Revoke anthropic' }).click();
  await expect(page.getByText('Revoked "anthropic"')).toBeVisible();
  await expect(page.getByText('No secrets saved yet')).toBeVisible();
});
