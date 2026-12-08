import {
  ProjectCreateInput,
  type Finding,
  type LLMEvent,
  type LLMProvider,
  type LLMRequest,
  type TestRun,
} from '@qevritho/contracts';
import { AgentRepository, FindingsRepository, RunsRepository } from '@qevritho/database';
import { createLogger, createRpcClient, type MessageEndpoint } from '@qevritho/shared';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startCore, type CoreService } from './core.js';
import type { RunEngineFactory } from './run-manager.js';
import { workerEngineFactory } from './run-manager.js';

/**
 * Work package 13 end to end in the core: a real browser (engine worker process) against a local
 * shop with seeded bugs, the agent, the database and the evidence store.
 */

const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});

const page = (title: string, body: string, script = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}${script}</body></html>`;

let shop: Server;
let shopUrl = '';
let otherHits = 0;
let other: Server;
let otherUrl = '';

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

beforeAll(async () => {
  other = createServer((_req, res) => {
    otherHits += 1;
    res.end('other');
  });
  otherUrl = await listen(other);
  shop = createServer((req, res) => {
    const html = (status: number, body: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
      res.end(body);
    };
    switch (req.url) {
      case '/':
        html(
          200,
          page(
            'Fixture Shop',
            `<nav><a href="/products">Products</a> <a href="/about">About</a> <a href="/admin">Admin</a> <a href="${otherUrl}/">Partner</a> <a href="/missing">Old offers</a></nav>
             <main><h1>Fixture Shop</h1><p>Welcome.</p></main>`,
          ),
        );
        return;
      case '/products':
        // Seeded bug: a script error on the product list.
        html(
          200,
          page(
            'Products',
            '<main><h1>Products</h1><a href="/">Home</a></main>',
            '<script>window.price.total()</script>',
          ),
        );
        return;
      case '/about':
        html(200, page('About us', '<main><h1>About us</h1><a href="/">Home</a></main>'));
        return;
      case '/admin':
        html(200, page('Admin', '<h1>Admin</h1>'));
        return;
      default:
        // Seeded bug: a broken link.
        html(404, page('Not found', '<h1>Not found</h1>'));
    }
  });
  shopUrl = await listen(shop);
});

afterAll(async () => {
  await new Promise((r) => shop.close(r));
  await new Promise((r) => other.close(r));
});

const ports: MessagePort[] = [];
const cores: CoreService[] = [];
const dirs: string[] = [];

afterEach(async () => {
  for (const core of cores.splice(0)) await core.shutdown();
  for (const p of ports.splice(0)) p.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function endpoint(port: MessagePort): MessageEndpoint {
  ports.push(port);
  return {
    postMessage: (m) => {
      port.postMessage(m);
    },
    onMessage: (l) => {
      port.on('message', l);
      return () => port.off('message', l);
    },
  };
}

const engine: RunEngineFactory = workerEngineFactory({
  logger,
  toolsDir: tmpdir(),
  entry: join(import.meta.dirname, '../../engine-browser/dist/worker.js'),
});

/** A fake Claude: describes pages, and plans one passing and one failing scenario. */
function fakeProvider(calls: LLMRequest[]): LLMProvider {
  const answer = (request: LLMRequest): unknown => {
    const step = (s: Record<string, unknown>) => ({
      op: 'navigate',
      url: '',
      role: '',
      name: '',
      text: '',
      value: '',
      key: '',
      assert: '',
      checked: false,
      ...s,
    });
    switch (request.role) {
      case 'explorer':
        return { summary: 'A page', pageKind: 'other', features: [], follow: [], forms: [] };
      case 'planner':
        return {
          summary: 'Check the about page',
          scenarios: [
            {
              title: 'About page opens from the home page',
              category: 'navigation.links',
              priority: 'high',
              steps: [
                step({ op: 'navigate', url: '/' }),
                step({ op: 'click', role: 'link', name: 'About' }),
                step({ op: 'expect', assert: 'title.contains', value: 'About' }),
              ],
            },
          ],
        };
      default:
        throw new Error('unexpected role');
    }
  };
  return {
    kind: 'anthropic',
    listModels: () => Promise.resolve([]),
    test: () => Promise.resolve({ ok: true, latencyMs: 1, models: [] }),
    // eslint-disable-next-line @typescript-eslint/require-await
    generate: async function* (request): AsyncIterable<LLMEvent> {
      calls.push(request);
      yield {
        type: 'done',
        stopReason: 'end',
        usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0 },
        structured: answer(request),
      };
    },
  };
}

function setup(options: { dataDir?: string } = {}) {
  const dataDir = options.dataDir ?? mkdtempSync(join(tmpdir(), 'qev-runs-'));
  if (options.dataDir === undefined) dirs.push(dataDir);
  const calls: LLMRequest[] = [];
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
    dataDir,
    runEngine: engine,
    createProvider: () => fakeProvider(calls),
    agentLimits: { explorePages: 6, reruns: 1 },
  });
  cores.push(core);
  const events: [string, unknown][] = [];
  const client = createRpcClient(endpoint(port1), {
    onEvent: (topic, payload) => events.push([topic, payload]),
  });
  const request = <T>(channel: string, payload: unknown) =>
    client.request(channel, payload, { timeoutMs: 60_000 }) as Promise<T>;
  return { core, request, events, calls, dataDir };
}

async function project(
  request: <T>(c: string, p: unknown) => Promise<T>,
  withAi: boolean,
): Promise<{ projectId: string; environmentId: string }> {
  const created = await request<{ project: { id: string }; environment: { id: string } }>(
    'projects.create',
    ProjectCreateInput.parse({
      name: 'Fixture shop',
      environment: { name: 'Local', kind: 'staging', baseUrl: `${shopUrl}/` },
    }),
  );
  await request('scope.attest', {
    environmentId: created.environment.id,
    allowedOrigins: [shopUrl],
    excludedPaths: ['/admin'],
    confirmAuthorized: true,
  });
  if (withAi) {
    const key = await request<{ id: string }>('vault.store', {
      name: 'anthropic.key',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext: Buffer.from('not really encrypted').toString('base64'),
      hint: '…7890',
    });
    const provider = await request<{ id: string }>('providers.configure', {
      kind: 'anthropic',
      displayName: 'Claude',
      secretId: key.id,
    });
    await request('providers.assignModel', {
      providerId: provider.id,
      role: 'default',
      modelId: 'claude-opus-5-5',
    });
  }
  return { projectId: created.project.id, environmentId: created.environment.id };
}

async function waitFor(check: () => boolean, timeoutMs = 90_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const RUN_TIMEOUT = 180_000;

describe('agent runs in the core (real browser)', () => {
  it(
    'explores, plans, runs, and reports the seeded bugs with evidence from the run',
    async () => {
      const { core, request, events, calls } = setup();
      const ids = await project(request, true);
      const secrets = await request<{ provider: { secretId: string } | null }>('runs.secretsFor', {
        environmentId: ids.environmentId,
      });
      expect(secrets.provider).not.toBeNull();
      const run = core.runs.begin(
        { ...ids, mode: 'autonomous' },
        { apiKey: 'sk-ant-test-key-1234567890' },
      );
      await core.runs.settled(run.id);

      const done = await request<TestRun>('runs.get', { runId: run.id });
      expect(done.state).toBe('completed');
      expect(done.outcome).toBe('issues_found');
      expect(done.usage.llmCalls).toBeGreaterThan(0);
      expect(calls.some((c) => c.role === 'planner')).toBe(true);

      const findings = await request<Finding[]>('findings.list', {
        projectId: ids.projectId,
        runId: run.id,
      });
      const titles = findings.map((f) => f.title).join('\n');
      expect(titles).toMatch(/Script error on \/products/);
      expect(titles).toMatch(/Page not available \(404\)/);
      // Every finding cites evidence that this run stored.
      const evidence = new Set(
        (await request<{ id: string }[]>('evidence.list', { runId: run.id })).map((e) => e.id),
      );
      for (const f of findings) {
        expect(f.evidenceIds.length).toBeGreaterThan(0);
        expect(f.evidenceIds.every((id) => evidence.has(id))).toBe(true);
      }
      // Never out of scope, never the excluded path.
      expect(otherHits).toBe(0);
      const agent = new AgentRepository(core.database.db);
      const visited = agent.pagesOfRun(run.id).map((p) => p.routePattern);
      expect(visited).not.toContain('/admin');
      expect(agent.listResults(run.id).some((r) => r.status === 'passed')).toBe(true);
      // The UI heard about it.
      expect(events.some(([t]) => t === 'run.state')).toBe(true);
      expect(events.some(([t]) => t === 'run.action')).toBe(true);
      expect(events.some(([t]) => t === 'run.finding')).toBe(true);
      expect(events.some(([t]) => t === 'run.screencast')).toBe(true);

      // Reopening the finished run reads the same data the live screen showed.
      const recent = await request<{ id: string; findingCount: number; projectName: string }[]>(
        'runs.recent',
        { limit: 10 },
      );
      expect(recent.find((r) => r.id === run.id)).toMatchObject({
        findingCount: findings.length,
      });
      const timeline = await request<{ seq: number }[]>('runs.timeline', { runId: run.id });
      expect(timeline.length).toBeGreaterThan(0);
      expect(timeline.map((a) => a.seq)).toEqual(
        [...timeline.map((a) => a.seq)].sort((a, b) => a - b),
      );
      const later = await request<unknown[]>('runs.timeline', {
        runId: run.id,
        afterSeq: timeline.at(-1)?.seq ?? 0,
      });
      expect(later).toEqual([]);
      const plan = await request<{ scenarios: unknown[] } | null>('runs.plan', { runId: run.id });
      expect(plan?.scenarios.length).toBeGreaterThan(0);
      const results = await request<unknown[]>('runs.results', { runId: run.id });
      expect(results.length).toBe(agent.listResults(run.id).length);
      const first = findings[0];
      if (first !== undefined) {
        const one = await request<Finding>('findings.get', { findingId: first.id });
        expect(one.id).toBe(first.id);
      }

      // Reports (work package 15): built from the database, written to the project folder, and
      // free of the secrets main passes for redaction.
      const apiKey = 'sk-ant-test-key-1234567890';
      const html = await request<{ id: string; format: string; fileName: string }>(
        'reports.create',
        { runId: run.id, format: 'html', appVersion: 't', knownSecrets: [apiKey] },
      );
      expect(html.format).toBe('html');
      const located = await request<{ path: string }>('reports.locate', { reportId: html.id });
      const page = readFileSync(located.path, 'utf8');
      expect(page).toContain('Script error on /products');
      expect(page).toContain('data:image/png;base64,');
      expect(page).not.toContain(apiKey);
      expect(page).not.toMatch(/<script/i);
      const json = await request<{ id: string }>('reports.create', {
        runId: run.id,
        format: 'json',
        appVersion: 't',
        knownSecrets: [apiKey],
      });
      const exported = JSON.parse(
        readFileSync(
          (await request<{ path: string }>('reports.locate', { reportId: json.id })).path,
          'utf8',
        ),
      ) as { findings: unknown[]; run: { id: string } };
      expect(exported.run.id).toBe(run.id);
      expect(exported.findings).toHaveLength(findings.length);
      await expect(
        request('reports.savePdf', {
          runId: run.id,
          base64: Buffer.from('nope').toString('base64'),
        }),
      ).rejects.toThrow(/not a PDF/);
      expect(await request<unknown[]>('reports.list', { projectId: ids.projectId })).toHaveLength(
        2,
      );
    },
    RUN_TIMEOUT,
  );

  it(
    'ends incomplete when the budget runs out',
    async () => {
      const { core, request } = setup();
      const ids = await project(request, false);
      const run = core.runs.begin({ ...ids, mode: 'autonomous', budget: { maxActions: 5 } }, {});
      await core.runs.settled(run.id);
      const done = await request<TestRun>('runs.get', { runId: run.id });
      expect(done.state).toBe('completed');
      expect(done.outcome).toBe('incomplete');
      expect(done.error).toMatch(/limit of 5 actions/);
      expect(done.usage.actions).toBeLessThanOrEqual(5);
    },
    RUN_TIMEOUT,
  );

  it(
    'stops on request with nothing left running',
    async () => {
      const { core, request, events } = setup();
      const ids = await project(request, false);
      const run = core.runs.begin({ ...ids, mode: 'autonomous' }, {});
      await waitFor(() =>
        events.some(
          ([t, p]) => t === 'run.state' && (p as { state: string }).state === 'exploring',
        ),
      );
      const stopped = await request<TestRun>('runs.control', { runId: run.id, action: 'stop' });
      expect(stopped.state).toBe('cancelled');
      expect(stopped.outcome).toBe('incomplete');
      expect(core.runs.isLive(run.id)).toBe(false);
    },
    RUN_TIMEOUT,
  );

  it(
    'survives the app closing mid-run: paused on restart, then resumed to the end',
    async () => {
      const first = setup();
      const ids = await project(first.request, false);
      const run = first.core.runs.begin({ ...ids, mode: 'autonomous' }, {});
      await waitFor(() =>
        first.events.some(([t, p]) => t === 'run.action' && (p as { seq: number }).seq >= 6),
      );
      await first.core.shutdown();
      cores.splice(cores.indexOf(first.core), 1);

      const second = setup({ dataDir: first.dataDir });
      dirs.push(first.dataDir);
      const runs = new RunsRepository(second.core.database.db);
      expect(runs.get(run.id).state).toBe('paused');
      second.core.runs.resume(run.id, {});
      await second.core.runs.settled(run.id);
      const done = runs.get(run.id);
      expect(done.state).toBe('completed');
      expect(['issues_found', 'passed']).toContain(done.outcome);
      expect(
        new FindingsRepository(second.core.database.db).list(ids.projectId, run.id).length,
      ).toBeGreaterThan(0);
    },
    RUN_TIMEOUT,
  );
});
