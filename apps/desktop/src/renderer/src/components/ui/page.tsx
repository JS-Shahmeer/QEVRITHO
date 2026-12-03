import type { ReactNode } from 'react';

/** Standard page frame: title, one-line purpose, optional actions, then content. */
export function Page({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-8 py-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description !== undefined && <p className="mt-1 text-muted">{description}</p>}
        </div>
        {actions}
      </header>
      {children}
    </div>
  );
}

/** A two-column key/value list for technical details (values in monospace). */
export function DetailList({
  items,
  testId,
}: {
  items: readonly (readonly [label: string, value: ReactNode, testId?: string])[];
  testId?: string;
}) {
  return (
    <dl
      className="grid grid-cols-[minmax(120px,max-content)_1fr] gap-x-6 gap-y-2"
      data-testid={testId}
    >
      {items.map(([label, value, id]) => (
        <div key={label} className="contents">
          <dt className="text-muted">{label}</dt>
          <dd className="font-mono text-[12px] break-all tabular-nums" data-testid={id}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
