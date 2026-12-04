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
 * Work package 9 acceptance, against a local stand-in for the Claude API (no real key, no cost):
 * a valid key tests green, an invalid key gets a clear error, the test call is recorded with tokens
 * and cost, and the key never lands on disk.
 */
const mainEntry = join(import.meta.dirname, '..', 'out', 'main', 'index.js');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const GOOD_KEY = 'sk-ant-api03-E2E-GOOD-KEY-MUST-NOT-LEAK-7f3a';
const BAD_KEY = 'sk-ant-api03-E2E-REVOKED-KEY-0000';

let app: ElectronApplication;
let page: Page;
let userDataDir: string;
let server: Server;
const seenAuth: string[] = [];

function sse(events: Record<string, unknown>[]): string {
  return events.map((e) => `event: ${String(e['type'])}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

/** Just enough of the Messages and Models APIs for the connection test. */
function fakeClaudeApi(): Server {
  return createServer((req, res) => {
    seenAuth.push(req.headers.authorization ?? req.headers['x-api-key']?.toString() ?? '');
    const authorized = req.headers.authorization === `Bearer ${GOOD_KEY}`;
    req.resume();
    req.on('end', () => {
      if (!authorized) {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            type: 'error',
            error: { type: 'authentication_error', message: 'invalid x-api-key' },
          }),
        );
        return;
      }
      if (req.method === 'GET' && req.url?.startsWith('/v1/models') === true) {
        const model = (id: string, name: string) => ({
          type: 'model',
          id,
          display_name: name,
          created_at: '2026-10-01T00:00:00Z',
          max_input_tokens: 1_000_000,
          max_tokens: 128_000,
          capabilities: null,
        });
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            data: [
              model('claude-opus-5-5', 'Claude Opus 5.5'),
              model('claude-haiku-5-5', 'Claude Haiku 5.5'),
            ],
            has_more: false,
            first_id: 'claude-opus-5-5',
            last_id: 'claude-haiku-5-5',
          }),
        );
        return;
      }
      if (req.method === 'POST' && req.url?.startsWith('/v1/messages') === true) {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end(
          sse([
            {
              type: 'message_start',
              message: {
                id: 'msg_e2e',
                type: 'message',
                role: 'assistant',
                model: 'claude-opus-5-5',
                content: [],
                stop_reason: null,
                stop_sequence: null,
                usage: { input_tokens: 0, output_tokens: 0 },
              },
            },
            { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
            { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
            { type: 'content_block_stop', index: 0 },
            {
              type: 'message_delta',
              delta: { stop_reason: 'end_turn', stop_sequence: null },
              usage: { input_tokens: 250, output_tokens: 50 },
            },
            { type: 'message_stop' },
          ]),
        );
        return;
      }
      res.writeHead(404).end();
    });
  });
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
  server = fakeClaudeApi();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  userDataDir = mkdtempSync(join(tmpdir(), 'qev-e2e-models-'));
  app = await electron.launch({
    args: [...(isRoot ? ['--no-sandbox'] : []), mainEntry],
    env: {
      ...process.env,
      QEV_LOG_LEVEL: 'warn',
      QEV_USER_DATA_DIR: userDataDir,
      QEV_ANTHROPIC_BASE_URL: `http://127.0.0.1:${String(port)}`,
    },
  });
  page = await app.firstWindow();
  await page.getByRole('navigation').getByRole('link', { name: 'AI Models' }).click();
});

let closed = false;
test.afterAll(async () => {
  if (!closed) await app.close();
  await new Promise((resolve) => server.close(resolve));
});

async function saveKey(value: string) {
  await page.locator('input[name="anthropic-key"]').fill(value);
  await page.getByRole('button', { name: 'Save key' }).click();
  await expect(page.getByText('API key saved.')).toBeVisible();
}

test('starts with no key and no usage', async () => {
  await expect(page.getByTestId('connection-status')).toHaveText('No API key');
  await expect(page.getByRole('button', { name: 'Test connection' })).toBeDisabled();
  await expect(page.getByText('No AI calls yet')).toBeVisible();
});

test('an invalid key gets a clear error', async () => {
  await saveKey(BAD_KEY);
  await expect(page.getByTestId('connection-status')).toHaveText('Key saved, not tested');
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByTestId('connection-result')).toContainText('The API key was not accepted');
  await expect(page.getByTestId('connection-status')).toHaveText('Connection failed');
});

test('a valid key tests green and the test call is recorded with tokens and cost', async () => {
  await saveKey(GOOD_KEY);
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByTestId('connection-result')).toContainText('can use 2 models');
  await expect(page.getByTestId('connection-status')).toHaveText('Connected');

  const recent = page.getByTestId('usage-recent');
  await expect(recent).toContainText('connection test');
  await expect(recent).toContainText('claude-opus-5-5');
  await expect(recent).toContainText('250 / 50');
  // 250 input tokens at $4/MTok + 50 output tokens at $20/MTok = $0.002.
  await expect(recent).toContainText('$0.0020');
  await expect(page.getByTestId('usage-all')).toContainText('1 calls');

  // The key went to the API as a bearer token and nowhere else.
  expect(seenAuth).toContain(`Bearer ${GOOD_KEY}`);
});

test('a model can be chosen per role', async () => {
  const reporter = page.getByLabel('Model for Reporter');
  await expect(page.getByLabel('Model for Default')).toHaveValue('claude-opus-5-5');
  await reporter.selectOption('claude-haiku-5-5');
  await expect(reporter).toHaveValue('claude-haiku-5-5');
  await page.getByLabel('Effort for Reporter').selectOption('low');
  await page.reload();
  await page.getByRole('navigation').getByRole('link', { name: 'AI Models' }).click();
  await expect(page.getByLabel('Model for Reporter')).toHaveValue('claude-haiku-5-5');
  await expect(page.getByLabel('Effort for Reporter')).toHaveValue('low');
});

test('the API key is never written to disk in plain text', async () => {
  // Closed first: Windows locks the database files while the app runs.
  await app.close();
  closed = true;
  expect(filesContaining(userDataDir, GOOD_KEY)).toEqual([]);
  expect(filesContaining(userDataDir, BAD_KEY)).toEqual([]);
});
