import type { CoreHealth, IpcEventPayload } from '@qevritho/contracts';
import { create } from 'zustand';

export type CoreStatus = IpcEventPayload<'core.status'>['status'];

export interface CoreView {
  status: CoreStatus;
  health?: CoreHealth;
  /** Set once the core has crashed during this session; cleared when the user dismisses the notice. */
  recoveredFromCrash: boolean;
  error?: string;
}

interface CoreStore {
  core: CoreView;
  dismissCrashNotice: () => void;
}

export const useCoreStore = create<CoreStore>()((set) => ({
  core: { status: 'starting', recoveredFromCrash: false },
  dismissCrashNotice: () => {
    set((s) => ({ core: { ...s.core, recoveredFromCrash: false } }));
  },
}));

/**
 * Tracks the core service: its health snapshot, and its status as pushed by main's supervisor
 * (`core.status` events). A crash shows a notice until the user dismisses it, because work that was
 * running in the core at that moment was lost. Returns the unsubscribe function.
 */
export function startCoreStatusSync(): () => void {
  let cancelled = false;
  const update = (fn: (core: CoreView) => CoreView) => {
    useCoreStore.setState((s) => ({ core: fn(s.core) }));
  };
  const refresh = () => {
    void window.qevritho.invoke('core.health', {}).then((result) => {
      if (cancelled) return;
      update((previous) => {
        if (!result.ok) return { ...previous, error: result.error.message };
        const next: CoreView = { ...previous, status: 'ready', health: result.data };
        delete next.error;
        return next;
      });
    });
  };
  const unsubscribe = window.qevritho.subscribe('core.status', ({ status }) => {
    update((previous) => ({
      ...previous,
      status,
      recoveredFromCrash: previous.recoveredFromCrash || status === 'restarting',
    }));
    if (status === 'ready') refresh();
  });
  refresh();
  return () => {
    cancelled = true;
    unsubscribe();
  };
}
