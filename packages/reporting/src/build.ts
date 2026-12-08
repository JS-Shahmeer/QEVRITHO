import {
  exhaustedBudgetLimit,
  Severity,
  type AgentActionRecord,
  type AppPage,
  type EnvironmentDetail,
  type Evidence,
  type Finding,
  type Project,
  type ReportScenario,
  type ReportScenarioStatus,
  type RunReport,
  type TestPlanDetail,
  type TestResultRecord,
  type TestRun,
} from '@qevritho/contracts';

/** Everything a run report is built from. All of it comes from the database. */
export interface ReportSource {
  appVersion: string;
  generatedAt: number;
  project: Project;
  environment: EnvironmentDetail;
  run: TestRun;
  pages: readonly AppPage[];
  plan: TestPlanDetail | undefined;
  results: readonly TestResultRecord[];
  /** Findings seen in this run. */
  findings: readonly Finding[];
  /** This run's evidence records. */
  evidence: readonly Evidence[];
  actions: readonly AgentActionRecord[];
}

const SCENARIO_STATUSES: readonly ReportScenarioStatus[] = [
  'passed',
  'failed',
  'blocked',
  'skipped',
  'error',
  'unsupported',
  'cancelled',
  'not_run',
];

const BUDGET_NAMES = {
  llmCalls: 'AI calls',
  inputTokens: 'AI input tokens',
  outputTokens: 'AI output tokens',
  costUsd: 'AI cost',
  pages: 'pages',
  actions: 'actions',
} as const;

function scenariosOf(source: ReportSource): ReportScenario[] {
  const byScenario = new Map<string, TestResultRecord[]>();
  for (const result of source.results) {
    const list = byScenario.get(result.scenarioId) ?? [];
    list.push(result);
    byScenario.set(result.scenarioId, list);
  }
  return (source.plan?.scenarios ?? []).map((scenario) => {
    const attempts = (byScenario.get(scenario.id) ?? []).sort((a, b) => a.attempt - b.attempt);
    const last = attempts.at(-1);
    const doc = scenario.document;
    return {
      id: scenario.id,
      title: doc.title,
      category: doc.category,
      priority: doc.priority,
      risk: doc.risk,
      status: last?.status ?? 'not_run',
      attempts: attempts.length,
      ...(last === undefined ? {} : { durationMs: last.durationMs }),
      ...(last?.summary === undefined ? {} : { summary: last.summary }),
      healedSteps: last?.healedSteps ?? 0,
      steps: (last?.steps ?? []).map((step) => ({
        index: step.stepIndex,
        op: step.op,
        status: step.status,
        ...(step.targetDesc === undefined ? {} : { target: step.targetDesc }),
        ...(step.expected === undefined ? {} : { expected: step.expected }),
        ...(step.actual === undefined ? {} : { actual: step.actual }),
        ...(step.error === undefined ? {} : { error: step.error }),
      })),
    };
  });
}

