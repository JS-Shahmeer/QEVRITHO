import { z } from 'zod';
import { Confidence, Id, OracleLevel, Severity, Timestamp } from './common.js';

export const FindingCategory = z.enum([
  'functional',
  'ui',
  'console',
  'network',
  'navigation',
  'forms',
  'accessibility',
  'performance',
  'security',
  'content',
]);
export type FindingCategory = z.infer<typeof FindingCategory>;

export const FindingStatus = z.enum([
  'open',
  'triaged',
  'fixed',
  'verified',
  'wont_fix',
  'false_positive',
]);
export type FindingStatus = z.infer<typeof FindingStatus>;

export const EvidenceKind = z.enum([
  'screenshot',
  'video',
  'trace',
  'console_log',
  'network_log',
  'har',
  'dom_snapshot',
  'aria_snapshot',
  'engine_log',
  'scanner_output',
  'metric',
]);
export type EvidenceKind = z.infer<typeof EvidenceKind>;

export const RedactionState = z.enum(['redacted', 'not_needed', 'raw_never_exported']);
export type RedactionState = z.infer<typeof RedactionState>;

export const Evidence = z.object({
  id: Id,
  projectId: Id,
  runId: Id,
  testResultId: Id.optional(),
  stepResultId: Id.optional(),
  kind: EvidenceKind,
  /** Relative to the project data directory; never absolute, never containing `..`. */
  storagePath: z
    .string()
    .min(1)
    .refine(
      (p) => !p.startsWith('/') && !/^[a-zA-Z]:/.test(p) && !p.split(/[\\/]/).includes('..'),
      {
        error: 'storagePath must be relative and must not traverse upwards',
      },
    ),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  sizeBytes: z.number().int().nonnegative(),
  mime: z.string().min(1),
  redactionState: RedactionState,
  label: z.string().max(200).optional(),
  createdAt: Timestamp,
});
export type Evidence = z.infer<typeof Evidence>;

export const ReproStep = z.object({
  order: z.number().int().positive(),
  description: z.string().min(1).max(500),
});

export const Finding = z.object({
  id: Id,
  projectId: Id,
  /** Human-friendly key such as `QEV-0042`, sequential per project. */
  displayKey: z.string().regex(/^QEV-\d{4,}$/),
  fingerprint: z.string().min(8).max(128),
  title: z.string().min(1).max(200),
  category: FindingCategory,
  severity: Severity,
  confidence: Confidence,
  oracleLevel: OracleLevel,
  status: FindingStatus,
  description: z.string().max(5000),
  url: z.string().optional(),
  reproSteps: z.array(ReproStep),
  expected: z.string().max(2000).optional(),
  actual: z.string().max(2000).optional(),
  rootCause: z.string().max(5000).optional(),
  suggestedFix: z.string().max(5000).optional(),
  /** Every finding must be backed by at least one piece of engine-produced evidence. */
  evidenceIds: z.array(Id).min(1),
  firstSeenRunId: Id,
  lastSeenRunId: Id,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Finding = z.infer<typeof Finding>;

export function formatFindingKey(sequence: number): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new RangeError(`finding sequence must be a positive integer, got ${sequence}`);
  }
  return `QEV-${String(sequence).padStart(4, '0')}`;
}
