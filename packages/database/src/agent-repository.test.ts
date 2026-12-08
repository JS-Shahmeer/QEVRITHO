import { ProjectCreateInput, SCENARIO_DSL_VERSION, ScenarioDocument } from '@qevritho/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { AgentRepository } from './agent-repository.js';
import { openDatabase, type DatabaseHandle } from './database.js';
import { FindingsRepository } from './findings-repository.js';
import { ProjectsRepository } from './projects-repository.js';
import { ReportsRepository } from './reports-repository.js';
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
      environment: { name: 'Staging', kind: 'staging', baseUrl: 'https://shop.example.com' },
    }),
  );
  const runs = new RunsRepository(handle.db, now);
  const run = runs.create({
    projectId: project.id,
    environmentId: environment.id,
    mode: 'autonomous',
    trigger: 'user',
  });
  const evidence = (n: number, runId = run.id) =>
    runs.recordEvidence(
      runId,
      Array.from({ length: n }, (_, i) => ({
        kind: 'screenshot' as const,
        storagePath: `runs/${runId}/shot-${String(i)}.png`,
        sha256: 'a'.repeat(64),
        sizeBytes: 10,
        mime: 'image/png',
        redactionState: 'not_needed' as const,
        retentionClass: 'standard',
      })),
    );
  return {
    handle,
    now,
    project,
    environment,
    run,
    runs,
    agent: new AgentRepository(handle.db, now),
    findings: new FindingsRepository(handle.db, now),
    evidence,
  };
}

const scenario = ScenarioDocument.parse({
  dsl: SCENARIO_DSL_VERSION,
  title: 'Open the home page',
  category: 'smoke.page_load',
  priority: 'high',
  risk: 'safe',
  steps: [{ op: 'navigate', url: '{{env.baseUrl}}/' }],
});

describe('RunsRepository lifecycle', () => {
  it('moves through allowed states only, with history and times', () => {
    const { runs, run } = setup();
    runs.transition(run.id, 'initializing');
    runs.transition(run.id, 'exploring');
    expect(() => runs.transition(run.id, 'completed')).toThrow(/cannot|not allowed|from/i);
    runs.transition(run.id, 'cancelled', 'Stopped by you');
    const done = runs.get(run.id);
    expect(done.startedAt).toBeDefined();
    expect(done.endedAt).toBeDefined();
    expect(runs.transitions(run.id).map((t) => t.to)).toEqual([
      'initializing',
      'exploring',
      'cancelled',
    ]);
    expect(runs.unfinished().map((r) => r.id)).not.toContain(run.id);
  });

  it('stores usage, outcome and the error text', () => {
    const { runs, run } = setup();
    runs.setUsage(run.id, {
      llmCalls: 2,
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.01,
      pages: 1,
      actions: 3,
    });
    runs.setOutcome(run.id, 'error', 'The site never answered.');
    const stored = runs.get(run.id);
    expect(stored.usage.actions).toBe(3);
    expect(stored.outcome).toBe('error');
    expect(stored.error).toBe('The site never answered.');
  });
});

describe('AgentRepository', () => {
  it('keeps a checkpoint and a numbered timeline', () => {
    const { agent, run } = setup();
    agent.saveCheckpoint(run.id, { phase: 'explore', visited: ['/'] });
    expect(agent.checkpoint(run.id)).toEqual({ phase: 'explore', visited: ['/'] });
    agent.recordAction(run.id, {
      phase: 'explore',
      kind: 'engine_action',
      capability: 'browser.navigate',
      summary: 'Open /',
      status: 'ok',
      startedAt: 1,
    });
    agent.recordAction(run.id, {
      phase: 'plan',
      kind: 'note',
      summary: 'Planned',
      status: 'ok',
      startedAt: 2,
    });
    const actions = agent.listActions(run.id);
    expect(actions.map((a) => a.seq)).toEqual([0, 1]);
    expect(agent.listActions(run.id, 0).map((a) => a.summary)).toEqual(['Planned']);
  });

  it('keeps one App Map page per route and links pages', () => {
    const { agent, run, project, environment } = setup();
    const page = (routePattern: string, title: string) =>
      agent.upsertPage({
        projectId: project.id,
        environmentId: environment.id,
        runId: run.id,
        routePattern,
        exampleUrl: `https://shop.example.com${routePattern}`,
        pageKind: 'listing',
        title,
        features: ['browse'],
        forms: [],
      });
    const home = page('/', 'Home');
    const again = page('/', 'Home (new title)');
    const products = page('/products', 'Products');
    expect(again).toBe(home);
    agent.addEdge(home, products, { link: 'Products' }, run.id);
    expect(
      agent
        .pagesOfRun(run.id)
        .map((p) => p.title)
        .sort(),
    ).toEqual(['Home (new title)', 'Products']);
  });

  it('stores a plan, results and steps', () => {
    const { agent, run, project } = setup();
    const plan = agent.createPlan({
      runId: run.id,
      projectId: project.id,
      summary: 'Smoke',
      scenarios: [scenario],
    });
    expect(plan.status).toBe('draft');
    agent.setPlanStatus(plan.id, 'approved');
    expect(agent.planOf(run.id)?.status).toBe('approved');
    const scenarioId = plan.scenarios[0]?.id ?? '';
    const result = agent.startResult({
      runId: run.id,
      scenarioId,
      attempt: 1,
      browser: 'chromium',
      viewport: '1366x768',
    });
    agent.recordStep(result, { stepIndex: 0, op: 'navigate', status: 'passed', durationMs: 5 });
    agent.finishResult(result, { status: 'passed', healedSteps: 0, durationMs: 9 });
    const [stored] = agent.listResults(run.id);
    expect(stored).toMatchObject({
      scenarioTitle: 'Open the home page',
      status: 'passed',
      steps: [{ op: 'navigate', status: 'passed' }],
    });
  });
});

