import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { cn } from '../../lib/cn';

const control =
  'h-8 w-full rounded-control border border-border bg-surface-3 px-2.5 text-[13px] text-text placeholder:text-faint hover:border-border-strong focus:border-accent focus:outline-none';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(control, className)} {...props} />;
}

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(control, 'pr-7', className)} {...props}>
      {children}
    </select>
  );
}

/** A labelled control. The label wraps the control, so `getByLabel` and screen readers find it. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1.5 text-xs text-muted">
      <span>{label}</span>
      {children}
      {hint !== undefined && <span className="text-faint">{hint}</span>}
    </label>
  );
}

export function Textarea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        'min-h-20 w-full rounded-control border border-border bg-surface-3 px-2.5 py-1.5 font-mono text-[12px] text-text placeholder:text-faint hover:border-border-strong focus:border-accent focus:outline-none',
        className,
      )}
      {...props}
    />
  );
}

/** A checkbox with its label text; the whole row is clickable. */
export function Checkbox({
  label,
  className,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode }) {
  return (
    <label className={cn('flex cursor-pointer items-start gap-2.5 text-text', className)}>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--accent)]" {...props} />
      <span>{label}</span>
    </label>
  );
}
