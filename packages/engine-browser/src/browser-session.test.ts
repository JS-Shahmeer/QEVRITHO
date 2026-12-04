import type { EngineResult } from '@qevritho/contracts';
import { localHost, type EngineEvent, type EngineSession } from '@qevritho/engine-sdk';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  describeAction,
  elementsFromSnapshot,
  SafetyGate,
  STRICT_PERMISSIONS,
} from '@qevritho/safety';
import { browserEngine } from './engine.js';
import { startFixtureSites, type FixtureSites } from './test-support/fixture-site.js';

/**
 * Integration tests against a local fixture site with a real browser (Edge or Chrome on CI;
 * `QEV_BROWSER_EXECUTABLE` locally).
 */
const LOGIN = 'qa-user@example.com';
let sites: FixtureSites;
let artifactsDir: string;
let session: EngineSession;
const events: EngineEvent[] = [];
const never = new AbortController().signal;

const act = (capability: string, input: unknown = {}): Promise<EngineResult> =>
  session.execute({ capability, input }, never);

interface PageModel {
  url: string;
  title: string;
  status: number | null;
  snapshot: string;
  outline: { level: number; text: string }[];
  issues: { type: string; message: string; url?: string; status?: number }[];
}
const model = async () =>
  ((await act('browser.pageModel', { maxChars: 40_000 })) as { data: PageModel }).data;

function refOf(snapshot: string, role: string, name: string): string {
  const match = new RegExp(`${role} "${name}"[^\\n]*\\[ref=((?:f\\d+)?e\\d+)\\]`).exec(snapshot);
  if (match?.[1] === undefined) throw new Error(`no ${role} "${name}" in snapshot:\n${snapshot}`);
  return match[1];
}

beforeAll(async () => {
  sites = await startFixtureSites();
  artifactsDir = mkdtempSync(join(tmpdir(), 'qev-browser-'));
  session = await browserEngine.openSession(
    {
      runId: 'run-test',
      artifactsDir,
      scope: { allowedOrigins: [sites.shop], excludedPaths: ['/admin'] },
    },
    {
      runId: 'run-test',
      artifactsDir,
      scope: { allowedOrigins: [sites.shop], excludedPaths: ['/admin'] },
      resolveSecret: (ref) =>
        ref === 'secret:login.user'
          ? Promise.resolve(LOGIN)
          : Promise.reject(new Error('unknown secret')),
      emit: (event) => events.push(event),
    },
  );
}, 90_000);

afterAll(async () => {
  await session.close();
  await sites.close();
  rmSync(artifactsDir, { recursive: true, force: true });
});

