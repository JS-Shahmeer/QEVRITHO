import { z } from 'zod';
import { Id, Timestamp } from './common.js';

export const RunMode = z.enum(['autonomous', 'guided', 'manual', 'replay', 'scheduled']);
export type RunMode = z.infer<typeof RunMode>;

/** Lifecycle state (AI_AGENT_ARCHITECTURE §3). Separate from the outcome. */
export const RunState = z.enum([
  'queued',
  'initializing',
  'exploring',
  'planning',
  'awaiting_approval',
  'running',
  'investigating',
  'reporting',
  'paused',
  'completed',
  'failed',
  'cancelled',
]);
export type RunState = z.infer<typeof RunState>;

/** Final verdict, set once the run is terminal. A run that found bugs is "issues_found", not "failed". */
export const RunOutcome = z.enum(['passed', 'issues_found', 'incomplete', 'error']);
export type RunOutcome = z.infer<typeof RunOutcome>;

export const TERMINAL_RUN_STATES: readonly RunState[] = ['completed', 'failed', 'cancelled'];

/** States from which a run can be paused, and to which it may resume. */
export const PAUSABLE_RUN_STATES: readonly RunState[] = ['exploring', 'running', 'investigating'];

const ACTIVE_STATES: readonly RunState[] = [
  'initializing',
  'exploring',
  'planning',
  'awaiting_approval',
  'running',
  'investigating',
  'reporting',
  'paused',
];

/** Allowed lifecycle transitions. Anything not listed is rejected. */
export const RUN_TRANSITIONS: Readonly<Record<RunState, readonly RunState[]>> = {
  queued: ['initializing', 'cancelled'],
  initializing: ['exploring', 'failed', 'cancelled'],
  exploring: ['planning', 'reporting', 'paused', 'failed', 'cancelled'],
  planning: ['awaiting_approval', 'running', 'reporting', 'failed', 'cancelled'],
  awaiting_approval: ['running', 'reporting', 'cancelled'],
  running: ['investigating', 'reporting', 'awaiting_approval', 'paused', 'failed', 'cancelled'],
  investigating: ['reporting', 'paused', 'failed', 'cancelled'],
  reporting: ['completed', 'failed'],
  paused: [...PAUSABLE_RUN_STATES, 'reporting', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionRun(from: RunState, to: RunState): boolean {
  return RUN_TRANSITIONS[from].includes(to);
}

export function isTerminalRunState(state: RunState): boolean {
  return TERMINAL_RUN_STATES.includes(state);
}

export function isActiveRunState(state: RunState): boolean {
  return ACTIVE_STATES.includes(state);
}

/** Per-run limits, all enforced by the orchestrator (AI_AGENT_ARCHITECTURE §7). */
export const RunBudget = z.object({
  maxLlmCalls: z.number().int().positive().max(5000).default(300),
  maxInputTokens: z.number().int().positive().default(4_000_000),
  maxOutputTokens: z.number().int().positive().default(400_000),
  maxCostUsd: z.number().positive().max(1000).default(10),
  maxWallClockMinutes: z
    .number()
    .int()
    .positive()
    .max(24 * 60)
    .default(45),
  maxPages: z.number().int().positive().max(5000).default(60),
  maxActions: z.number().int().positive().max(20000).default(800),
});
export type RunBudget = z.infer<typeof RunBudget>;

export const RunUsage = z.object({
  llmCalls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  pages: z.number().int().nonnegative(),
  actions: z.number().int().nonnegative(),
});
export type RunUsage = z.infer<typeof RunUsage>;

export const EMPTY_RUN_USAGE: RunUsage = {
  llmCalls: 0,
  inputTokens: 0,
  outputTokens: 0,
  costUsd: 0,
  pages: 0,
  actions: 0,
};

export type BudgetLimit =
  'llmCalls' | 'inputTokens' | 'outputTokens' | 'costUsd' | 'pages' | 'actions';

/** Returns the first exhausted limit, or undefined if the run is within budget. Wall-clock is checked separately. */
export function exhaustedBudgetLimit(usage: RunUsage, budget: RunBudget): BudgetLimit | undefined {
  if (usage.llmCalls >= budget.maxLlmCalls) return 'llmCalls';
  if (usage.inputTokens >= budget.maxInputTokens) return 'inputTokens';
  if (usage.outputTokens >= budget.maxOutputTokens) return 'outputTokens';
  if (usage.costUsd >= budget.maxCostUsd) return 'costUsd';
  if (usage.pages >= budget.maxPages) return 'pages';
  if (usage.actions >= budget.maxActions) return 'actions';
  return undefined;
}

export const TestRun = z.object({
  id: Id,
  projectId: Id,
  environmentId: Id,
  mode: RunMode,
  state: RunState,
  outcome: RunOutcome.optional(),
  objective: z.string().max(2000).optional(),
  budget: RunBudget,
  usage: RunUsage,
  parentRunId: Id.optional(),
  /** Why the run itself broke (outcome `error`), in plain words. */
  error: z.string().max(2000).optional(),
  createdAt: Timestamp,
  startedAt: Timestamp.optional(),
  endedAt: Timestamp.optional(),
});
export type TestRun = z.infer<typeof TestRun>;

export const RunStartInput = z.object({
  projectId: Id,
  environmentId: Id,
  mode: RunMode.extract(['autonomous', 'guided', 'replay']),
  objective: z.string().trim().max(2000).optional(),
  budget: RunBudget.partial().optional(),
});
export type RunStartInput = z.infer<typeof RunStartInput>;

export const RunControlAction = z.enum(['pause', 'resume', 'stop']);
export type RunControlAction = z.infer<typeof RunControlAction>;

export const TestResultStatus = z.enum([
  'passed',
  'failed',
  'blocked',
  'skipped',
  'error',
  'unsupported',
  'cancelled',
]);
export type TestResultStatus = z.infer<typeof TestResultStatus>;

export const StepStatus = z.enum(['passed', 'failed', 'healed', 'skipped', 'error']);
export type StepStatus = z.infer<typeof StepStatus>;
