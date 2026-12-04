import type { Approval, TargetScope } from '@qevritho/contracts';
import { ProjectCreateInput } from '@qevritho/contracts';
import { ProjectsRepository, RunsRepository } from '@qevritho/database';
import { describeAction } from '@qevritho/safety';
import { createLogger, createRpcClient, type MessageEndpoint } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { startCore, type CoreService } from './core.js';

const ports: MessagePort[] = [];
const cores: CoreService[] = [];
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
});

function setup(kind: 'production' | 'staging') {
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
  });
  cores.push(core);
  const events: [string, unknown][] = [];
  const client = createRpcClient(endpoint(port1), {
    onEvent: (topic, payload) => events.push([topic, payload]),
  });
  const request = <T>(channel: string, payload: unknown) =>
    client.request(channel, payload) as Promise<T>;
  const projects = new ProjectsRepository(core.database.db);
  const { project, environment } = projects.create(
    ProjectCreateInput.parse({
      name: 'Shop',
      platformProfile: 'shopify',
      environment: { name: 'Main', kind, baseUrl: 'https://shop.example.com' },
    }),
  );
  const run = new RunsRepository(core.database.db).create({
    projectId: project.id,
    environmentId: environment.id,
    mode: 'autonomous',
    trigger: 'user',
  });
  const audit = () =>
    (
      core.database.sqlite.prepare('select action from audit_log order by at').all() as {
        action: string;
      }[]
    ).map((a) => a.action);
  return { core, request, events, project, environment, run, projects, audit };
}

const click = (name: string) =>
  describeAction('browser.click', { target: { role: 'button', name } });

describe('safety service', () => {
  it('builds a gate only for a confirmed scope, using the environment and its switches', async () => {
    const { core, request, project, environment, projects, audit } = setup('production');
    expect(() => core.safety.gateFor(project.id, environment.id)).toThrow(/authorized to test/);
    projects.attestScope({
      environmentId: environment.id,
      allowedOrigins: ['https://shop.example.com'],
      excludedPaths: ['/admin'],
      confirmAuthorized: true,
    });

    let gate = core.safety.gateFor(project.id, environment.id);
    expect(gate.check(click('Add to cart')).verdict).toBe('needs_approval');
    expect(gate.check(click('Delete account')).verdict).toBe('block');
    expect(gate.check(click('Place order')).verdict).toBe('block');
    expect(
      gate.check(describeAction('browser.navigate', { url: 'https://shop.example.com/admin' })),
    ).toMatchObject({ verdict: 'block', stoppedBy: 'scope' });

    const scope = await request<TargetScope>('scope.setPermissions', {
      environmentId: environment.id,
      allowStateChanging: true,
      allowSensitive: false,
      allowDestructive: true,
    });
    expect(scope).toMatchObject({ allowStateChanging: true, allowDestructive: true });
    gate = core.safety.gateFor(project.id, environment.id);
    expect(gate.check(click('Add to cart')).verdict).toBe('allow');
    expect(gate.check(click('Delete account')).verdict).toBe('needs_approval');
    expect(gate.check(click('Place order')).verdict).toBe('block');
    expect(audit()).toContain('scope.permissions_changed');
  });

  it('records approval requests, tells the UI, and accepts one decision', async () => {
    const { core, request, events, run, audit } = setup('staging');
    const asked = core.safety.requestApproval({
      runId: run.id,
      kind: 'action',
      risk: 'destructive',
      summary: 'Click the button "Delete account"',
      reasons: ['Needs your approval on this environment.'],
    });
    await expect.poll(() => events.map(([topic]) => topic)).toContain('approval.requested');

    expect(await request<Approval[]>('approvals.list', { runId: run.id })).toEqual([asked]);
    const decided = await request<Approval>('approvals.decide', {
      approvalId: asked.id,
      decision: 'approve',
      note: 'Test account',
    });
    expect(decided).toMatchObject({ status: 'approved', note: 'Test account' });
    await expect(
      request('approvals.decide', { approvalId: asked.id, decision: 'reject' }),
    ).rejects.toMatchObject({ kind: 'conflict' });
    expect(audit()).toEqual(expect.arrayContaining(['approval.requested', 'approval.approved']));
  });

  it('refuses safety switches before the scope is confirmed', async () => {
    const { request, environment } = setup('staging');
    await expect(
      request('scope.setPermissions', {
        environmentId: environment.id,
        allowStateChanging: true,
        allowSensitive: true,
        allowDestructive: true,
      }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });
});
