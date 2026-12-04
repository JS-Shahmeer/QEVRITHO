import type { Approval, Evidence, ProjectSummary, TestRun } from '@qevritho/contracts';
import { createLogger, createRpcClient, type MessageEndpoint } from '@qevritho/shared';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { startCore, type CoreService } from './core.js';
import { SAMPLE_PROJECT_NAME, SAMPLE_SECRETS } from './sample-evidence.js';

const ports: MessagePort[] = [];
const cores: CoreService[] = [];
const dirs: string[] = [];
const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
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

afterEach(async () => {
  for (const core of cores.splice(0)) await core.shutdown();
  for (const p of ports.splice(0)) p.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());
}

async function sampleCore() {
  const dataDir = mkdtempSync(join(tmpdir(), 'qev-core-evidence-'));
  dirs.push(dataDir);
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
    dataDir,
    seedSampleEvidence: true,
  });
  cores.push(core);
  const client = createRpcClient(endpoint(port1));
  const request = <T>(channel: string, payload: unknown) =>
    client.request(channel, payload) as Promise<T>;

  let project: ProjectSummary | undefined;
  for (let i = 0; i < 100 && project === undefined; i += 1) {
    const list = await request<ProjectSummary[]>('projects.list', {});
    project = list.find((p) => p.name === SAMPLE_PROJECT_NAME);
    const runs =
      project === undefined ? [] : await request<TestRun[]>('runs.list', { projectId: project.id });
    // The sample is complete once the second run (waiting for an approval) exists.
    if (runs.length < 2) project = undefined;
    if (project === undefined) await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (project === undefined) throw new Error('sample evidence was not created');
  const runs = await request<TestRun[]>('runs.list', { projectId: project.id });
  const run = runs.find((r) => r.state === 'completed');
  const waiting = runs.find((r) => r.state === 'awaiting_approval');
  if (run === undefined || waiting === undefined) throw new Error('sample runs are missing');
  return { dataDir, request, project, run, waiting };
}

describe('evidence handlers', () => {
  it('serves the sample run and its evidence, redacted on disk', async () => {
    const { dataDir, request, run } = await sampleCore();
    expect(run).toMatchObject({ state: 'completed', outcome: 'issues_found' });
    expect(await request<TestRun>('runs.get', { runId: run.id })).toEqual(run);

    const evidence = await request<Evidence[]>('evidence.list', { runId: run.id });
    expect(evidence.map((e) => [e.kind, e.mime, e.redactionState, e.label])).toEqual([
      ['screenshot', 'image/png', 'not_needed', 'Cart after adding'],
      ['console_log', 'text/plain', 'redacted', 'Console'],
      ['har', 'application/har+json', 'redacted', 'Network'],
    ]);

    const [shot, consoleLog, har] = evidence;
    const located = await request<{ path: string; mime: string }>('evidence.locate', {
      evidenceId: shot?.id,
    });
    expect(located.mime).toBe('image/png');
    expect(readFileSync(located.path).subarray(1, 4).toString('ascii')).toBe('PNG');

    const consoleText = await request<{ text: string }>('evidence.readText', {
      evidenceId: consoleLog?.id,
    });
    expect(consoleText.text).toContain('500 (Internal Server Error)');
    const harText = await request<{ text: string; truncated: boolean }>('evidence.readText', {
      evidenceId: har?.id,
    });
    expect(harText.truncated).toBe(false);
    expect(harText.text).toContain('cart service unavailable');
    expect(harText.text).not.toMatch(/"(authorization|cookie|set-cookie)"/i);

    // Nothing planted in the sample files survives anywhere in the data folder.
    for (const path of filesUnder(join(dataDir, 'projects'))) {
      const content = readFileSync(path, 'latin1');
      for (const secret of Object.values(SAMPLE_SECRETS)) expect(content).not.toContain(secret);
    }
  });

  it('only serves images through the protocol lookup and only text through readText', async () => {
    const { request, run } = await sampleCore();
    const [shot, consoleLog] = await request<Evidence[]>('evidence.list', { runId: run.id });
    await expect(request('evidence.locate', { evidenceId: consoleLog?.id })).rejects.toMatchObject({
      kind: 'not_found',
    });
    await expect(request('evidence.readText', { evidenceId: shot?.id })).rejects.toMatchObject({
      kind: 'validation',
    });
    await expect(
      request('evidence.locate', { evidenceId: '01J0000000000000000000000Z' }),
    ).rejects.toMatchObject({ kind: 'not_found' });
    await expect(
      request('evidence.locate', { evidenceId: '../../qevritho.db' }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });

  it('creates the sample only once', async () => {
    const { request } = await sampleCore();
    const list = await request<ProjectSummary[]>('projects.list', {});
    expect(list.filter((p) => p.name === SAMPLE_PROJECT_NAME)).toHaveLength(1);
  });

  it('has a run waiting on an approval that the safety rules raised', async () => {
    const { request, waiting } = await sampleCore();
    const [approval] = await request<Approval[]>('approvals.list', { runId: waiting.id });
    expect(approval).toMatchObject({
      kind: 'action',
      risk: 'destructive',
      status: 'pending',
      summary: 'Click the button "Remove from cart"',
    });
    expect(approval?.reasons.join('\n')).toMatch(/Needs your approval[\s\S]*"remove"/);
  });
});
