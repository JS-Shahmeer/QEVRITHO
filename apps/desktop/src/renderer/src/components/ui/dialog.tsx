import { Dialog as D } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export const Dialog = D.Root;

/** Modal surface: overlay, focus trap, Escape to close (Radix). A title is required for screen readers. */
export function DialogContent({
  title,
  description,
  hideTitle = false,
  className,
  children,
}: {
  title: string;
  description?: string;
  hideTitle?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-40 bg-black/50" />
      <D.Content
        className={cn(
          'fixed top-[10vh] left-1/2 z-50 max-h-[80vh] w-[min(560px,calc(100vw-32px))] -translate-x-1/2 overflow-y-auto',
          'rounded-dialog border border-border bg-surface-1 shadow-[var(--shadow-overlay)] focus:outline-none',
          className,
        )}
        {...(description === undefined ? { 'aria-describedby': undefined } : {})}
      >
        <D.Title className={hideTitle ? 'sr-only' : 'px-5 pt-4 text-base font-semibold'}>
          {title}
        </D.Title>
        {description !== undefined && (
          <D.Description className="px-5 pt-1 text-muted">{description}</D.Description>
        )}
        {children}
      </D.Content>
    </D.Portal>
  );
}
