import { ChevronsUpDown, FolderKanban, Plus, Search } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { useMatch, useNavigate } from 'react-router';
import { useProjects } from '../../lib/queries';
import { useCoreStore, type CoreStatus } from '../../stores/core';
import { useUiStore } from '../../stores/ui';
import { StatusDot, type Tone } from '../ui/badge';
import { Kbd } from '../ui/kbd';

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
      <ProjectSwitcher />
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

const menuItem =
  'flex h-8 cursor-pointer items-center gap-2 rounded-control px-2.5 text-muted outline-none data-[highlighted]:bg-surface-3 data-[highlighted]:text-text';

/** Jumps between projects; shows the one being viewed. */
function ProjectSwitcher() {
  const projects = useProjects();
  const navigate = useNavigate();
  const match = useMatch('/projects/:projectId');
  const current = projects.data?.find((p) => p.id === match?.params.projectId);
  const list = projects.data ?? [];

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className="flex h-8 max-w-64 items-center gap-2 rounded-control border border-border bg-surface-2 px-3 text-muted hover:border-border-strong hover:text-text"
          aria-label="Switch project"
        >
          <FolderKanban className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{current?.name ?? 'Projects'}</span>
          <ChevronsUpDown className="size-3.5 shrink-0" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="z-50 min-w-56 rounded-card border border-border bg-surface-1 p-1 shadow-[var(--shadow-overlay)]"
        >
          {list.length === 0 && (
            <p className="px-2.5 py-2 text-faint">
              {projects.isError ? projects.error.message : 'No projects yet.'}
            </p>
          )}
          {list.map((p) => (
            <DropdownMenu.Item
              key={p.id}
              className={menuItem}
              onSelect={() => {
                void navigate(`/projects/${p.id}`);
              }}
            >
              <span className="truncate">{p.name}</span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            className={menuItem}
            onSelect={() => {
              void navigate('/projects');
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            All projects
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
