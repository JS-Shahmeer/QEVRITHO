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
 * Work package 7 acceptance: every Milestone 1 route renders through its real data hooks, with no
 * console errors, and unbuilt features say so instead of showing fake data.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

const ROUTES = [
  { link: 'Dashboard', heading: 'Dashboard' },
  { link: 'Projects', heading: 'Projects' },
  { link: 'AI Agent', heading: 'AI Agent' },
  { link: 'Test Runs', heading: 'Test Runs' },
  { link: 'Findings', heading: 'Findings' },
  { link: 'Reports', heading: 'Reports' },
  { link: 'AI Models', heading: 'AI Models' },
  { link: 'Settings', heading: 'Settings' },
  { link: 'Diagnostics', heading: 'Diagnostics' },
] as const;

let app: ElectronApplication;
let page: Page;
const consoleProblems: string[] = [];

test.beforeAll(async () => {
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: {
      ...process.env,
      QEV_LOG_LEVEL: 'warn',
      QEV_USER_DATA_DIR: mkdtempSync(join(tmpdir(), 'qev-e2e-nav-')),
    },
  });
  page = await app.firstWindow();
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') {
      consoleProblems.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    consoleProblems.push(`pageerror: ${error.message}`);
  });
  await page.waitForLoadState('domcontentloaded');
});

test.afterAll(async () => {
  await app.close();
});

test('every Milestone 1 screen opens from the sidebar', async () => {
  const nav = page.getByRole('navigation');
  for (const { link, heading } of ROUTES) {
    await nav.getByRole('link', { name: link, exact: true }).click();
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await expect(nav.getByRole('link', { name: link, exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByTestId('route-error')).toHaveCount(0);
  }
});

test('unbuilt features say so and name the work package', async () => {
  const nav = page.getByRole('navigation');
  await nav.getByRole('link', { name: 'AI Models' }).click();
  await expect(page.locator('[data-state="not-implemented"]')).toContainText(
    'Not implemented yet (planned in work package 9)',
  );

  // Screens that need a project say so while there are none.
  await nav.getByRole('link', { name: 'Findings' }).click();
  await expect(page.locator('[data-state="empty"]')).toContainText('Create a project first');
});

test('Ctrl+K opens the command palette and navigates', async () => {
  await page.getByRole('navigation').getByRole('link', { name: 'Dashboard' }).click();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Search commands' });
  await expect(search).toBeFocused();
  await search.fill('diag');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Diagnostics', level: 1 })).toBeVisible();
  await expect(search).toHaveCount(0);
});

test('the sidebar collapses to icons and expands again', async () => {
  const sidebar = page.getByRole('complementary', { name: 'Main navigation' });
  await page.getByRole('button', { name: 'Collapse sidebar' }).click();
  await expect(sidebar).toHaveAttribute('data-collapsed', 'true');
  // Labels stay available to assistive tech while collapsed.
  await expect(sidebar.getByRole('link', { name: 'Findings' })).toBeVisible();
  await page.getByRole('button', { name: 'Expand sidebar' }).click();
  await expect(sidebar).toHaveAttribute('data-collapsed', 'false');
});

test('the development UI gallery is not part of production builds', async () => {
  await page.evaluate(() => {
    (globalThis as unknown as { location: { hash: string } }).location.hash = '#/dev/ui';
  });
  await expect(page.getByRole('heading', { name: 'Not found', level: 1 })).toBeVisible();
});

test('no console errors or warnings on any screen', () => {
  expect(consoleProblems).toEqual([]);
});
