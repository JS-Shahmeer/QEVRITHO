import { CornerDownLeft } from 'lucide-react';
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { cn } from '../../lib/cn';
import { NAV_ITEMS } from '../../nav';
import { useUiStore } from '../../stores/ui';
import { Dialog, DialogContent } from '../ui/dialog';

/**
 * Ctrl+K palette. In Milestone 1 it only navigates between screens (a stub, per the roadmap);
 * actions such as "start run" join it as those features land.
 */
export function CommandPalette() {
  const open = useUiStore((s) => s.paletteOpen);
  const setOpen = useUiStore((s) => s.setPaletteOpen);
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(!useUiStore.getState().paletteOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [setOpen]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === '') return NAV_ITEMS;
    return NAV_ITEMS.filter((item) =>
      `${item.label} ${item.keywords ?? ''}`.toLowerCase().includes(q),
    );
  }, [query]);

  const close = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery('');
      setActive(0);
    }
  };

  const go = (path: string) => {
    void navigate(path);
    close(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, results.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === 'Enter') {
      const item = results[active];
      if (item !== undefined) go(item.path);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent title="Command palette" hideTitle>
        <input
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          placeholder="Go to…"
          aria-label="Search commands"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={
            results[active] === undefined ? undefined : `palette-${String(active)}`
          }
          className="h-12 w-full rounded-t-dialog border-b border-border bg-transparent px-5 text-sm focus:outline-none"
        />
        <ul id="palette-results" role="listbox" className="max-h-80 overflow-y-auto p-2">
          {results.length === 0 && (
            <li className="px-3 py-6 text-center text-muted">No matching screens.</li>
          )}
          {results.map((item, index) => (
            <li
              key={item.path}
              id={`palette-${String(index)}`}
              role="option"
              aria-selected={index === active}
              onMouseEnter={() => {
                setActive(index);
              }}
              onClick={() => {
                go(item.path);
              }}
              className={cn(
                'flex h-9 cursor-pointer items-center gap-3 rounded-control px-3',
                index === active ? 'bg-accent-subtle text-text' : 'text-muted',
              )}
            >
              <item.icon className="size-4" aria-hidden="true" />
              <span className="flex-1">{item.label}</span>
              {index === active && (
                <CornerDownLeft className="size-3.5 text-faint" aria-hidden="true" />
              )}
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
