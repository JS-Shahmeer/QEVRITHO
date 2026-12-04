import { ProjectCreateInput } from '@qevritho/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './database.js';
import { ProjectsRepository } from './projects-repository.js';
import { RunsRepository, type EvidenceRecordInput } from './runs-repository.js';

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
  const created = (name: string) =>
    projects.create(
      ProjectCreateInput.parse({
        name,
        environment: { name: 'Staging', kind: 'staging', baseUrl: `https://${name}.example.com` },
      }),
    );
  return { projects, runs: new RunsRepository(handle.db, now), created };
}

const shot = (sha: string): EvidenceRecordInput => ({
  kind: 'screenshot',
  storagePath: `evidence/${sha.slice(0, 2)}/${sha}.png`,
  sha256: sha,
  sizeBytes: 10,
  mime: 'image/png',
  redactionState: 'not_needed',
  retentionClass: 'standard',
  label: 'home',
});

describe('RunsRepository', () => {
  it('creates runs with default budgets and lists them newest first per project', () => {
    const { runs, created } = setup();
    const a = created('a');
    const b = created('b');
    const first = runs.create({
      projectId: a.project.id,
      environmentId: a.environment.id,
      mode: 'autonomous',
      trigger: 'user',
    });
    const second = runs.create({
      projectId: a.project.id,
      environmentId: a.environment.id,
      mode: 'autonomous',
      trigger: 'user',
      objective: 'Check checkout',
    });
    runs.create({
      projectId: b.project.id,
      environmentId: b.environment.id,
      mode: 'autonomous',
      trigger: 'user',
    });
    expect(first).toMatchObject({ state: 'queued', usage: { llmCalls: 0 } });
    expect(first.budget.maxLlmCalls).toBe(300);
    expect(runs.list(a.project.id).map((r) => r.id)).toEqual([second.id, first.id]);
    expect(runs.get(second.id).objective).toBe('Check checkout');
    expect(runs.finish(first.id, 'issues_found')).toMatchObject({
      state: 'completed',
      outcome: 'issues_found',
    });
  });

  it('refuses an environment from another project', () => {
    const { runs, created } = setup();
    const a = created('a');
    const b = created('b');
    expect(() =>
      runs.create({
        projectId: a.project.id,
        environmentId: b.environment.id,
        mode: 'autonomous',
        trigger: 'user',
      }),
    ).toThrow(/Environment not found/);
  });

  it('records evidence on a run and locates it by id only', () => {
    const { runs, created } = setup();
    const a = created('a');
    const run = runs.create({
      projectId: a.project.id,
      environmentId: a.environment.id,
      mode: 'autonomous',
      trigger: 'user',
    });
    const [recorded] = runs.recordEvidence(run.id, [shot('a'.repeat(64))]);
    expect(recorded).toMatchObject({ projectId: a.project.id, runId: run.id, label: 'home' });
    expect(runs.listEvidence(run.id)).toEqual([recorded]);
    expect(runs.locateEvidence(recorded?.id ?? '')).toEqual({
      evidenceId: recorded?.id,
      kind: 'screenshot',
      mime: 'image/png',
      projectDataDir: `projects/${a.project.id}`,
      storagePath: `evidence/aa/${'a'.repeat(64)}.png`,
    });
    expect(() => runs.locateEvidence('01J0000000000000000000000Z')).toThrow(/not found/);
  });

  it('removes runs and evidence with their project', () => {
    const { projects, runs, created } = setup();
    const a = created('a');
    const run = runs.create({
      projectId: a.project.id,
      environmentId: a.environment.id,
      mode: 'autonomous',
      trigger: 'user',
    });
    const [recorded] = runs.recordEvidence(run.id, [shot('b'.repeat(64))]);
    projects.delete(a.project.id, 'a');
    expect(runs.list(a.project.id)).toEqual([]);
    expect(() => runs.locateEvidence(recorded?.id ?? '')).toThrow(/not found/);
  });
});
