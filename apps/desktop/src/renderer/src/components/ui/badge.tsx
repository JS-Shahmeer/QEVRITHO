import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export type Tone = 'neutral' | 'accent' | 'agent' | 'success' | 'warning' | 'danger';

const TONES: Record<Tone, string> = {
  neutral: 'text-muted border-border bg-surface-3',
  accent: 'text-accent border-accent/30 bg-accent-subtle',
  agent: 'text-agent border-agent/30 bg-agent/10',
  success: 'text-success border-success/30 bg-success/10',
  warning: 'text-warning border-warning/30 bg-warning/10',
  danger: 'text-danger border-danger/30 bg-danger/10',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A status dot with a text label (never color alone). */
export function StatusDot({
  tone,
  label,
  pulse = false,
}: {
  tone: Tone;
  label: string;
  pulse?: boolean;
}) {
  const color: Record<Tone, string> = {
    neutral: 'bg-faint',
    accent: 'bg-accent',
    agent: 'bg-agent',
    success: 'bg-success',
    warning: 'bg-warning',
    danger: 'bg-danger',
  };
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={cn('size-2 rounded-full', color[tone], pulse && 'animate-pulse')}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
