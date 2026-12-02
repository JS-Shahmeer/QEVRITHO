import { _electron as electron, expect, test } from '@playwright/test';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Work package 5 acceptance: a fresh database is created, and its data survives an app restart. */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

interface Health {
  ok: boolean;
  data?: { database: { schemaVersion: number; firstStartedAt: number } };
}

async function launchAndReadHealth(userDataDir: string): Promise<Health> {
  const app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: { ...process.env, QEV_LOG_LEVEL: 'warn', QEV_USER_DATA_DIR: userDataDir },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId('core-db')).toHaveText(/schema v\d+/);
    return await page.evaluate(async () => {
      const bridge = (
        globalThis as unknown as {
          qevritho: { invoke: (c: string, p: unknown) => Promise<unknown> };
        }
      ).qevritho;
      return (await bridge.invoke('core.health', {})) as Health;
    });
  } finally {
    await app.close();
  }
}

test('creates the database on first start and keeps its data after a restart', async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-db-'));

  const first = await launchAndReadHealth(userDataDir);
  expect(first.ok).toBe(true);
  expect(first.data?.database.schemaVersion).toBeGreaterThanOrEqual(1);
  expect(existsSync(join(userDataDir, 'qevritho.db'))).toBe(true);

  const second = await launchAndReadHealth(userDataDir);
  expect(second.ok).toBe(true);
  expect(second.data?.database.firstStartedAt).toBe(first.data?.database.firstStartedAt);
  expect(second.data?.database.schemaVersion).toBe(first.data?.database.schemaVersion);
});