function count<T extends string>(keys: readonly T[], values: readonly T[]): Record<T, number> {
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<T, number>;
  for (const value of values) out[value] += 1;
  return out;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${String(n)} ${n === 1 ? one : many}`;
}

function verdictOf(source: ReportSource, scenarios: readonly ReportScenario[]): string {
  const { run, findings } = source;
  const found = plural(findings.length, 'finding');
  switch (run.outcome) {
    case 'passed':
      return `No problems found: ${plural(scenarios.length, 'scenario')} ran and passed.`;
    case 'issues_found':
      return `${found} on ${plural(source.pages.length, 'page')} explored.`;
    case 'incomplete':
      return `The run did not finish, so it is incomplete. ${found} so far.`;
    case 'error':
      return `The run itself failed${run.error === undefined ? '' : `: ${run.error}`}.`;
    case undefined:
      return `The run is ${run.state.replace('_', ' ')}; this report shows it so far.`;
  }
}

function limitationsOf(source: ReportSource, scenarios: readonly ReportScenario[]): string[] {
  const { run, environment } = source;
  const out: string[] = [];
  if (run.state === 'cancelled') out.push('The run was stopped before it finished.');
  if (run.outcome === 'incomplete' && run.error !== undefined) out.push(run.error);
  const limit = exhaustedBudgetLimit(run.usage, run.budget);
  if (limit !== undefined) {
    out.push(`The run reached its limit of ${BUDGET_NAMES[limit]}, so it stopped early.`);
  }
  if (run.usage.llmCalls === 0) {
    out.push(
      'No AI model was used: exploration and planning followed fixed rules, so the tests check that pages open cleanly rather than deeper behaviour.',
    );
  }
  const notCompleted = (status: ReportScenarioStatus, words: string) => {
    const n = scenarios.filter((s) => s.status === status).length;
    if (n > 0) out.push(`${plural(n, 'scenario')} ${words}.`);
  };
  notCompleted('not_run', 'in the plan did not run');
  notCompleted('blocked', 'were blocked (by the safety rules or the site)');
  notCompleted('unsupported', 'needed something this version cannot do yet');
  notCompleted('skipped', 'were skipped');
  notCompleted('error', 'could not be completed because of an error in the test run');
  if (source.findings.some((f) => f.oracleLevel === 4)) {
    out.push(
      'Some findings rest on the AI’s judgement alone; they are marked "suspected" and need a person to confirm them.',
    );
  }
  const excluded = environment.scope?.excludedPaths ?? [];
  if (excluded.length > 0) {
    out.push(`These paths were excluded and never visited: ${excluded.join(', ')}.`);
  }
  out.push(
    'Only pages inside the allowed origins were tested. Automated testing covers what the agent reached in this run; it is not a complete audit of the site.',
  );
  return out;
}

/** Builds the report model. Pure: the same source always gives the same report. */
export function buildRunReport(source: ReportSource): RunReport {
  const { project, environment, run } = source;
  const scenarios = scenariosOf(source);
  const scope = environment.scope;
  const findingIds = new Map<string, string[]>();
  for (const finding of source.findings) {
    for (const evidenceId of finding.evidenceIds) {
      findingIds.set(evidenceId, [...(findingIds.get(evidenceId) ?? []), finding.id]);
    }
  }
  const severityOrder = Severity.options;
  const findings = [...source.findings].sort(
    (a, b) =>
      severityOrder.indexOf(a.severity) - severityOrder.indexOf(b.severity) ||
      a.displayKey.localeCompare(b.displayKey),
  );
  return {
    format: 'qevritho.run-report',
    version: 1,
    generatedAt: source.generatedAt,
    appVersion: source.appVersion,
    project: {
      id: project.id,
      name: project.name,
      ...(project.description === undefined ? {} : { description: project.description }),
    },
    environment: {
      id: environment.id,
      name: environment.name,
      kind: environment.kind,
      baseUrl: environment.baseUrl,
      isProduction: environment.isProduction,
    },
    scope:
      scope === null
        ? null
        : {
            allowedOrigins: scope.allowedOrigins,
            excludedPaths: scope.excludedPaths,
            allowStateChanging: scope.allowStateChanging,
            allowSensitive: scope.allowSensitive,
            allowDestructive: scope.allowDestructive,
            ...(scope.attestedAt === undefined ? {} : { attestedAt: scope.attestedAt }),
          },
    run: {
      id: run.id,
      mode: run.mode,
      state: run.state,
      createdAt: run.createdAt,
      budget: run.budget,
      usage: run.usage,
      ...(run.outcome === undefined ? {} : { outcome: run.outcome }),
      ...(run.objective === undefined ? {} : { objective: run.objective }),
      ...(run.error === undefined ? {} : { error: run.error }),
      ...(run.startedAt === undefined ? {} : { startedAt: run.startedAt }),
      ...(run.endedAt === undefined ? {} : { endedAt: run.endedAt }),
      ...(run.startedAt !== undefined && run.endedAt !== undefined
        ? { durationMs: Math.max(0, run.endedAt - run.startedAt) }
        : {}),
    },
    summary: {
      verdict: verdictOf(source, scenarios),
      findingsBySeverity: count(
        severityOrder,
        findings.map((f) => f.severity),
      ),
      scenariosPlanned: scenarios.length,
      scenariosByStatus: count(
        SCENARIO_STATUSES,
        scenarios.map((s) => s.status),
      ),
      pagesExplored: source.pages.length,
    },
    pages: source.pages.map((p) => ({
      routePattern: p.routePattern,
      exampleUrl: p.exampleUrl,
      pageKind: p.pageKind,
      ...(p.title === undefined ? {} : { title: p.title }),
    })),
    scenarios,
    findings,
    evidence: source.evidence.map((e) => ({
      id: e.id,
      kind: e.kind,
      mime: e.mime,
      sizeBytes: e.sizeBytes,
      sha256: e.sha256,
      redactionState: e.redactionState,
      findingIds: findingIds.get(e.id) ?? [],
      ...(e.label === undefined ? {} : { label: e.label }),
    })),
    blockedActions: source.actions
      .filter(
        (a) => a.kind === 'policy_decision' && (a.status === 'blocked' || a.status === 'skipped'),
      )
      .map((a) => ({ at: a.startedAt, summary: a.summary })),
    limitations: limitationsOf(source, scenarios),
  };
}
