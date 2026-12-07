import type { FindingCategory, Severity } from '@qevritho/contracts';
import { endpointOf, fingerprint, normalizeMessage, routePattern } from './routes.js';

/** A console or network problem the engine collected (see the browser engine's collectors). */
export interface PageIssue {
  type: string;
  message: string;
  url?: string;
  status?: number;
  level?: string;
}

/**
 * A level-1 (universal) oracle signal: something that is wrong on any website, whatever it is for.
 * These need no AI to judge them; the AI only helps describe them.
 */
export interface Signal {
  key: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description: string;
  /** What the engine reported, to recognise the same problem when reproducing. */
  match: { type: string; text: string };
}

export function parseIssues(value: unknown): PageIssue[] {
  if (!Array.isArray(value)) return [];
  const issues: PageIssue[] = [];
  for (const item of value as unknown[]) {
    if (item === null || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r['type'] !== 'string' || typeof r['message'] !== 'string') continue;
    issues.push({
      type: r['type'],
      message: r['message'],
      ...(typeof r['url'] === 'string' ? { url: r['url'] } : {}),
      ...(typeof r['status'] === 'number' ? { status: r['status'] } : {}),
      ...(typeof r['level'] === 'string' ? { level: r['level'] } : {}),
    });
  }
  return issues;
}

/** Requests the browser itself cancels (navigating away, a closed tab) are not defects. */
const BENIGN_FAILURE = /ERR_ABORTED|NS_BINDING_ABORTED|net::ERR_BLOCKED_BY_CLIENT/i;

function short(text: string, max = 120): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function pathOf(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname + u.search;
  } catch {
    return url;
  }
}

/** Turns the issues seen on a page into signals. Warnings, scope blocks and dialogs are not defects. */
export function signalsFrom(issues: readonly PageIssue[], pageUrl: string): Signal[] {
  const route = routePattern(pageUrl);
  const signals = new Map<string, Signal>();
  const add = (signal: Omit<Signal, 'key'>, keyParts: readonly string[]) => {
    const key = fingerprint(['signal', signal.category, route, ...keyParts]);
    if (!signals.has(key)) signals.set(key, { ...signal, key });
  };

  for (const issue of issues) {
    const message = normalizeMessage(issue.message);
    switch (issue.type) {
      case 'console': {
        if (issue.level !== undefined && issue.level !== 'error') break;
        add(
          {
            category: 'console',
            severity: 'low',
            title: `Console error on ${route}: ${short(issue.message, 80)}`,
            description: `The page wrote an error to the browser console: ${short(issue.message, 500)}`,
            match: { type: 'console', text: message },
          },
          ['console', message],
        );
        break;
      }
      case 'page_error':
        add(
          {
            category: 'functional',
            severity: 'medium',
            title: `Script error on ${route}: ${short(issue.message, 80)}`,
            description: `A script on the page threw an error that nothing caught: ${short(issue.message, 500)}`,
            match: { type: 'page_error', text: message },
          },
          ['page_error', message],
        );
        break;
      case 'http_error': {
        const status = issue.status ?? 0;
        const target = issue.url ?? pageUrl;
        const isPage = routePattern(target) === route && endpointOf(target) === endpointOf(pageUrl);
        const endpoint = endpointOf(target);
        if (status >= 500) {
          add(
            {
              category: 'network',
              severity: 'high',
              title: `Server error ${String(status)} from ${short(pathOf(target), 80)}`,
              description: `The server answered ${String(status)} for ${short(target, 300)}${isPage ? ' (the page itself)' : ''}.`,
              match: { type: 'http_error', text: `${String(status)} ${endpoint}` },
            },
            ['http', String(status), endpoint],
          );
        } else if (status >= 400) {
          add(
            isPage
              ? {
                  category: 'navigation',
                  severity: 'medium',
                  title: `Page not available (${String(status)}): ${short(pathOf(target), 80)}`,
                  description: `Opening ${short(target, 300)} gave HTTP ${String(status)}. A link in the site leads here.`,
                  match: { type: 'http_error', text: `${String(status)} ${endpoint}` },
                }
              : {
                  category: 'network',
                  severity: 'low',
                  title: `Request failed with ${String(status)}: ${short(pathOf(target), 80)}`,
                  description: `The page asked for ${short(target, 300)} and got HTTP ${String(status)}.`,
                  match: { type: 'http_error', text: `${String(status)} ${endpoint}` },
                },
            ['http', String(status), endpoint],
          );
        }
        break;
      }
      case 'request_failed': {
        if (BENIGN_FAILURE.test(issue.message)) break;
        const endpoint = endpointOf(issue.url ?? '');
        add(
          {
            category: 'network',
            severity: 'low',
            title: `Request could not complete: ${short(pathOf(issue.url ?? ''), 80)}`,
            description: `A request from the page failed: ${short(issue.message, 300)} (${short(issue.url ?? 'unknown address', 300)}).`,
            match: { type: 'request_failed', text: endpoint },
          },
          ['request_failed', endpoint],
        );
        break;
      }
      default:
        // `blocked` is the scope working; `dialog` and `popup` are behaviour, not defects.
        break;
    }
  }
  return [...signals.values()];
}

/** True when the issues seen again contain the same problem as `signal`. */
export function reappeared(signal: Signal, issues: readonly PageIssue[], pageUrl: string): boolean {
  return signalsFrom(issues, pageUrl).some((s) => s.key === signal.key);
}

/** The issue list as text, for evidence. */
export function issuesText(issues: readonly PageIssue[]): string {
  return issues
    .map((i) => {
      const where = i.url === undefined ? '' : ` ${i.url}`;
      const status = i.status === undefined ? '' : ` [${String(i.status)}]`;
      const level = i.level === undefined ? '' : ` (${i.level})`;
      return `${i.type}${level}${status}${where}\n  ${i.message}`;
    })
    .join('\n');
}
