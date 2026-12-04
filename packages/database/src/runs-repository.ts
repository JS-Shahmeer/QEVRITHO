import {
  EMPTY_RUN_USAGE,
  RunBudget,
  RunUsage,
  type Evidence,
  type EvidenceKind,
  type RedactionState,
  type RunMode,
  type RunOutcome,
  type RunState,
  type TestRun,
} from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from './database.js';
import { environments, evidence, projects, testRuns } from './schema.js';

type RunRow = typeof testRuns.$inferSelect;
type EvidenceRow = typeof evidence.$inferSelect;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {};
  }
}

function toRun(row: RunRow): TestRun {
  const budget = RunBudget.safeParse(parseJson(row.budgetJson));
  const usage = RunUsage.safeParse(parseJson(row.usageJson));
  return {
    id: row.id,
    projectId: row.projectId,
    environmentId: row.environmentId,
    mode: row.mode,
    state: row.state,
    ...(row.outcome === null ? {} : { outcome: row.outcome }),
    ...(row.objective === null ? {} : { objective: row.objective }),
    budget: budget.success ? budget.data : RunBudget.parse({}),
    usage: usage.success ? usage.data : EMPTY_RUN_USAGE,
    ...(row.parentRunId === null ? {} : { parentRunId: row.parentRunId }),
    createdAt: row.createdAt,
    ...(row.startedAt === null ? {} : { startedAt: row.startedAt }),
    ...(row.endedAt === null ? {} : { endedAt: row.endedAt }),
  };
}

function toEvidence(row: EvidenceRow): Evidence {
  return {
    id: row.id,
    projectId: row.projectId,
    runId: row.runId,
    ...(row.testResultId === null ? {} : { testResultId: row.testResultId }),
    ...(row.stepResultId === null ? {} : { stepResultId: row.stepResultId }),
    kind: row.kind,
    storagePath: row.storagePath,
    sha256: row.sha256,
    sizeBytes: row.sizeBytes,
    mime: row.mime,
    redactionState: row.redactionState,
    ...(row.label === null ? {} : { label: row.label }),
    createdAt: row.createdAt,
  };
}

export interface RunCreateInput {
  projectId: string;
  environmentId: string;
  mode: RunMode;
  trigger: 'user' | 'schedule' | 'api';
  objective?: string;
}

export interface EvidenceRecordInput {
  kind: EvidenceKind;
  storagePath: string;
  sha256: string;
  sizeBytes: number;
  mime: string;
  redactionState: RedactionState;
  retentionClass: string;
  label?: string;
  testResultId?: string;
  stepResultId?: string;
}

/** Where an evidence file lives: enough for the evidence store to find it, nothing more. */
export interface EvidenceLocation {
  evidenceId: string;
  kind: EvidenceKind;
  mime: string;
  projectDataDir: string;
  storagePath: string;
}

/**
 * Test runs and their evidence (DATABASE_SCHEMA §2.4, §2.6). Work package 11 needs runs to hang
 * evidence on; the run lifecycle itself (state transitions, budgets) arrives with work package 13.
 */
export class RunsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  create(input: RunCreateInput, state: RunState = 'queued'): TestRun {
    const env = this.db
      .select({ id: environments.id })
      .from(environments)
      .where(
        and(eq(environments.id, input.environmentId), eq(environments.projectId, input.projectId)),
      )
      .get();
    if (env === undefined) throw new QevError('not_found', 'Environment not found.');
    const row = this.db
      .insert(testRuns)
      .values({
        id: newId(this.now()),
        projectId: input.projectId,
        environmentId: input.environmentId,
        mode: input.mode,
        state,
        trigger: input.trigger,
        objective: input.objective ?? null,
        budgetJson: JSON.stringify(RunBudget.parse({})),
        usageJson: JSON.stringify(EMPTY_RUN_USAGE),
        createdAt: this.now(),
      })
      .returning()
      .get();
    return toRun(row);
  }

  /** Marks a run finished (used by the sample-evidence seed until the orchestrator exists). */
  finish(runId: string, outcome: RunOutcome): TestRun {
    const at = this.now();
    const [row] = this.db
      .update(testRuns)
      .set({ state: 'completed', outcome, startedAt: at, endedAt: at })
      .where(eq(testRuns.id, runId))
      .returning()
      .all();
    if (row === undefined) throw new QevError('not_found', 'Run not found.');
    return toRun(row);
  }

  /** Newest first. */
  list(projectId: string): TestRun[] {
    return this.db
      .select()
      .from(testRuns)
      .where(eq(testRuns.projectId, projectId))
      .orderBy(desc(testRuns.createdAt), desc(testRuns.id))
      .all()
      .map(toRun);
  }

  get(runId: string): TestRun {
    const row = this.db.select().from(testRuns).where(eq(testRuns.id, runId)).get();
    if (row === undefined) throw new QevError('not_found', 'Run not found.');
    return toRun(row);
  }

  // Evidence -----------------------------------------------------------------------------------

  /** The project folder a run's evidence belongs in (`projects/<id>`). */
  projectDataDirOf(runId: string): { projectId: string; projectDataDir: string } {
    const row = this.db
      .select({ projectId: projects.id, projectDataDir: projects.dataDir })
      .from(testRuns)
      .innerJoin(projects, eq(projects.id, testRuns.projectId))
      .where(eq(testRuns.id, runId))
      .get();
    if (row === undefined) throw new QevError('not_found', 'Run not found.');
    return row;
  }

  recordEvidence(runId: string, items: readonly EvidenceRecordInput[]): Evidence[] {
    const { projectId } = this.projectDataDirOf(runId);
    if (items.length === 0) return [];
    return this.db.transaction((tx) =>
      items.map((item) =>
        toEvidence(
          tx
            .insert(evidence)
            .values({
              id: newId(this.now()),
              projectId,
              runId,
              testResultId: item.testResultId ?? null,
              stepResultId: item.stepResultId ?? null,
              kind: item.kind,
              storagePath: item.storagePath,
              sha256: item.sha256,
              sizeBytes: item.sizeBytes,
              mime: item.mime,
              redactionState: item.redactionState,
              retentionClass: item.retentionClass,
              label: item.label ?? null,
              createdAt: this.now(),
            })
            .returning()
            .get(),
        ),
      ),
    );
  }

  /** Oldest first, the order the engine produced it. */
  listEvidence(runId: string): Evidence[] {
    return this.db
      .select()
      .from(evidence)
      .where(eq(evidence.runId, runId))
      .orderBy(asc(evidence.createdAt), asc(evidence.id))
      .all()
      .map(toEvidence);
  }

  locateEvidence(evidenceId: string): EvidenceLocation {
    const row = this.db
      .select({
        evidenceId: evidence.id,
        kind: evidence.kind,
        mime: evidence.mime,
        projectDataDir: projects.dataDir,
        storagePath: evidence.storagePath,
      })
      .from(evidence)
      .innerJoin(projects, eq(projects.id, evidence.projectId))
      .where(eq(evidence.id, evidenceId))
      .get();
    if (row === undefined) throw new QevError('not_found', 'Evidence not found.');
    return row;
  }
}
