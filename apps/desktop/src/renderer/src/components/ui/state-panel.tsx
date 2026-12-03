import {
  AlertTriangle,
  CircleSlash,
  Construction,
  Inbox,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { IpcError } from '../../lib/ipc';
import { cn } from '../../lib/cn';

export type PanelState = 'empty' | 'loading' | 'error' | 'unavailable' | 'not-implemented';

const ICONS: Record<PanelState, LucideIcon> = {
  empty: Inbox,
  loading: LoaderCircle,
  error: AlertTriangle,
  unavailable: CircleSlash,
  'not-implemented': Construction,
};

const ICON_TONE: Record<PanelState, string> = {
  empty: 'text-faint',
  loading: 'text-accent animate-spin',
  error: 'text-danger',
  unavailable: 'text-warning',
  'not-implemented': 'text-muted',
};

/**
 * The honest states every view needs (DESIGN_SYSTEM §1.4, spec Rule 1): nothing yet, loading,
 * failed, unavailable here, or not built yet. A view never fakes data to avoid one of these.
 */
export function StatePanel({
  state,
  title,
  children,
  action,
  className,
}: {
  state: PanelState;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  const Icon = ICONS[state];
  return (
    <div
      role={state === 'error' ? 'alert' : 'status'}
      data-state={state}
      data-testid="state-panel"
      className={cn(
        'flex flex-col items-center gap-2 rounded-card border border-dashed border-border px-6 py-10 text-center',
        className,
      )}
    >
      <Icon className={cn('size-6', ICON_TONE[state])} aria-hidden="true" />
      <p className="text-sm font-medium">{title}</p>
      {children !== undefined && <div className="max-w-prose text-muted">{children}</div>}
      {action !== undefined && <div className="pt-2">{action}</div>}
    </div>
  );
}

/** Maps a failed query to the right panel: not built yet, unavailable, or an error. */
export function QueryErrorPanel({ error, what }: { error: Error; what: string }) {
  if (error instanceof IpcError && error.notImplemented) {
    return (
      <StatePanel state="not-implemented" title={`${what} aren't available yet`}>
        {error.message}
      </StatePanel>
    );
  }
  if (error instanceof IpcError && error.kind === 'unavailable') {
    return (
      <StatePanel state="unavailable" title={`${what} are unavailable right now`}>
        {error.message}
      </StatePanel>
    );
  }
  return (
    <StatePanel state="error" title={`Couldn't load ${what.toLowerCase()}`}>
      {error.message}
    </StatePanel>
  );
}
