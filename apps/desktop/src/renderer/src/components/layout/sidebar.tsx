import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { NavLink } from 'react-router';
import { cn } from '../../lib/cn';
import { NAV_ITEMS } from '../../nav';
import { useUiStore } from '../../stores/ui';
import { Tooltip } from '../ui/tooltip';

export function Sidebar() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-border bg-surface-1 transition-[width] duration-150 ease-out',
        collapsed ? 'w-14' : 'w-56',
      )}
      aria-label="Main navigation"
      data-collapsed={collapsed}
    >
      <div className="flex h-12 items-center gap-2 border-b border-border px-4">
        <span className="font-semibold tracking-[0.18em]" aria-label="QEVRITHO">
          {collapsed ? (
            'Q'
          ) : (
            <>
              QEVRI<span className="text-accent">THO</span>
            </>
          )}
        </span>
      </div>
      <nav className="flex flex-1 flex-col gap-0.5 p-2">
        {NAV_ITEMS.map(({ path, label, icon: Icon }) => {
          const link = (
            <NavLink
              key={path}
              to={path}
              end={path === '/'}
              aria-label={collapsed ? label : undefined}
              className={({ isActive }) =>
                cn(
                  'flex h-8 items-center gap-3 rounded-control px-2.5 transition-colors duration-150',
                  isActive
                    ? 'bg-accent-subtle text-text'
                    : 'text-muted hover:bg-surface-2 hover:text-text',
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={cn('size-4 shrink-0', isActive && 'text-accent')}
                    aria-hidden="true"
                  />
                  {!collapsed && <span className="truncate">{label}</span>}
                </>
              )}
            </NavLink>
          );
          return collapsed ? (
            <Tooltip key={path} content={label}>
              {link}
            </Tooltip>
          ) : (
            link
          );
        })}
      </nav>
      <div className="border-t border-border p-2">
        <button
          type="button"
          onClick={toggle}
          className="flex h-8 w-full items-center gap-3 rounded-control px-2.5 text-muted hover:bg-surface-2 hover:text-text"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          <ToggleIcon className="size-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
}