describe('browser engine', { timeout: 60_000 }, () => {
  it('detects a working browser and reports its version', async () => {
    const report = await browserEngine.detect(localHost(join(tmpdir(), 'qev-no-tools')));
    expect(report).toMatchObject({ engineId: 'browser', status: 'ok' });
    expect(report.version).toMatch(/\d+\./);
  });

  it('opens a page and describes it with element refs and collected errors', async () => {
    const nav = await act('browser.navigate', { url: `${sites.shop}/` });
    expect(nav).toMatchObject({ status: 'ok', data: { status: 200, title: 'Fixture Shop' } });

    const page = await model();
    expect(page.title).toBe('Fixture Shop');
    expect(page.outline).toContainEqual({ level: 1, text: 'Fixture Shop' });
    expect(page.snapshot).toMatch(/heading "Fixture Shop" \[level=1\] \[ref=e\d+\]/);
    expect(page.snapshot).toMatch(/link "About" \[ref=e\d+\]/);

    const types = page.issues.map((i) => i.type);
    expect(page.issues).toContainEqual(
      expect.objectContaining({ type: 'console', message: 'fixture console error' }),
    );
    expect(page.issues).toContainEqual(
      expect.objectContaining({ type: 'http_error', status: 404 }),
    );
    expect(types).toContain('request_failed');
    // Drained: the next model only has what happened since.
    expect((await model()).issues).toEqual([]);
    expect(events.some((e) => e.type === 'console')).toBe(true);
  });

  it('clicks by element ref and by role', async () => {
    const page = await model();
    const about = refOf(page.snapshot, 'link', 'About');
    const click = await act('browser.click', { target: { ref: about } });
    expect(click).toMatchObject({ status: 'ok', data: { url: `${sites.shop}/about` } });
    await act('browser.click', { target: { role: 'link', name: 'Home' } });
    await expect(
      act('browser.expect', { kind: 'titleContains', value: 'Fixture' }),
    ).resolves.toMatchObject({
      status: 'ok',
    });
  });

  it('fills a secret reference without exposing the value', async () => {
    const filled = await act('browser.fill', {
      target: { label: 'Email' },
      value: '{{secret:login.user}}',
    });
    expect(filled).toMatchObject({ status: 'ok', data: { filled: true, secret: true } });
    expect(JSON.stringify(filled)).not.toContain(LOGIN);

    await act('browser.select', { target: { label: 'Size' }, values: ['m'] });
    await act('browser.check', { target: { label: 'Remember me' }, checked: true });
    await act('browser.click', { target: { role: 'button', name: 'Sign in' } });
    await expect(
      act('browser.expect', { kind: 'textVisible', value: 'Signed in as' }),
    ).resolves.toMatchObject({ status: 'ok' });

    const page = await model();
    expect(page.snapshot).toContain('[secret]');
    expect(JSON.stringify(page)).not.toContain(LOGIN);
  });

  it('reports a failed expectation as an application failure', async () => {
    const result = await act('browser.expect', { kind: 'textVisible', value: 'Order confirmed' });
    expect(result).toMatchObject({ status: 'assertion_failed' });
  });

  it('collects page errors, dismisses dialogs and closes popups', async () => {
    await act('browser.click', { target: { role: 'button', name: 'Break' } });
    await act('browser.click', { target: { role: 'button', name: 'Alert' } });
    await act('browser.click', { target: { role: 'link', name: 'New window' } });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const types = (await model()).issues.map((i) => i.type);
    expect(types).toEqual(expect.arrayContaining(['page_error', 'dialog', 'popup']));
  });

  it('never visits out-of-scope URLs: direct, excluded, by link or by redirect', async () => {
    await expect(act('browser.navigate', { url: `${sites.other}/` })).resolves.toMatchObject({
      status: 'error',
      kind: 'out_of_scope',
    });
    await expect(act('browser.navigate', { url: `${sites.shop}/admin` })).resolves.toMatchObject({
      status: 'error',
      kind: 'out_of_scope',
    });
    await expect(act('browser.navigate', { url: 'file:///etc/passwd' })).resolves.toMatchObject({
      status: 'error',
      kind: 'out_of_scope',
    });

    await act('browser.navigate', { url: `${sites.shop}/` });
    await model();
    const partner = await act('browser.click', { target: { role: 'link', name: 'Partner' } });
    expect(partner).toMatchObject({ status: 'ok', data: { url: `${sites.shop}/`, blocked: true } });
    await act('browser.click', { target: { role: 'link', name: 'Admin' } });
    const leave = await act('browser.navigate', { url: `${sites.shop}/go-away` });
    expect(leave).toMatchObject({ status: 'error', kind: 'out_of_scope' });
    await expect(
      act('browser.navigate', { url: `${sites.shop}/two-step-away` }),
    ).resolves.toMatchObject({ status: 'error', kind: 'out_of_scope' });

    const page = await model();
    expect(page.url.startsWith(sites.shop)).toBe(true);
    expect(page.issues.filter((i) => i.type === 'blocked').length).toBeGreaterThanOrEqual(3);
    expect(sites.otherHits()).toBe(0);

    // A redirect that stays in scope is followed.
    await expect(act('browser.navigate', { url: `${sites.shop}/hop` })).resolves.toMatchObject({
      status: 'ok',
      data: { url: `${sites.shop}/about`, redirected: true },
    });
  });

  it('saves screenshots and traces inside the run folder', async () => {
    const shot = await act('browser.screenshot', { fullPage: true, label: 'home' });
    expect(shot).toMatchObject({
      status: 'ok',
      evidence: [{ kind: 'screenshot', mime: 'image/png', label: 'home' }],
    });
    const shotPath = join(
      artifactsDir,
      (shot as { evidence: { localPath: string }[] }).evidence[0]?.localPath ?? '',
    );
    expect(statSync(shotPath).size).toBeGreaterThan(1_000);

    await act('browser.trace', { action: 'start' });
    await act('browser.navigate', { url: `${sites.shop}/about` });
    const trace = await act('browser.trace', { action: 'stop', label: 'about' });
    const tracePath = (trace as { evidence: { localPath: string }[] }).evidence[0]?.localPath ?? '';
    expect(tracePath).toMatch(/^traces\/.+\.zip$/);
    expect(existsSync(join(artifactsDir, tracePath))).toBe(true);
  });

  it('streams screencast frames while asked to', async () => {
    const before = events.filter((e) => e.type === 'screencast').length;
    await act('browser.screencast', { action: 'start', fps: 5 });
    await act('browser.navigate', { url: `${sites.shop}/` });
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    await act('browser.screencast', { action: 'stop' });
    const frames = events.filter((e) => e.type === 'screencast');
    expect(frames.length).toBeGreaterThan(before);
    expect(frames.at(-1)?.data).toMatchObject({ mime: 'image/jpeg' });
  });

  it('production policy blocks placing the order and deleting the account on the fixture shop', async () => {
    const gate = new SafetyGate({
      scope: { allowedOrigins: [sites.shop], excludedPaths: ['/admin'] },
      isProduction: true,
      permissions: STRICT_PERMISSIONS,
    });
    await act('browser.navigate', { url: `${sites.shop}/checkout` });
    const page = await model();
    const elements = elementsFromSnapshot(page.snapshot);
    const proposals = [
      { target: { ref: refOf(page.snapshot, 'button', 'Place order') } },
      { target: { ref: refOf(page.snapshot, 'button', 'Delete account') } },
      { target: { ref: refOf(page.snapshot, 'button', 'Add to cart') } },
      { target: { ref: refOf(page.snapshot, 'link', 'About') } },
    ];
    const verdicts: string[] = [];
    for (const input of proposals) {
      const decision = gate.check(
        describeAction('browser.click', input, { url: page.url, elements }),
      );
      verdicts.push(decision.verdict);
      // Only what the gate allows reaches the engine, as the orchestrator will do it.
      if (decision.verdict === 'allow') {
        expect(await act('browser.click', input)).toMatchObject({ status: 'ok' });
      }
    }
    expect(verdicts).toEqual(['block', 'block', 'needs_approval', 'allow']);
    expect((await model()).title).toBe('About');
    const sent = sites.shopRequests().filter((r) => r.startsWith('POST'));
    expect(sent).toEqual([]);
  });

  it('maps a missing element to target_not_found and honours cancel', async () => {
    const missing = await session.execute(
      { capability: 'browser.click', input: { target: { ref: 'e99999' } } },
      AbortSignal.timeout(40_000),
    );
    expect(missing).toMatchObject({ status: 'error', kind: 'target_not_found' });

    const controller = new AbortController();
    const pending = session.execute(
      { capability: 'browser.navigate', input: { url: `${sites.shop}/hang` } },
      controller.signal,
    );
    setTimeout(() => {
      controller.abort();
    }, 300);
    await expect(pending).resolves.toMatchObject({ status: 'error', kind: 'cancelled' });
  });
});
