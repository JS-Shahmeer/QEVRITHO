import { z } from 'zod';
import { Timestamp } from './common.js';

/** What a first-run or Diagnostics check found. */
export const DiagnosticStatus = z.enum(['ok', 'warning', 'error']);
export type DiagnosticStatus = z.infer<typeof DiagnosticStatus>;

export const DiagnosticCheckId = z.enum(['browser', 'data_folder', 'disk_space', 'database']);
export type DiagnosticCheckId = z.infer<typeof DiagnosticCheckId>;

export const DiagnosticCheck = z.object({
  id: DiagnosticCheckId,
  status: DiagnosticStatus,
  title: z.string().max(100),
  /** What was found, in plain words. */
  detail: z.string().max(500),
  /** What to do about it, when it isn't ok. */
  remediation: z.string().max(1000).optional(),
});
export type DiagnosticCheck = z.infer<typeof DiagnosticCheck>;

export const DiagnosticsReport = z.object({
  checkedAt: Timestamp,
  /** Where projects, evidence and reports are kept (empty when data is in memory only). */
  dataDir: z.string().max(1000),
  checks: z.array(DiagnosticCheck),
});
export type DiagnosticsReport = z.infer<typeof DiagnosticsReport>;

/** Below this much free space a run may not be able to keep its evidence. */
export const LOW_DISK_BYTES = 2 * 1024 ** 3;
/** Below this much free space runs are likely to fail. */
export const CRITICAL_DISK_BYTES = 500 * 1024 ** 2;
