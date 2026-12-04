import type { EvidenceKind } from '@qevritho/contracts';

/**
 * Retention (ADR-004). Work package 11 only classifies evidence and computes what a policy would
 * remove; nothing is deleted automatically yet. Evidence linked to a finding is always kept.
 */
export const RETENTION_CLASSES = ['standard', 'large', 'diagnostic'] as const;
export type RetentionClass = (typeof RETENTION_CLASSES)[number];

export function retentionClassFor(kind: EvidenceKind): RetentionClass {
  switch (kind) {
    case 'video':
    case 'trace':
      return 'large';
    case 'console_log':
    case 'network_log':
    case 'har':
    case 'engine_log':
      return 'diagnostic';
    default:
      return 'standard';
  }
}

/** Days to keep each class; `null` keeps it forever. */
export type RetentionPolicy = Readonly<Record<RetentionClass, number | null>>;

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  standard: null,
  large: 30,
  diagnostic: 90,
};

export interface RetentionCandidate {
  id: string;
  retentionClass: string;
  createdAt: number;
  linkedToFinding: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** IDs of evidence the policy would remove at `now`. Unknown classes are kept. */
export function expiredEvidence(
  rows: readonly RetentionCandidate[],
  policy: RetentionPolicy,
  now: number,
): string[] {
  return rows
    .filter((row) => {
      if (row.linkedToFinding) return false;
      if (!(RETENTION_CLASSES as readonly string[]).includes(row.retentionClass)) return false;
      const days = policy[row.retentionClass as RetentionClass];
      return days !== null && now - row.createdAt > days * DAY_MS;
    })
    .map((row) => row.id);
}
