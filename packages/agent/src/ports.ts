import type {
  AgentActionKind,
  AgentPhase,
  AgentRole,
  Approval,
  Confidence,
  EngineResult,
  Evidence,
  EvidenceDraft,
  EvidenceKind,
  Finding,
  FindingCategory,
  NormalizedContent,
  OracleLevel,
  PageKind,
  PlanStatus,
  RiskClass,
  RunOutcome,
  RunState,
  RunUsage,
  ScenarioDocument,
  Severity,
  StepStatus,
  TestPlanDetail,
  TestResultStatus,
} from '@qevritho/contracts';

/**
 * Everything the agent needs from the outside world, as interfaces (ADR-006/007): the agent never
 * knows the concrete engine, AI provider or database. `core-service` provides the implementations.
 */

export interface AgentEngineSession {
  /** Runs one engine capability. Tool failures come back as results, never as exceptions. */
  act(capability: string, input: unknown, signal: AbortSignal): Promise<EngineResult>;
  close(): Promise<void>;
}

export interface AgentEngine {
  /** A fresh browser session (its own cookies and storage). */
  open(signal: AbortSignal): Promise<AgentEngineSession>;
  readonly browser: string;
  readonly viewport: string;
}

export interface LlmQuestion {
  role: AgentRole;
  /** Short label stored with the call, e.g. `explore page`. */
  purpose: string;
  system: string;
  content: NormalizedContent[];
  /** JSON Schema of the answer. The answer is validated again by the agent. */
  schema: Record<string, unknown>;
  maxOutputTokens: number;
}

export interface LlmAnswer {
  value: unknown;
  usage: { inputTokens: number; outputTokens: number; costUsd: number };
}

export interface AgentLlm {
  /** Throws when the call fails or gives no structured answer; the agent falls back to rules. */
  ask(question: LlmQuestion, signal: AbortSignal): Promise<LlmAnswer>;
}

export interface ActionNote {
  phase: AgentPhase;
  kind: AgentActionKind;
  capability?: string;
  /** Redacted input: element descriptions and addresses only, never typed values. */
  input?: unknown;
  summary: string;
  status: string;
  risk?: RiskClass;
  evidenceIds?: readonly string[];
  startedAt: number;
  durationMs?: number;
}

export interface StepRecord {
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

export interface FindingDraft {
  testResultId?: string;
  fingerprint: string;
  title: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  oracleLevel: OracleLevel;
  description: string;
  url?: string;
  browser?: string;
  viewport?: string;
  reproSteps: readonly string[];
  expected?: string;
  actual?: string;
  rootCause?: string;
  suggestedFix?: string;
  evidenceIds: readonly string[];
}

export interface EvidenceLink {
  testResultId?: string;
  stepResultId?: string;
}

/** The run's storage, bound to one run. Implemented by core-service on the database. */
export interface RunStore {
  state(): RunState;
  /** Moves the run to a new state (refused if the lifecycle doesn't allow it) and tells the UI. */
  transition(to: RunState, reason?: string): void;
  saveCheckpoint(checkpoint: unknown): void;
  setUsage(usage: RunUsage): void;
  setOutcome(outcome: RunOutcome, error?: string): void;
  action(note: ActionNote): void;
  /** Moves engine output into the evidence store (redacted on the way). */
  ingest(drafts: readonly EvidenceDraft[], link?: EvidenceLink): Promise<Evidence[]>;
  /** Stores text the agent wrote (issue lists, summaries) as evidence, redacted. */
  saveText(kind: EvidenceKind, label: string, text: string, link?: EvidenceLink): Promise<Evidence>;
  upsertPage(page: {
    routePattern: string;
    exampleUrl: string;
    pageKind: PageKind;
    title?: string;
    features: readonly string[];
    forms: readonly unknown[];
  }): string;
  addEdge(fromPageId: string, toPageId: string, via: unknown): void;
  createPlan(summary: string, scenarios: readonly ScenarioDocument[]): TestPlanDetail;
  setPlanStatus(planId: string, status: PlanStatus): void;
  startResult(scenarioId: string, attempt: number): string;
  recordStep(testResultId: string, step: StepRecord): string;
  finishResult(
    testResultId: string,
    result: {
      status: TestResultStatus;
      summary?: string;
      errorKind?: string;
      healedSteps: number;
      durationMs: number;
    },
  ): void;
  /** Refused unless every cited evidence id belongs to this run. */
  recordFinding(draft: FindingDraft): { finding: Finding; created: boolean };
  requestApproval(input: {
    kind: Approval['kind'];
    risk: RiskClass;
    summary: string;
    reasons: readonly string[];
  }): Approval;
  /** Resolves when the user decides (or the request expires); rejects when `signal` aborts. */
  waitForDecision(
    approvalId: string,
    signal: AbortSignal,
  ): Promise<'approved' | 'rejected' | 'expired'>;
  expirePendingApprovals(): void;
}
