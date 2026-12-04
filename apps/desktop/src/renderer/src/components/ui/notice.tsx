import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** A short inline message; danger is announced as an alert, the rest as status. */
export function Notice({
  tone,
  children,
  testId,
}: {
  tone: 'success' | 'warning' | 'danger';
  children: ReactNode;
  testId?: string;
}) {
  const tones = {
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    danger: 'border-danger/30 bg-danger/10 text-danger',
  };
  return (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      data-testid={testId}
      className={cn('rounded-control border px-3 py-2', tones[tone])}
    >
      {children}
    </p>
  );
}
