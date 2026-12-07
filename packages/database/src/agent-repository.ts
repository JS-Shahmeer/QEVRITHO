import {
  AgentActionRecord,
  PageKind,
  ScenarioDocument,
  SCENARIO_DSL_VERSION,
  Step,
  type AgentActionKind,
  type AgentPhase,
  type AppPage,
  type PlanStatus,
  type RiskClass,
  type StepStatus,
  type TestPlanDetail,
  type TestResultRecord,
  type TestResultStatus,
  type TestScenario,
} from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, desc, eq, max } from 'drizzle-orm';
import type { Db } from './database.js';
import {
  agentActions,
  agentSessions,
  appEdges,
  appPages,
  stepResults,
  testPlans,
  testResults,
  testRuns,
  testScenarios,
} from './schema.js';

type ScenarioRow = typeof testScenarios.$inferSelect;

function parse(json: string, fallback: unknown): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return fallback;
  }
}

function strings(json: string): string[] {
  const value = parse(json, []);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

const DSL_VERSION_NUMBER = Number(SCENARIO_DSL_VERSION.split('/')[1]);

function toScenario(row: ScenarioRow): TestScenario {
  const steps = Step.array().safeParse(parse(row.stepsJson, []));
  const document = ScenarioDocument.parse({
    dsl: SCENARIO_DSL_VERSION,
    title: row.title,
    category: row.category,
    priority: row.priority,
    risk: row.risk,
    // A stored scenario that no longer validates keeps a harmless placeholder step, never a crash.
    steps: steps.success && steps.data.length > 0 ? steps.data : [{ op: 'wait', for: 'load' }],
    tags: strings(row.tagsJson),
  });
  return {
    id: row.id,
    projectId: row.projectId,
    ...(row.planId === null ? {} : { planId: row.planId }),
    source: row.source,
    status: row.status,
    document,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export interface ActionInput {
  phase: AgentPhase;
  kind: AgentActionKind;
  capability?: string;
  /** Already redacted by the caller: never typed values or secrets. */
  input?: unknown;
  summary: string;
  status: string;
  risk?: RiskClass;
  evidenceIds?: readonly string[];
  startedAt: number;
  durationMs?: number;
  llmCallId?: string;
}

export interface PageInput {
  projectId: string;
  environmentId: string;
  runId: string;
  routePattern: string;
  exampleUrl: string;
  pageKind: PageKind;
  title?: string;
  features: readonly string[];
  forms: readonly unknown[];
}

export interface StepInput {
  stepIndex: number;
  op: string;
  targetDesc?: string;
  resolvedLocator?: string;
  status: StepStatus;
  expected?: string;
  actual?: string;
  error?: string;
  durationMs: number;
}

/**
 * What the agent works with during a run (DATABASE_SCHEMA §2.3–2.5): its session and checkpoint, the
 * timeline of actions, the App Map, the test plan and scenarios, and test and step results.
 */
export class AgentRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  // Session and checkpoint ------------------------------------------------------------------------

  /** The run's agent session, created on first use. */
  sessionOf(runId: string): string {
    const existing = this.db
      .select({ id: agentSessions.id })
      .from(agentSessions)
      .where(eq(agentSessions.runId, runId))
      .get();
    if (existing !== undefined) return existing.id;
    const id = newId(this.now());
    this.db
      .insert(agentSessions)
      .values({ id, runId, status: 'active', checkpointJson: '{}', startedAt: this.now() })
      .run();
    return id;
  }

  saveCheckpoint(runId: string, checkpoint: unknown): void {
    this.sessionOf(runId);
    this.db
      .update(agentSessions)
      .set({ checkpointJson: JSON.stringify(checkpoint) })
      .where(eq(agentSessions.runId, runId))
      .run();
  }

  checkpoint(runId: string): unknown {
    const row = this.db
      .select({ json: agentSessions.checkpointJson })
      .from(agentSessions)
      .where(eq(agentSessions.runId, runId))
      .get();
    return row === undefined ? undefined : parse(row.json, undefined);
  }

  endSession(runId: string, status: string): void {
    this.db
      .update(agentSessions)
      .set({ status, endedAt: this.now() })
      .where(eq(agentSessions.runId, runId))
      .run();
  }

  // Timeline ---------------------------------------------------------------------------------------

  recordAction(runId: string, input: ActionInput): AgentActionRecord {
    const sessionId = this.sessionOf(runId);
    return this.db.transaction((tx) => {
      const last = tx
        .select({ seq: max(agentActions.seq) })
        .from(agentActions)
        .where(eq(agentActions.agentSessionId, sessionId))
        .get();
      const seq = (last?.seq ?? -1) + 1;
      const row = tx
        .insert(agentActions)
        .values({
          id: newId(this.now()),
          agentSessionId: sessionId,
          seq,
          phase: input.phase,
          kind: input.kind,
          capability: input.capability ?? null,
          inputRedactedJson: JSON.stringify(input.input ?? {}),
          outputSummary: input.summary.slice(0, 1000),
          status: input.status,
          risk: input.risk ?? null,
          llmCallId: input.llmCallId ?? null,
          evidenceIdsJson: JSON.stringify(input.evidenceIds ?? []),
          startedAt: input.startedAt,
          durationMs: Math.max(0, Math.round(input.durationMs ?? 0)),
        })
        .returning()
        .get();
      return this.#toAction(runId, row);
    });
  }

  /** Oldest first; `afterSeq` returns only newer actions. */
  listActions(runId: string, afterSeq = -1): AgentActionRecord[] {
    const session = this.db
      .select({ id: agentSessions.id })
      .from(agentSessions)
      .where(eq(agentSessions.runId, runId))
      .get();
    if (session === undefined) return [];
    return this.db
      .select()
      .from(agentActions)
      .where(eq(agentActions.agentSessionId, session.id))
      .orderBy(asc(agentActions.seq))
      .all()
      .filter((row) => row.seq > afterSeq)
      .map((row) => this.#toAction(runId, row));
  }

  #toAction(runId: string, row: typeof agentActions.$inferSelect): AgentActionRecord {
    return AgentActionRecord.parse({
      id: row.id,
      runId,
      seq: row.seq,
      phase: row.phase,
      kind: row.kind,
      ...(row.capability === null ? {} : { capability: row.capability }),
      summary: row.outputSummary,
      status: row.status,
      ...(row.risk === null ? {} : { risk: row.risk }),
      evidenceIds: strings(row.evidenceIdsJson),
      startedAt: row.startedAt,
      durationMs: row.durationMs,
    });
  }

  // App Map ----------------------------------------------------------------------------------------

  /** Adds a page to the environment's App Map, or refreshes the one with the same route pattern. */
  upsertPage(input: PageInput): string {
    const at = this.now();
    const values = {
      exampleUrl: input.exampleUrl.slice(0, 2048),
      pageKind: input.pageKind,
      title: input.title?.slice(0, 300) ?? null,
      featuresJson: JSON.stringify(input.features.slice(0, 30)),
      formsJson: JSON.stringify(input.forms.slice(0, 20)),
      lastVerifiedRunId: input.runId,
      lastVerifiedAt: at,
      status: 'active' as const,
    };
    const row = this.db
      .insert(appPages)
      .values({
        id: newId(at),
        projectId: input.projectId,
        environmentId: input.environmentId,
        routePattern: input.routePattern.slice(0, 1000),
        firstSeenRunId: input.runId,
        ...values,
      })
      .onConflictDoUpdate({ target: [appPages.environmentId, appPages.routePattern], set: values })
      .returning({ id: appPages.id })
      .get();
    return row.id;
  }

  addEdge(fromPageId: string, toPageId: string, via: unknown, runId: string): void {
    const existing = this.db
      .select({ id: appEdges.id })
      .from(appEdges)
      .where(and(eq(appEdges.fromPageId, fromPageId), eq(appEdges.toPageId, toPageId)))
      .get();
    if (existing !== undefined) {
      this.db
        .update(appEdges)
        .set({ lastSeenRunId: runId, viaJson: JSON.stringify(via) })
        .where(eq(appEdges.id, existing.id))
        .run();
      return;
    }
    this.db
      .insert(appEdges)
      .values({
        id: newId(this.now()),
        fromPageId,
        toPageId,
        viaJson: JSON.stringify(via),
        lastSeenRunId: runId,
      })
      .run();
  }

  /** Pages a run saw (or verified), in route order. */
  pagesOfRun(runId: string): AppPage[] {
    return this.db
      .select()
      .from(appPages)
      .where(eq(appPages.lastVerifiedRunId, runId))
      .orderBy(asc(appPages.routePattern))
      .all()
      .map((row) => ({
        id: row.id,
        routePattern: row.routePattern,
        exampleUrl: row.exampleUrl,
        pageKind: PageKind.catch('other').parse(row.pageKind),
        ...(row.title === null ? {} : { title: row.title }),
        features: strings(row.featuresJson),
      }));
  }

  // Plan and scenarios -----------------------------------------------------------------------------

  createPlan(input: {
    runId: string;
    projectId: string;
    summary: string;
    scenarios: readonly ScenarioDocument[];
  }): TestPlanDetail {
    const at = this.now();
    return this.db.transaction((tx) => {
      const planId = newId(at);
      tx.insert(testPlans)
        .values({
          id: planId,
          runId: input.runId,
          projectId: input.projectId,
          status: 'draft',
          summary: input.summary.slice(0, 2000),
          createdBy: 'agent',
          createdAt: at,
        })
        .run();
      for (const doc of input.scenarios) {
        tx.insert(testScenarios)
          .values({
            id: newId(this.now()),
            projectId: input.projectId,
            planId,
            title: doc.title,
            category: doc.category,
            priority: doc.priority,
            risk: doc.risk,
            source: 'agent',
            dslVersion: DSL_VERSION_NUMBER,
            stepsJson: JSON.stringify(doc.steps),
            tagsJson: JSON.stringify(doc.tags),
            status: 'active',
            createdAt: at,
            updatedAt: at,
          })
          .run();
      }
      const plan = this.planOf(input.runId, tx);
      if (plan === undefined) throw new QevError('internal', 'The test plan was not saved.');
      return plan;
    });
  }

  setPlanStatus(planId: string, status: PlanStatus): void {
    this.db
      .update(testPlans)
      .set({ status, ...(status === 'approved' ? { approvedAt: this.now() } : {}) })
      .where(eq(testPlans.id, planId))
      .run();
  }

  /** The run's latest plan with its scenarios, or undefined before planning. */
  planOf(runId: string, db: Pick<Db, 'select'> = this.db): TestPlanDetail | undefined {
    const plan = db
      .select()
      .from(testPlans)
      .where(eq(testPlans.runId, runId))
      .orderBy(desc(testPlans.createdAt), desc(testPlans.id))
      .get();
    if (plan === undefined) return undefined;
    const scenarios = db
      .select()
      .from(testScenarios)
      .where(eq(testScenarios.planId, plan.id))
      .orderBy(asc(testScenarios.createdAt), asc(testScenarios.id))
      .all()
      .map(toScenario);
    return {
      id: plan.id,
      runId: plan.runId,
      status: plan.status,
      summary: plan.summary,
      createdAt: plan.createdAt,
      scenarios,
    };
  }

  // Results ----------------------------------------------------------------------------------------

  startResult(input: {
    runId: string;
    scenarioId: string;
    attempt: number;
    browser: string;
    viewport: string;
  }): string {
    const id = newId(this.now());
    this.db
      .insert(testResults)
      .values({
        id,
        runId: input.runId,
        scenarioId: input.scenarioId,
        attempt: input.attempt,
        status: 'error',
        browser: input.browser,
        viewport: input.viewport,
        startedAt: this.now(),
      })
      .run();
    return id;
  }

  recordStep(testResultId: string, step: StepInput): string {
    const id = newId(this.now());
    this.db
      .insert(stepResults)
      .values({
        id,
        testResultId,
        stepIndex: step.stepIndex,
        op: step.op,
        targetDesc: step.targetDesc?.slice(0, 500) ?? null,
        resolvedLocator: step.resolvedLocator?.slice(0, 500) ?? null,
        status: step.status,
        expected: step.expected?.slice(0, 2000) ?? null,
        actual: step.actual?.slice(0, 2000) ?? null,
        errorJson:
          step.error === undefined ? null : JSON.stringify({ message: step.error.slice(0, 2000) }),
        durationMs: Math.max(0, Math.round(step.durationMs)),
      })
      .run();
    return id;
  }

  finishResult(
    testResultId: string,
    result: {
      status: TestResultStatus;
      summary?: string;
      errorKind?: string;
      healedSteps: number;
      durationMs: number;
    },
  ): void {
    this.db
      .update(testResults)
      .set({
        status: result.status,
        summary: result.summary?.slice(0, 2000) ?? null,
        errorKind: result.errorKind ?? null,
        healedSteps: result.healedSteps,
        durationMs: Math.max(0, Math.round(result.durationMs)),
      })
      .where(eq(testResults.id, testResultId))
      .run();
  }

  /** Every test result of a run with its steps, in the order they ran. */
  listResults(runId: string): TestResultRecord[] {
    const rows = this.db
      .select({ result: testResults, title: testScenarios.title })
      .from(testResults)
      .innerJoin(testScenarios, eq(testScenarios.id, testResults.scenarioId))
      .where(eq(testResults.runId, runId))
      .orderBy(asc(testResults.startedAt), asc(testResults.id))
      .all();
    return rows.map(({ result, title }) => ({
      id: result.id,
      runId: result.runId,
      scenarioId: result.scenarioId,
      scenarioTitle: title,
      attempt: result.attempt,
      status: result.status,
      ...(result.errorKind === null ? {} : { errorKind: result.errorKind }),
      healedSteps: result.healedSteps,
      startedAt: result.startedAt,
      durationMs: result.durationMs,
      ...(result.summary === null ? {} : { summary: result.summary }),
      steps: this.db
        .select()
        .from(stepResults)
        .where(eq(stepResults.testResultId, result.id))
        .orderBy(asc(stepResults.stepIndex))
        .all()
        .map((s) => {
          const error =
            s.errorJson === null
              ? undefined
              : (parse(s.errorJson, {}) as { message?: unknown }).message;
          return {
            id: s.id,
            stepIndex: s.stepIndex,
            op: s.op,
            ...(s.targetDesc === null ? {} : { targetDesc: s.targetDesc }),
            status: s.status,
            ...(s.expected === null ? {} : { expected: s.expected }),
            ...(s.actual === null ? {} : { actual: s.actual }),
            ...(typeof error === 'string' ? { error } : {}),
            durationMs: s.durationMs,
          };
        }),
    }));
  }

  /** Throws not_found unless the run exists (handlers use it before listing). */
  requireRun(runId: string): void {
    const row = this.db
      .select({ id: testRuns.id })
      .from(testRuns)
      .where(eq(testRuns.id, runId))
      .get();
    if (row === undefined) throw new QevError('not_found', 'Run not found.');
  }
}
