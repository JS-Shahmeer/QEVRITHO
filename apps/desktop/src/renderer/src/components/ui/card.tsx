import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../lib/cn';

export function Card({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('rounded-card border border-border bg-surface-2', className)}
      {...props}
    />
  );
}

export function CardHeader({
  title,
  id,
  actions,
  icon,
}: {
  title: string;
  id?: string;
  actions?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
      <h2 id={id} className="flex items-center gap-2 text-sm font-semibold">
        {icon}
        {title}
      </h2>
      {actions}
    </header>
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('px-5 py-4', className)} {...props} />;
}
