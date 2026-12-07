import { z } from 'zod';
import { Id, RiskClass, Timestamp } from './common.js';
import { RunState, StepStatus, TestResultStatus } from './run.js';
import { TestScenario } from './scenario.js';

/**
 * What the agent did during a run, as stored (AI_AGENT_ARCHITECTURE §3, DATABASE_SCHEMA §2.3–2.5).
 * The live agent screen and run history read these; nothing here is produced by the AI alone.
 */

export const AgentPhase = z.enum([
  'understand',
  'explore',
  'plan',
  'execute',
  'heal',
  'investigate',
  'report',
]);
export type AgentPhase = z.infer<typeof AgentPhase>;

export const AgentActionKind = z.enum([
  'llm_call',
  'engine_action',
  'policy_decision',
  'approval_request',
  'note',
]);
export type AgentActionKind = z.infer<typeof AgentActionKind>;

/** One line of a run's timeline. Inputs are stored redacted; typed values are never kept. */
export const AgentActionRecord = z.object({
  id: Id,
  runId: Id,
  seq: z.number().int().nonnegative(),
  phase: AgentPhase,
  kind: AgentActionKind,
  capability: z.string().optional(),
  summary: z.string(),
  status: z.string(),
  risk: RiskClass.optional(),
  evidenceIds: z.array(Id),
  startedAt: Timestamp,
  durationMs: z.number().int().nonnegative(),
});
export type AgentActionRecord = z.infer<typeof AgentActionRecord>;

export const RunStateTransition = z.object({
  from: RunState.optional(),
  to: RunState,
  reason: z.string().optional(),
  at: Timestamp,
});
export type RunStateTransition = z.infer<typeof RunStateTransition>;

export const PlanStatus = z.enum(['draft', 'approved', 'rejected', 'superseded']);
export type PlanStatus = z.infer<typeof PlanStatus>;

export const TestPlanDetail = z.object({
  id: Id,
  runId: Id,
  status: PlanStatus,
  summary: z.string(),
  createdAt: Timestamp,
  scenarios: z.array(TestScenario),
});
export type TestPlanDetail = z.infer<typeof TestPlanDetail>;

export const StepResultRecord = z.object({
  id: Id,
  stepIndex: z.number().int().nonnegative(),
  op: z.string(),
  targetDesc: z.string().optional(),
  status: StepStatus,
  expected: z.string().optional(),
  actual: z.string().optional(),
  error: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
});
export type StepResultRecord = z.infer<typeof StepResultRecord>;

export const TestResultRecord = z.object({
  id: Id,
  runId: Id,
  scenarioId: Id,
  scenarioTitle: z.string(),
  attempt: z.number().int().positive(),
  status: TestResultStatus,
  errorKind: z.string().optional(),
  healedSteps: z.number().int().nonnegative(),
  startedAt: Timestamp,
  durationMs: z.number().int().nonnegative(),
  summary: z.string().optional(),
  steps: z.array(StepResultRecord),
});
export type TestResultRecord = z.infer<typeof TestResultRecord>;

export const PageKind = z.enum([
  'home',
  'listing',
  'detail',
  'form',
  'auth',
  'cart',
  'checkout',
  'account',
  'search',
  'content',
  'error',
  'other',
]);
export type PageKind = z.infer<typeof PageKind>;

export const AppPage = z.object({
  id: Id,
  routePattern: z.string(),
  exampleUrl: z.string(),
  pageKind: PageKind,
  title: z.string().optional(),
  features: z.array(z.string()),
});
export type AppPage = z.infer<typeof AppPage>;
