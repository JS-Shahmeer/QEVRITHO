import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

/** Inline error or success line under a form. */
export function FormMessage({ tone, children }: { tone: 'error' | 'ok'; children: ReactNode }) {
  return (
    <p
      role={tone === 'error' ? 'alert' : 'status'}
      className={cn(
        'rounded-control border px-3 py-2',
        tone === 'error'
          ? 'border-danger/30 bg-danger/10 text-danger'
          : 'border-success/30 bg-success/10 text-success',
      )}
    >
      {children}
    </p>
  );
}

/** One entry per line; blank lines dropped. */
export function lines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
}

/** `https://shop.example.com/path` → `https://shop.example.com`, or undefined if not a web URL. */
export function originOf(url: string): string | undefined {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.origin : undefined;
  } catch {
    return undefined;
  }
}

export const ENVIRONMENT_KINDS = [
  { value: 'staging', label: 'Staging' },
  { value: 'development', label: 'Development' },
  { value: 'production', label: 'Production' },
  { value: 'custom', label: 'Custom' },
] as const;

export type EnvironmentKindValue = (typeof ENVIRONMENT_KINDS)[number]['value'];

export const PROJECT_TYPES = [
  { value: 'website', label: 'Website' },
  { value: 'web_app', label: 'Web application' },
  { value: 'ecommerce', label: 'Online shop' },
] as const;

export type ProjectTypeValue = (typeof PROJECT_TYPES)[number]['value'];
