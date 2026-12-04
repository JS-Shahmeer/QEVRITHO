import { SAMPLE_SECRETS } from '@qevritho/core-service';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Work package 11 acceptance: evidence is viewable in the UI, path traversal through the evidence
 * protocol fails, and the stored HAR has no cookies or auth headers. A development-only switch
 * creates a sample run whose evidence went through the real ingest path.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let app: ElectronApplication;
let page: Page;
let userDataDir: string;
let closed = false;

test.beforeAll(async () => {
  userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-evidence-'));
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: {
      ...process.env,
      QEV_LOG_LEVEL: 'warn',
      QEV_USER_DATA_DIR: userDataDir,
      QEV_SAMPLE_EVIDENCE: '1',
    },
  });
  page = await app.firstWindow();
});

test.afterAll(async () => {
  if (!closed) await app.close();
});

/** The bit of the DOM image API these tests use (the e2e project has no DOM types). */
interface ImageLike {
  naturalWidth: number;
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
}

/** Loads an image in the renderer and reports its width, or -1 if it failed. */
function imageWidth(src: string): Promise<number> {
  return page.evaluate(
    (url) =>
      new Promise<number>((resolve) => {
        const ImageCtor = (globalThis as unknown as { Image: new () => ImageLike }).Image;
        const img = new ImageCtor();
        img.onload = () => {
          resolve(img.naturalWidth);
        };
        img.onerror = () => {
          resolve(-1);
        };
        img.src = url;
      }),
    src,
  );
}

test('shows the run and its screenshot', async () => {
  // The sample is created in the background right after start-up.
  await expect(async () => {
    await page.getByRole('navigation').getByRole('link', { name: 'Projects' }).click();
    await page.getByRole('link', { name: /Sample evidence/ }).click({ timeout: 1_000 });
    await page.getByRole('link', { name: /Add a T-shirt to the cart/ }).click({ timeout: 1_000 });
  }).toPass({ timeout: 20_000 });

  await expect(page.getByRole('heading', { name: 'Add a T-shirt to the cart' })).toBeVisible();
  await expect(page.getByText('Issues found')).toBeVisible();
  const screenshot = page.getByRole('img', { name: 'Cart after adding' });
  await expect(screenshot).toBeVisible();
  await expect
    .poll(() => screenshot.evaluate((img) => (img as unknown as ImageLike).naturalWidth))
    .toBe(480);
});

test('shows text evidence with secrets removed', async () => {
  const opened = async (label: string) => {
    const item = page.locator('details', { has: page.getByText(label, { exact: true }) });
    await item.getByText(label, { exact: true }).click();
    return item.getByTestId('evidence-text');
  };
  const har = await opened('Network');
  await expect(har).toContainText('cart service unavailable');
  await expect(har).toContainText('"cookies": []');
  await expect(har).not.toContainText(/"(Authorization|Cookie|Set-Cookie)"/);
  const consoleLog = await opened('Console');
  await expect(consoleLog).toContainText('500 (Internal Server Error)');
  await expect(consoleLog).toContainText('[REDACTED]');
  for (const secret of Object.values(SAMPLE_SECRETS)) {
    await expect(page.locator('main')).not.toContainText(secret);
  }
});

test('the evidence protocol refuses anything but a known evidence id', async () => {
  const src = await page.getByRole('img', { name: 'Cart after adding' }).getAttribute('src');
  expect(src).toMatch(/^qev-evidence:\/\/evidence\/[0-9A-Z]{26}$/);
  expect(await imageWidth(src ?? '')).toBe(480);
  for (const attempt of [
    'qev-evidence://evidence/../../qevritho.db',
    'qev-evidence://evidence/..%2F..%2Fqevritho.db',
    'qev-evidence://evidence/%2e%2e/%2e%2e/qevritho.db',
    `${src ?? ''}/../../qevritho.db`,
    `${src ?? ''}?path=../../qevritho.db`,
    'qev-evidence://evidence/01JDZQ4Y5N8V6W7X8Y9Z0A1B2C',
    'qev-evidence://evidence/C:/Windows/win.ini',
    'qev-evidence://other/qevritho.db',
  ]) {
    expect(await imageWidth(attempt), attempt).toBe(-1);
  }
  // The renderer cannot read evidence files directly (CSP and no fetch support).
  const fetched = await page.evaluate(async (url) => {
    try {
      const res = await fetch(url);
      return res.status;
    } catch {
      return 'blocked';
    }
  }, src ?? '');
  expect(fetched).toBe('blocked');
});

test('a run waiting on the safety rules can be approved or rejected once', async () => {
  await page.getByRole('link', { name: 'Back to the project' }).click();
  await page.getByRole('link', { name: /Remove the T-shirt from the cart/ }).click();
  const approvals = page.getByRole('region', { name: 'Approvals' });
  const item = approvals.getByRole('listitem', { name: /Remove from cart/ });
  await expect(item).toContainText('Destructive');
  await expect(item).toContainText('Waiting for you');
  await expect(item).toContainText('Needs your approval');
  await item.getByRole('button', { name: 'Reject' }).click();
  await expect(item).toContainText('Rejected');
  await expect(item.getByRole('button', { name: 'Approve' })).toHaveCount(0);
});

test('no planted secret is stored anywhere once the app has closed', async () => {
  await app.close();
  closed = true;
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const content = readFileSync(full);
        for (const secret of Object.values(SAMPLE_SECRETS)) {
          if (content.includes(secret)) hits.push(`${full}: ${secret}`);
        }
      }
    }
  };
  walk(userDataDir);
  expect(hits).toEqual([]);
  const evidenceFiles = readdirSync(join(userDataDir, 'projects'), { recursive: true }).map(String);
  expect(evidenceFiles.some((f) => f.endsWith('.har'))).toBe(true);
});
