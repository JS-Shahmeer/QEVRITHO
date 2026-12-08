import { z } from 'zod';
import { Id, RiskClass, Severity, Timestamp } from './common.js';
import { EvidenceKind, Finding, RedactionState } from './finding.js';
import { PageKind } from './agent.js';
import { EnvironmentKind } from './project.js';
import {
  RunBudget,
  RunMode,
  RunOutcome,
  RunState,
  RunUsage,
  StepStatus,
  TestResultStatus,
} from './run.js';
import { ScenarioPriority } from './scenario.js';

/**
 * A run report (roadmap work package 15). Built only from what the database holds, redacted, and
 * the same model is exported as JSON and rendered to HTML (and from the HTML, PDF).
 */

export const ReportFormat = z.enum(['html', 'pdf', 'json']);
export type ReportFormat = z.infer<typeof ReportFormat>;

/** A scenario's result as the report shows it; `not_run` when the plan had it but nothing ran. */
export const ReportScenarioStatus = z.union([TestResultStatus, z.literal('not_run')]);
export type ReportScenarioStatus = z.infer<typeof ReportScenarioStatus>;

export const ReportScenario = z.object({
  id: Id,
  title: z.string(),
  category: z.string(),
  priority: ScenarioPriority,
  risk: RiskClass,
  status: ReportScenarioStatus,
  attempts: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().optional(),
  summary: z.string().optional(),
  healedSteps: z.number().int().nonnegative(),
  steps: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      op: z.string(),
      target: z.string().optional(),
      status: StepStatus,
      expected: z.string().optional(),
      actual: z.string().optional(),
      error: z.string().optional(),
    }),
  ),
});
export type ReportScenario = z.infer<typeof ReportScenario>;

export const ReportEvidence = z.object({
  id: Id,
  kind: EvidenceKind,
  label: z.string().optional(),
  mime: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  sha256: z.string(),
  redactionState: RedactionState,
  /** Ids of the findings this evidence supports. */
  findingIds: z.array(Id),
});
export type ReportEvidence = z.infer<typeof ReportEvidence>;

export const RunReport = z.object({
  format: z.literal('qevritho.run-report'),
  version: z.literal(1),
  generatedAt: Timestamp,
  appVersion: z.string(),
  project: z.object({ id: Id, name: z.string(), description: z.string().optional() }),
  environment: z.object({
    id: Id,
    name: z.string(),
    kind: EnvironmentKind,
    baseUrl: z.string(),
    isProduction: z.boolean(),
  }),
  scope: z
    .object({
      allowedOrigins: z.array(z.string()),
      excludedPaths: z.array(z.string()),
      allowStateChanging: z.boolean(),
      allowSensitive: z.boolean(),
      allowDestructive: z.boolean(),
      attestedAt: Timestamp.optional(),
    })
    .nullable(),
  run: z.object({
    id: Id,
    mode: RunMode,
    state: RunState,
    outcome: RunOutcome.optional(),
    objective: z.string().optional(),
    error: z.string().optional(),
    createdAt: Timestamp,
    startedAt: Timestamp.optional(),
    endedAt: Timestamp.optional(),
    durationMs: z.number().int().nonnegative().optional(),
    budget: RunBudget,
    usage: RunUsage,
  }),
  summary: z.object({
    /** One plain sentence: what this run shows. */
    verdict: z.string(),
    findingsBySeverity: z.record(Severity, z.number().int().nonnegative()),
    scenariosPlanned: z.number().int().nonnegative(),
    scenariosByStatus: z.record(ReportScenarioStatus, z.number().int().nonnegative()),
    pagesExplored: z.number().int().nonnegative(),
  }),
  pages: z.array(
    z.object({
      routePattern: z.string(),
      exampleUrl: z.string(),
      pageKind: PageKind,
      title: z.string().optional(),
    }),
  ),
  scenarios: z.array(ReportScenario),
  findings: z.array(Finding),
  evidence: z.array(ReportEvidence),
  /** Actions the safety rules stopped, as the timeline recorded them. */
  blockedActions: z.array(z.object({ at: Timestamp, summary: z.string() })),
  /** What this run did not or could not check, in plain words. Never empty for an incomplete run. */
  limitations: z.array(z.string()),
});
export type RunReport = z.infer<typeof RunReport>;

/** A report file QEVRITHO generated and keeps in the project's folder. */
export const ReportRecord = z.object({
  id: Id,
  projectId: Id,
  runId: Id,
  format: ReportFormat,
  fileName: z.string(),
  createdAt: Timestamp,
});
export type ReportRecord = z.infer<typeof ReportRecord>;
