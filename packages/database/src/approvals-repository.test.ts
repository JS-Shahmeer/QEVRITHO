import { ProjectCreateInput } from '@qevritho/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { ApprovalsRepository } from './approvals-repository.js';
import { openDatabase, type DatabaseHandle } from './database.js';
import { ProjectsRepository } from './projects-repository.js';
import { RunsRepository } from './runs-repository.js';

const handles: DatabaseHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.close();
});

function setup() {
  const handle = openDatabase({ path: ':memory:' });
  handles.push(handle);
  let clock = 1_000;
  const now = () => (clock += 10);
  const projects = new ProjectsRepository(handle.db, now);
  const { project, environment } = projects.create(
    ProjectCreateInput.parse({
      name: 'Shop',
      environment: { name: 'Live', kind: 'production', baseUrl: 'https://shop.example.com' },
    }),
  );
  const run = new RunsRepository(handle.db, now).create({
    projectId: project.id,
    environmentId: environment.id,
    mode: 'autonomous',
    trigger: 'user',
  });
  return { projects, environment, run, approvals: new ApprovalsRepository(handle.db, now) };
}

describe('ApprovalsRepository', () => {
  it('creates, lists and decides a request once', () => {
    const { approvals, run } = setup();
    const first = approvals.create({
      runId: run.id,
      kind: 'action',
      risk: 'destructive',
      summary: 'Click the button "Delete account"',
      reasons: ['The button "Delete account" has delete or cancel words ("delete")'],
    });
    approvals.create({
      runId: run.id,
      kind: 'action',
      risk: 'state_changing',
      summary: 'Click "Add to cart"',
      reasons: [],
    });
    expect(first).toMatchObject({
      status: 'pending',
      risk: 'destructive',
      reasons: [expect.any(String)],
    });
    expect(approvals.listByRun(run.id).map((a) => a.summary)).toEqual([
      'Click the button "Delete account"',
      'Click "Add to cart"',
    ]);

    const decided = approvals.decide({
      approvalId: first.id,
      decision: 'reject',
      note: 'Not on live',
    });
    expect(decided).toMatchObject({
      status: 'rejected',
      note: 'Not on live',
      reasons: first.reasons,
    });
    expect(decided.decidedAt).toBeGreaterThan(first.createdAt);
    expect(() => approvals.decide({ approvalId: first.id, decision: 'approve' })).toThrow(
      /already rejected/,
    );
    expect(approvals.get(first.id).status).toBe('rejected');
  });

  it('expires what is still pending when a run ends', () => {
    const { approvals, run } = setup();
    const a = approvals.create({
      runId: run.id,
      kind: 'action',
      risk: 'sensitive',
      summary: 'a',
      reasons: [],
    });
    expect(approvals.expirePending(run.id)).toBe(1);
    expect(approvals.get(a.id).status).toBe('expired');
    expect(() => approvals.decide({ approvalId: a.id, decision: 'approve' })).toThrow(/expired/);
  });

  it('refuses unknown runs and requests', () => {
    const { approvals } = setup();
    expect(() =>
      approvals.create({
        runId: '01JDZQ4Y5N8V6W7X8Y9Z0A1B2C',
        kind: 'action',
        risk: 'safe',
        summary: 'x',
        reasons: [],
      }),
    ).toThrow(/Run not found/);
    expect(() => approvals.get('01JDZQ4Y5N8V6W7X8Y9Z0A1B2C')).toThrow(/not found/);
  });
});

describe('safety switches', () => {
  it('need a confirmed scope and are stored on it', () => {
    const { projects, environment } = setup();
    const input = {
      environmentId: environment.id,
      allowStateChanging: true,
      allowSensitive: false,
      allowDestructive: false,
    };
    expect(() => projects.setPermissions(input)).toThrow(/Confirm the testing scope/);
    projects.attestScope({
      environmentId: environment.id,
      allowedOrigins: ['https://shop.example.com'],
      excludedPaths: [],
      confirmAuthorized: true,
    });
    expect(projects.setPermissions(input)).toMatchObject({
      allowStateChanging: true,
      allowSensitive: false,
      allowDestructive: false,
      authorizationAttested: true,
    });
    expect(projects.getScope(environment.id)?.allowStateChanging).toBe(true);
  });
});