describe('FindingsRepository', () => {
  const draft = (evidenceIds: string[], extra: Record<string, unknown> = {}) => ({
    fingerprint: 'fp-console-error-home',
    title: 'Console error on /',
    category: 'console' as const,
    severity: 'low' as const,
    confidence: 'confirmed' as const,
    oracleLevel: 4 as const,
    description: 'The page logged an error.',
    reproSteps: ['Open /'],
    evidenceIds,
    ...extra,
  });

  it('refuses a finding without evidence from this run', () => {
    const { findings, run, project, runs, evidence } = setup();
    expect(() => findings.record({ projectId: project.id, runId: run.id, ...draft([]) })).toThrow(
      /evidence/,
    );
    const other = runs.create({
      projectId: project.id,
      environmentId: run.environmentId,
      mode: 'autonomous',
      trigger: 'user',
    });
    const foreign = evidence(1, other.id).map((e) => e.id);
    expect(() =>
      findings.record({ projectId: project.id, runId: run.id, ...draft(foreign) }),
    ).toThrow(/evidence/);
  });

  it('caps confidence by oracle, and merges the same problem seen again', () => {
    const { findings, run, project, evidence } = setup();
    const ids = evidence(2).map((e) => e.id);
    const first = findings.record({
      projectId: project.id,
      runId: run.id,
      ...draft([ids[0] ?? '']),
    });
    expect(first.created).toBe(true);
    expect(first.finding.displayKey).toBe('QEV-0001');
    // An AI-only judgement (level 4) is never above "suspected".
    expect(first.finding.confidence).toBe('suspected');
    findings.setStatus(first.finding.id, 'fixed');
    const again = findings.record({
      projectId: project.id,
      runId: run.id,
      ...draft([ids[1] ?? ''], { oracleLevel: 1, severity: 'high' }),
    });
    expect(again.created).toBe(false);
    expect(again.finding).toMatchObject({
      id: first.finding.id,
      status: 'open',
      severity: 'high',
      confidence: 'confirmed',
    });
    expect(again.finding.evidenceIds.sort()).toEqual([...ids].sort());
    expect(findings.list(project.id, run.id)).toHaveLength(1);
  });
});

describe('RunsRepository.recent', () => {
  it('lists runs newest first with the project name and findings seen in each run', () => {
    const { findings, run, project, runs, evidence } = setup();
    const later = runs.create({
      projectId: project.id,
      environmentId: run.environmentId,
      mode: 'guided',
      trigger: 'user',
    });
    const [a, b] = evidence(2).map((e) => e.id);
    const base = {
      category: 'console' as const,
      severity: 'low' as const,
      confidence: 'confirmed' as const,
      oracleLevel: 1 as const,
      description: 'The page logged an error.',
      reproSteps: ['Open /'],
    };
    findings.record({
      projectId: project.id,
      runId: run.id,
      fingerprint: 'fp-one-aaaa',
      title: 'One',
      evidenceIds: [a ?? ''],
      ...base,
    });
    // The same problem seen twice in a run counts once.
    findings.record({
      projectId: project.id,
      runId: run.id,
      fingerprint: 'fp-one-aaaa',
      title: 'One',
      evidenceIds: [b ?? ''],
      ...base,
    });

    const recent = runs.recent(10);
    expect(recent.map((r) => r.id)).toEqual([later.id, run.id]);
    expect(recent[0]).toMatchObject({ projectName: 'Shop', findingCount: 0, mode: 'guided' });
    expect(recent[1]).toMatchObject({ projectName: 'Shop', findingCount: 1 });
    expect(runs.recent(1)).toHaveLength(1);
  });
});

describe('ReportsRepository', () => {
  it('records report files per run and finds them with the project folder', () => {
    const { handle, now, project, run } = setup();
    const reports = new ReportsRepository(handle.db, now);
    const id = reports.newId();
    const html = reports.record({
      id,
      projectId: project.id,
      runId: run.id,
      format: 'html',
      path: `reports/${run.id}/${id}.html`,
    });
    expect(html).toMatchObject({ id, format: 'html', fileName: `${id}.html`, runId: run.id });
    const pdf = reports.record({
      id: reports.newId(),
      projectId: project.id,
      runId: run.id,
      format: 'pdf',
      path: `reports/${run.id}/x.pdf`,
    });
    expect(reports.list(project.id).map((r) => r.id)).toEqual([pdf.id, html.id]);
    expect(reports.list(project.id, run.id)).toHaveLength(2);
    expect(reports.locate(id)).toMatchObject({ path: `reports/${run.id}/${id}.html` });
    expect(() => reports.locate('01J00000000000000000000000')).toThrow(/not found/i);
  });
});
