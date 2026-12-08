import type {
  Confidence,
  Finding,
  FindingCategory,
  FindingStatus,
  Severity,
} from '@qevritho/contracts';
import type { Tone } from '../../components/ui/badge';

export const SEVERITY_LABELS: Record<Severity, { label: string; tone: Tone }> = {
  critical: { label: 'Critical', tone: 'danger' },
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'neutral' },
  info: { label: 'Info', tone: 'neutral' },
};

export const FINDING_STATUS_LABELS: Record<FindingStatus, { label: string; tone: Tone }> = {
  open: { label: 'Open', tone: 'accent' },
  triaged: { label: 'Triaged', tone: 'accent' },
  fixed: { label: 'Fixed', tone: 'success' },
  verified: { label: 'Verified fixed', tone: 'success' },
  wont_fix: { label: "Won't fix", tone: 'neutral' },
  false_positive: { label: 'Not a bug', tone: 'neutral' },
};

export const CONFIDENCE_LABELS: Record<Confidence, string> = {
  confirmed: 'Confirmed (reproduced)',
  likely: 'Likely',
  suspected: 'Suspected',
};

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  functional: 'Functional',
  ui: 'Visual / UI',
  console: 'Console error',
  network: 'Network',
  navigation: 'Navigation',
  forms: 'Forms',
  accessibility: 'Accessibility',
  performance: 'Performance',
  security: 'Security',
  content: 'Content',
};

export const ORACLE_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: 'Universal rule',
  2: 'Heuristic',
  3: 'Your requirement',
  4: 'AI judgement',
};

export type StatusFilter = FindingStatus | 'all' | 'unresolved';

const UNRESOLVED = new Set<FindingStatus>(['open', 'triaged']);

export function filterFindings(findings: readonly Finding[], filter: StatusFilter): Finding[] {
  if (filter === 'all') return [...findings];
  if (filter === 'unresolved') return findings.filter((f) => UNRESOLVED.has(f.status));
  return findings.filter((f) => f.status === filter);
}
