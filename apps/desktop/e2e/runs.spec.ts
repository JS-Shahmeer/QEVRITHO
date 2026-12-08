import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Work packages 13 to 15 acceptance in the app: a run started from the project page explores a
 * local shop with seeded bugs in a real browser, reports them, keeps the test login out of every
 * file, can be reopened from the run history with its findings and evidence, and exports HTML,
 * PDF and JSON reports.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const PASSWORD = 'E2E-RUN-PASSWORD-MUST-NOT-LEAK-73';

let app: ElectronApplication;
let page: Page;
let userDataDir: string;
let shop: Server;
let shopUrl = '';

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

const html = (title: string, body: string) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`;

test.beforeAll(async () => {
  shop = createServer((req, res) => {
    const send = (status: number, body: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    if (req.url === '/') {
      send(
        200,
        html(
          'Run Shop',
          '<nav><a href="/products">Products</a> <a href="/old">Old offers</a></nav><h1>Run Shop</h1>',
        ),
      );
    } else if (req.url === '/products') {
      send(200, html('Products', '<h1>Products</h1><script>window.cart.total()</script>'));
    } else {
      send(404, html('Not found', '<h1>Not found</h1>'));
    }
  });
  await new Promise<void>((resolve) => shop.listen(0, '127.0.0.1', resolve));
  shopUrl = `http://127.0.0.1:${String((shop.address() as AddressInfo).port)}`;

  userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-runs-'));
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: { ...process.env, QEV_LOG_LEVEL: 'warn', QEV_USER_DATA_DIR: userDataDir },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app.close().catch(() => undefined);
  await new Promise((resolve) => shop.close(resolve));
});

test('starts a run from the project page and reports the seeded bugs', async () => {
  test.setTimeout(240_000);
  const created = await rawInvoke('projects.create', {
    name: 'Run shop',
    environment: { name: 'Local', kind: 'staging', baseUrl: `${shopUrl}/` },
  });
  expect(created.ok).toBe(true);
  const { project, environment } = created.data as {
    project: { id: string };
    environment: { id: string };
  };
  await rawInvoke('scope.attest', {
    environmentId: environment.id,
    allowedOrigins: [shopUrl],
    confirmAuthorized: true,
  });
  const login = await rawInvoke('credentials.set', {
    environmentId: environment.id,
    label: 'Test user',
    username: 'qa@example.test',
    password: PASSWORD,
  });
  expect(login.ok).toBe(true);

  await page.evaluate((id) => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = `#/projects/${id}`;
  }, project.id);
  await expect(page.getByRole('heading', { name: 'Run shop', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Start run' }).click();
  const dialog = page.getByRole('dialog', { name: 'Start a test run' });
  await dialog.getByLabel('What to focus on (optional)').fill('The product list');
  await dialog.getByRole('button', { name: 'Start run' }).click();

  // The run page follows the run to its end.
  await expect(page.getByRole('heading', { name: 'The product list', level: 1 })).toBeVisible();
  await expect(page.getByText('Completed', { exact: true })).toBeVisible({ timeout: 200_000 });
  await expect(page.getByText('Issues found', { exact: true })).toBeVisible();

  const runId = /#\/projects\/\w+\/runs\/(\w+)/.exec(page.url())?.[1] ?? '';
  const findings = (await rawInvoke('findings.list', { projectId: project.id, runId })).data as {
    title: string;
    evidenceIds: string[];
  }[];
  const titles = findings.map((f) => f.title).join('\n');
  expect(titles).toMatch(/Script error on \/products/);
  expect(titles).toMatch(/Page not available \(404\)/);
  expect(findings.every((f) => f.evidenceIds.length > 0)).toBe(true);

  // Work package 14: the run page shows what the agent did and what it found.
  await expect(page.getByTestId('run-stepper')).toBeVisible();
  await expect(page.getByTestId('timeline').locator('li').first()).toBeVisible();
  await expect(page.getByTestId('plan-scenarios')).toBeVisible();
  await expect(page.getByTestId('finding-rows').getByRole('link')).toHaveCount(findings.length);

  // Reopening the finished run from the history shows the same data.
  const nav = page.getByRole('navigation');
  await nav.getByRole('link', { name: 'Test Runs', exact: true }).click();
  const table = page.getByTestId('run-table');
  await expect(table).toContainText('Run shop');
  await table.getByRole('link', { name: 'The product list' }).click();
  await expect(page.getByRole('heading', { name: 'The product list', level: 1 })).toBeVisible();
  await expect(page.getByTestId('finding-rows').getByRole('link')).toHaveCount(findings.length);

  // A finding opens with its evidence, and the user can triage it.
  await page.getByTestId('finding-rows').getByRole('link').first().click();
  await expect(page.getByRole('heading', { name: /^QEV-\d{4}: /, level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Steps to reproduce' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Evidence (latest run)' })).toBeVisible();
  const status = page.getByLabel('Status');
  await status.selectOption('triaged');
  await expect(status).toHaveValue('triaged');
  await expect(status).toBeEnabled();

  // The Findings screen lists the project's open findings; the agent screen offers a new run.
  await nav.getByRole('link', { name: 'Findings', exact: true }).click();
  await expect(page.getByTestId('finding-rows').getByRole('link')).toHaveCount(findings.length);
  await nav.getByRole('link', { name: 'AI Agent', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Start run' })).toBeEnabled();
  await expect(page.getByText('No run is active')).toBeVisible();

  // Work package 15: reports in all three formats, written to the project folder.
  await nav.getByRole('link', { name: 'Reports', exact: true }).click();
  const files = page.getByTestId('report-files').getByRole('listitem');
  await page.getByRole('button', { name: 'Export HTML' }).click();
  await expect(files).toHaveCount(1, { timeout: 30_000 });
  await page.getByRole('button', { name: 'Export JSON' }).click();
  await expect(files).toHaveCount(2, { timeout: 30_000 });
  // A PDF is printed from a fresh HTML report, which is kept too.
  await page.getByRole('button', { name: 'Export PDF' }).click();
  await expect(files).toHaveCount(4, { timeout: 60_000 });
  const reports = (await rawInvoke('reports.list', { projectId: project.id })).data as {
    format: string;
    fileName: string;
  }[];
  expect(reports.map((r) => r.format).sort()).toEqual(['html', 'html', 'json', 'pdf']);
  const onDisk = (name: string) => {
    const hits: string[] = [];
    const walk = (d: string) => {
      for (const entry of readdirSync(d, { withFileTypes: true })) {
        const full = join(d, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name === name) hits.push(full);
      }
    };
    walk(join(userDataDir, 'projects'));
    expect(hits).toHaveLength(1);
    return readFileSync(hits[0] ?? '');
  };
  for (const report of reports) {
    const content = onDisk(report.fileName);
    if (report.format === 'pdf') expect(content.subarray(0, 5).toString()).toBe('%PDF-');
    if (report.format === 'html') {
      const html = content.toString();
      expect(html).toContain('Script error on /products');
      expect(html).toContain("default-src 'none'");
      expect(html).not.toMatch(/<script/i);
    }
    if (report.format === 'json') {
      const json = JSON.parse(content.toString()) as { run: { id: string }; findings: unknown[] };
      expect(json.run.id).toBe(runId);
      expect(json.findings).toHaveLength(findings.length);
    }
  }

  // The saved password is nowhere on disk in plain text (reports included). Close the app first: Windows locks the
  // database file while it is open.
  await app.close();
  expect(filesContaining(userDataDir, PASSWORD)).toEqual([]);
});
