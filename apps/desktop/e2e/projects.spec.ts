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
 * Work package 8 acceptance: projects are created through the wizard with an authorization
 * attestation, two projects stay isolated, deletion needs the exact name and removes the data, and
 * a run can't start without attestation.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const PASSWORD = 'E2E-LOGIN-PASSWORD-MUST-NOT-LEAK-91';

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
  userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-projects-'));
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: { ...process.env, QEV_LOG_LEVEL: 'warn', QEV_USER_DATA_DIR: userDataDir },
  });
  page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app.close().catch(() => undefined);
});

let shopId = '';

test('creates a project through the wizard with scope, attestation and a test login', async () => {
  await page.getByRole('navigation').getByRole('link', { name: 'Projects' }).click();
  await page.getByRole('button', { name: 'New project' }).click();
  const dialog = page.getByRole('dialog', { name: 'New project' });

  await dialog.getByLabel('Project name').fill('Practice shop');
  await dialog.getByLabel('Website address').fill('https://shop.example.test/start');
  await dialog.getByRole('button', { name: 'Continue' }).click();

  // Scope step: prefilled with the site's origin; can't continue until authorization is confirmed.
  await expect(dialog.getByLabel('Allowed sites')).toHaveValue('https://shop.example.test');
  await dialog.getByLabel('Never visit these paths').fill('/admin');
  const confirm = dialog.getByRole('button', { name: 'Confirm and continue' });
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('checkbox').check();
  await confirm.click();

  await dialog.getByLabel('Username').fill('qa@example.test');
  await dialog.getByLabel('Password').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Save login' }).click();

  await expect(page.getByRole('heading', { name: 'Practice shop', level: 1 })).toBeVisible();
  shopId = /#\/projects\/(\w+)/.exec(page.url())?.[1] ?? '';
  expect(shopId).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  await expect(page.getByTestId('scope-status')).toContainText('Authorized');
  await expect(page.getByTestId('credential-list')).toContainText('Test user');

  const detail = await rawInvoke('projects.get', { projectId: shopId });
  expect(detail.ok).toBe(true);
  expect(JSON.stringify(detail)).not.toContain(PASSWORD);
});

test('a run cannot start until the environment is authorized', async () => {
  await page.getByRole('button', { name: 'Add environment' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add environment' });
  await dialog.getByLabel('Website address').fill('https://www.example.test');
  await dialog.getByRole('button', { name: 'Add environment' }).click();
  const prod = page.getByRole('region', { name: 'Environment Production' });
  await expect(prod.getByTestId('scope-status')).toContainText('Not authorized yet');

  const detail = (await rawInvoke('projects.get', { projectId: shopId })) as {
    data: { environments: { id: string; name: string }[] };
  };
  const envId = detail.data.environments.find((e) => e.name === 'Production')?.id;
  const start = { projectId: shopId, environmentId: envId, mode: 'autonomous' };
  const refused = await rawInvoke('runs.start', start);
  expect(refused.error?.kind).toBe('permission_denied');

  await prod.getByRole('button', { name: 'Authorize' }).click();
  const scopeDialog = page.getByRole('dialog', { name: 'Scope for Production' });
  await scopeDialog.getByRole('checkbox').check();
  await scopeDialog.getByRole('button', { name: 'Confirm scope' }).click();
  await expect(prod.getByTestId('scope-status')).toContainText('Authorized');

  // Production starts strict. The switches loosen it one step at a time; payments stay blocked.
  const safety = prod.getByRole('region', { name: 'Safety' });
  await expect(safety).toContainText(/Changing data[^\n]*\s*asks first/);
  await expect(safety).toContainText(/Deleting or cancelling\s*blocked/);
  await safety.getByRole('button', { name: 'Safety settings' }).click();
  const safetyDialog = page.getByRole('dialog', { name: 'Safety for Production' });
  await safetyDialog.getByLabel('Allow asking about deleting or cancelling').check();
  await safetyDialog.getByRole('button', { name: 'Save safety settings' }).click();
  await expect(safetyDialog).toBeHidden();
  await expect(safety).toContainText(/Deleting or cancelling\s*asks first/);
  await expect(safety).toContainText(/checking out\s*blocked/);

  // Past the gate the run starts; stop it straight away (the address is not a real site).
  const passed = (await rawInvoke('runs.start', start)) as {
    ok: boolean;
    data: { id: string; state: string };
  };
  expect(passed.ok).toBe(true);
  expect(passed.data.state).toBe('queued');
  const stopped = (await rawInvoke('runs.control', {
    runId: passed.data.id,
    action: 'stop',
  })) as { ok: boolean; data: { state: string } };
  expect(stopped.ok).toBe(true);
  expect(stopped.data.state).toBe('cancelled');
});

test('two projects stay isolated, and deleting one needs its exact name', async () => {
  const other = (await rawInvoke('projects.create', {
    name: 'Blog',
    environment: { name: 'Staging', kind: 'staging', baseUrl: 'https://blog.example.test' },
  })) as { ok: boolean; data: { project: { id: string } } };
  expect(other.ok).toBe(true);
  const shop = await rawInvoke('projects.get', { projectId: shopId });
  expect(JSON.stringify(shop)).not.toContain('blog.example.test');

  await page.getByRole('button', { name: 'Delete project' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Practice shop?' });
  const submit = dialog.getByRole('button', { name: 'Delete project' });
  await dialog.getByLabel(/Type "Practice shop"/).fill('practice shop');
  await expect(submit).toBeDisabled();
  await dialog.getByLabel(/Type "Practice shop"/).fill('Practice shop');
  await submit.click();

  await expect(page.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible();
  await expect(page.getByTestId('project-list')).toHaveText(/Blog/);
  await expect(page.getByTestId('project-list')).not.toContainText('Practice shop');
  expect((await rawInvoke('projects.get', { projectId: shopId })).error?.kind).toBe('not_found');
  expect((await rawInvoke('projects.get', { projectId: other.data.project.id })).ok).toBe(true);
});

test('the test-login password is nowhere on disk once the app has closed', async () => {
  await app.close();
  expect(filesContaining(userDataDir, PASSWORD)).toEqual([]);
});
