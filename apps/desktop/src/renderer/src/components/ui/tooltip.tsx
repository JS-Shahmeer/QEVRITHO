import { Tooltip as T } from 'radix-ui';
import type { ReactNode } from 'react';

export function TooltipProvider({ children }: { children: ReactNode }) {
  return <T.Provider delayDuration={300}>{children}</T.Provider>;
}

/** A hover/focus hint. Never the only place information lives. */
export function Tooltip({
  content,
  side = 'right',
  children,
}: {
  content: ReactNode;
  side?: 'top' | 'right' | 'bottom' | 'left';
  children: ReactNode;
}) {
  return (
    <T.Root>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content
          side={side}
          sideOffset={6}
          className="z-50 rounded-control border border-border bg-surface-3 px-2 py-1 text-xs text-text shadow-[var(--shadow-overlay)]"
        >
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
