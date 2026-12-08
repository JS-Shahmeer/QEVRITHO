import type { ActionNote, EvidenceLink, FindingDraft, RunStore, StepRecord } from '@qevritho/agent';
import type {
  Approval,
  Evidence,
  EvidenceDraft,
  EvidenceKind,
  PlanStatus,
  RiskClass,
  RunOutcome,
  RunState,
  RunUsage,
  ScenarioDocument,
  TestPlanDetail,
  TestResultStatus,
} from '@qevritho/contracts';
import {
  AgentRepository,
  ApprovalsRepository,
  FindingsRepository,
  RunsRepository,
  type Db,
} from '@qevritho/database';
import { newId, QevError, type Redactor } from '@qevritho/shared';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { EvidenceService } from './evidence-handlers.js';
import type { SafetyService } from './safety-handlers.js';

export interface DbRunStoreOptions {
  db: Db;
  now: () => number;
  runId: string;
  projectId: string;
  environmentId: string;
  /** Where the engine writes this run's files before they are ingested. */
  artifactsDir: string;
  evidence: EvidenceService;
  safety: SafetyService;
  /** Masks this run's secrets (and the usual token patterns) in text evidence. */
  redactor: Redactor;
  browser: string;
  viewport: string;
  emit: (topic: string, payload: unknown) => void;
}

/**
 * The agent's `RunStore` on the database (work package 13): every write is for this one run, every
 * change the UI shows is also sent as an event. `freeze()` turns every write into an error, so a run
 * interrupted by the app closing leaves its last saved state for recovery to find.
 */
export class DbRunStore implements RunStore {
  readonly #o: DbRunStoreOptions;
  readonly #runs: RunsRepository;
  readonly #agent: AgentRepository;
  readonly #findings: FindingsRepository;
  readonly #approvals: ApprovalsRepository;
  #frozen = false;

  constructor(options: DbRunStoreOptions) {
    this.#o = options;
    this.#runs = new RunsRepository(options.db, options.now);
    this.#agent = new AgentRepository(options.db, options.now);
    this.#findings = new FindingsRepository(options.db, options.now);
    this.#approvals = new ApprovalsRepository(options.db, options.now);
  }

  freeze(): void {
    this.#frozen = true;
  }

  #write(): void {
    if (this.#frozen) throw new QevError('unavailable', 'The app is closing.');
  }

  state(): RunState {
    return this.#runs.get(this.#o.runId).state;
  }

  transition(to: RunState, reason?: string): void {
    this.#write();
    const run = this.#runs.transition(this.#o.runId, to, reason);
    this.#o.emit('run.state', { runId: run.id, state: run.state, at: this.#o.now() });
  }

  saveCheckpoint(checkpoint: unknown): void {
    this.#write();
    this.#agent.saveCheckpoint(this.#o.runId, checkpoint);
  }

  setUsage(usage: RunUsage): void {
    this.#write();
    this.#runs.setUsage(this.#o.runId, usage);
  }

  setOutcome(outcome: RunOutcome, error?: string): void {
    this.#write();
    this.#runs.setOutcome(this.#o.runId, outcome, error);
  }

  action(note: ActionNote): void {
    this.#write();
    const record = this.#agent.recordAction(this.#o.runId, {
      ...note,
      ...(note.evidenceIds === undefined ? {} : { evidenceIds: note.evidenceIds }),
    });
    this.#o.emit('run.action', {
      runId: this.#o.runId,
      seq: record.seq,
      phase: record.phase,
      summary: record.summary.slice(0, 500),
      at: record.startedAt,
    });
  }

  async ingest(drafts: readonly EvidenceDraft[], link?: EvidenceLink): Promise<Evidence[]> {
    this.#write();
    return this.#o.evidence.ingest(
      this.#o.runId,
      this.#o.artifactsDir,
      drafts,
      this.#o.redactor,
      link ?? {},
    );
  }

  async saveText(
    kind: EvidenceKind,
    label: string,
    text: string,
    link?: EvidenceLink,
  ): Promise<Evidence> {
    this.#write();
    const dir = join(this.#o.artifactsDir, 'notes');
    await mkdir(dir, { recursive: true });
    const name = `${newId(this.#o.now())}.txt`;
    await writeFile(join(dir, name), text, 'utf8');
    const [stored] = await this.ingest(
      [{ kind, localPath: `notes/${name}`, mime: 'text/plain', label: label.slice(0, 200) }],
      link,
    );
    if (stored === undefined) throw new QevError('internal', 'The text was not stored.');
    return stored;
  }

  upsertPage(page: Parameters<RunStore['upsertPage']>[0]): string {
    this.#write();
    return this.#agent.upsertPage({
      ...page,
      projectId: this.#o.projectId,
      environmentId: this.#o.environmentId,
      runId: this.#o.runId,
    });
  }

  addEdge(fromPageId: string, toPageId: string, via: unknown): void {
    this.#write();
    this.#agent.addEdge(fromPageId, toPageId, via, this.#o.runId);
  }

  createPlan(summary: string, scenarios: readonly ScenarioDocument[]): TestPlanDetail {
    this.#write();
    return this.#agent.createPlan({
      runId: this.#o.runId,
      projectId: this.#o.projectId,
      summary,
      scenarios,
    });
  }

  setPlanStatus(planId: string, status: PlanStatus): void {
    this.#write();
    this.#agent.setPlanStatus(planId, status);
  }

  startResult(scenarioId: string, attempt: number): string {
    this.#write();
    return this.#agent.startResult({
      runId: this.#o.runId,
      scenarioId,
      attempt,
      browser: this.#o.browser,
      viewport: this.#o.viewport,
    });
  }

  recordStep(testResultId: string, step: StepRecord): string {
    this.#write();
    return this.#agent.recordStep(testResultId, step);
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
    this.#write();
    this.#agent.finishResult(testResultId, result);
  }

  recordFinding(draft: FindingDraft) {
    this.#write();
    const result = this.#findings.record({
      ...draft,
      projectId: this.#o.projectId,
      runId: this.#o.runId,
    });
    this.#o.emit('run.finding', { runId: this.#o.runId, finding: result.finding });
    return result;
  }

  requestApproval(input: {
    kind: Approval['kind'];
    risk: RiskClass;
    summary: string;
    reasons: readonly string[];
  }): Approval {
    this.#write();
    return this.#o.safety.requestApproval({ ...input, runId: this.#o.runId });
  }

  waitForDecision(
    approvalId: string,
    signal: AbortSignal,
  ): Promise<'approved' | 'rejected' | 'expired'> {
    return new Promise((resolve, reject) => {
      const settle = (status: Approval['status']): boolean => {
        if (status === 'pending') return false;
        cleanup();
        resolve(
          status === 'approved' ? 'approved' : status === 'rejected' ? 'rejected' : 'expired',
        );
        return true;
      };
      const onAbort = () => {
        cleanup();
        reject(new QevError('cancelled', 'Stopped while waiting for approval.'));
      };
      const unsubscribe = this.#o.safety.onDecided((approval) => {
        if (approval.id === approvalId) settle(approval.status);
      });
      const cleanup = () => {
        unsubscribe();
        signal.removeEventListener('abort', onAbort);
      };
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort);
      // Decided before we started listening (e.g. while the app was closed).
      settle(this.#approvals.get(approvalId).status);
    });
  }

  expirePendingApprovals(): void {
    this.#write();
    this.#approvals.expirePending(this.#o.runId);
  }
}
