import type { RunOutcome, RunState } from '@qevritho/contracts';
import type { Tone } from '../../components/ui/badge';

export const RUN_STATE_LABELS: Record<RunState, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'neutral' },
  initializing: { label: 'Starting', tone: 'agent' },
  exploring: { label: 'Exploring', tone: 'agent' },
  planning: { label: 'Planning', tone: 'agent' },
  awaiting_approval: { label: 'Waiting for approval', tone: 'warning' },
  running: { label: 'Running', tone: 'agent' },
  investigating: { label: 'Investigating', tone: 'agent' },
  reporting: { label: 'Reporting', tone: 'agent' },
  paused: { label: 'Paused', tone: 'warning' },
  completed: { label: 'Completed', tone: 'neutral' },
  failed: { label: 'Failed', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const RUN_OUTCOME_LABELS: Record<RunOutcome, { label: string; tone: Tone }> = {
  passed: { label: 'Passed', tone: 'success' },
  issues_found: { label: 'Issues found', tone: 'warning' },
  incomplete: { label: 'Incomplete', tone: 'neutral' },
  error: { label: 'Error', tone: 'danger' },
};

export const dateTime = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
