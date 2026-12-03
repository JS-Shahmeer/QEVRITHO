import { FolderKanban, Search } from 'lucide-react';
import { useCoreStore, type CoreStatus } from '../../stores/core';
import { useUiStore } from '../../stores/ui';
import { StatusDot, type Tone } from '../ui/badge';
import { Kbd } from '../ui/kbd';
import { Tooltip } from '../ui/tooltip';

const CORE_PILL: Record<CoreStatus, { tone: Tone; label: string }> = {
  starting: { tone: 'warning', label: 'Core starting' },
  ready: { tone: 'success', label: 'Core running' },
  restarting: { tone: 'warning', label: 'Core restarting' },
  failed: { tone: 'danger', label: 'Core stopped' },
};

export function TopBar() {
  const status = useCoreStore((s) => s.core.status);
  const openPalette = useUiStore((s) => s.setPaletteOpen);
  const pill = CORE_PILL[status];

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface-1 px-4">
      <Tooltip content="Projects arrive in work package 8" side="bottom">
        {/* Disabled buttons don't fire hover events, so the tooltip sits on a wrapper. */}
        <span tabIndex={0} className="rounded-control">
          <button
            type="button"
            disabled
            className="flex h-8 items-center gap-2 rounded-control border border-border bg-surface-2 px-3 text-muted disabled:cursor-not-allowed"
            aria-label="Project switcher (no projects yet)"
          >
            <FolderKanban className="size-4" aria-hidden="true" />
            No project
          </button>
        </span>
      </Tooltip>
      <div className="flex-1" />
      <span
        className="flex h-7 items-center rounded-full border border-border px-3 text-xs text-muted"
        data-testid="core-pill"
      >
        <StatusDot tone={pill.tone} label={pill.label} />
      </span>
      <button
        type="button"
        onClick={() => {
          openPalette(true);
        }}
        className="flex h-8 w-64 items-center gap-2 rounded-control border border-border bg-surface-2 px-3 text-faint hover:border-border-strong"
        aria-label="Open command palette"
      >
        <Search className="size-4" aria-hidden="true" />
        <span className="flex-1 text-left">Go to…</span>
        <Kbd>Ctrl K</Kbd>
      </button>
    </header>
  );
}
