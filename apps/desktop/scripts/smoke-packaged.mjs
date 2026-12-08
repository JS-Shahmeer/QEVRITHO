// Launches the packaged app (electron-builder output) and checks that it starts, its core service
// runs, and an engine worker can start a browser from inside the app archive. Playwright's Electron
// launcher can't drive it (the packaged app's fuses turn off Node's inspector), so this connects to
// the window over the Chromium DevTools protocol instead.
//
// Usage: node scripts/smoke-packaged.mjs <path to the packaged executable>
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const executable = process.argv[2];
if (executable === undefined) {
  console.error('Usage: node scripts/smoke-packaged.mjs <packaged executable>');
  process.exit(2);
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

const port = await freePort();
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
// A throwaway profile on Linux (Windows CI runners are throwaway machines already).
const home = mkdtempSync(join(tmpdir(), 'qev-smoke-'));
const child = spawn(
  executable,
  [`--remote-debugging-port=${String(port)}`, ...(isRoot ? ['--no-sandbox'] : [])],
  {
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, XDG_CONFIG_HOME: home, ELECTRON_ENABLE_LOGGING: '1' },
  },
);
const exited = new Promise((resolve) => child.once('exit', resolve));

const step = (text) => console.log(`smoke: ${text}`);
let failed = false;
let browser;
try {
  browser = await connect(port);
  const page = await findAppPage(browser);
  step(`window open at ${page.url()}`);
  await page.getByRole('heading', { name: 'Dashboard', level: 1 }).waitFor({ timeout: 30_000 });
  await page.getByTestId('core-status').getByText('Running').waitFor({ timeout: 30_000 });
  step('core service is running');

  await page.getByRole('navigation').getByRole('link', { name: 'Diagnostics' }).click();
  const checks = page.getByTestId('diag-checks');
  await checks.waitFor({ timeout: 90_000 });
  for (const id of ['browser', 'data_folder', 'disk_space', 'database']) {
    const row = checks.locator(`[data-check="${id}"]`);
    step(`${id}: ${(await row.innerText()).replace(/\s+/g, ' ')}`);
  }
  const browserRow = await checks.locator('[data-check="browser"]').innerText();
  if (!browserRow.includes('starts and is ready')) throw new Error('the browser check failed');
  const folderRow = await checks.locator('[data-check="data_folder"]').innerText();
  if (!folderRow.includes('can be saved')) throw new Error('the data folder check failed');
  step('passed');
} catch (error) {
  failed = true;
  console.error(`smoke: FAILED: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  await browser?.close().catch(() => undefined);
  child.kill();
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 10_000))]);
  rmSync(home, { recursive: true, force: true, maxRetries: 3 });
}
process.exit(failed ? 1 : 0);

async function connect(debugPort) {
  const deadline = Date.now() + 60_000;
  for (;;) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${String(debugPort)}`);
    } catch (error) {
      if (Date.now() > deadline || child.exitCode !== null) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

async function findAppPage(connected) {
  const deadline = Date.now() + 30_000;
  for (;;) {
    for (const context of connected.contexts()) {
      for (const candidate of context.pages()) {
        if (candidate.url().startsWith('app://')) return candidate;
      }
    }
    if (Date.now() > deadline) throw new Error('the app window did not open');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}
