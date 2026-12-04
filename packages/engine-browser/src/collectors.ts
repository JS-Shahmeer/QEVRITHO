import type { Page } from 'playwright-core';

export interface CollectedIssue {
  type: 'console' | 'page_error' | 'request_failed' | 'http_error' | 'blocked' | 'dialog' | 'popup';
  message: string;
  url?: string;
  status?: number;
  level?: string;
}

const MAX_ISSUES = 200;
const MAX_TEXT = 500;

/**
 * Continuous collectors attached to every page (TESTING_ENGINE_ARCHITECTURE §5): console errors and
 * warnings, uncaught page errors, failed requests and HTTP responses ≥ 400. Each issue is streamed
 * as an event and kept until the next page model drains it ("since the last action").
 */
export class Collectors {
  #issues: CollectedIssue[] = [];
  #dropped = 0;

  constructor(private readonly onIssue: (issue: CollectedIssue) => void) {}

  attach(page: Page): void {
    page.on('console', (message) => {
      const level = message.type();
      if (level !== 'error' && level !== 'warning') return;
      const location = message.location();
      this.add({
        type: 'console',
        level,
        message: message.text(),
        ...(location.url === '' ? {} : { url: location.url }),
      });
    });
    page.on('pageerror', (error) => {
      this.add({ type: 'page_error', message: `${error.name}: ${error.message}` });
    });
    page.on('requestfailed', (request) => {
      const reason = request.failure()?.errorText ?? 'failed';
      // Our own scope blocks are reported as `blocked`, not as site failures.
      if (reason.includes('ERR_BLOCKED_BY_CLIENT')) return;
      this.add({
        type: 'request_failed',
        message: `${request.method()} ${reason}`,
        url: request.url(),
      });
    });
    page.on('response', (response) => {
      if (response.status() < 400) return;
      this.add({
        type: 'http_error',
        status: response.status(),
        message: `${response.request().method()} ${String(response.status())} ${response.statusText()}`,
        url: response.url(),
      });
    });
  }

  add(issue: CollectedIssue): void {
    const trimmed: CollectedIssue = {
      ...issue,
      message: issue.message.slice(0, MAX_TEXT),
      ...(issue.url === undefined ? {} : { url: issue.url.slice(0, 2048) }),
    };
    if (this.#issues.length >= MAX_ISSUES) this.#dropped += 1;
    else this.#issues.push(trimmed);
    this.onIssue(trimmed);
  }

  /** Issues since the last call, plus a note if some were dropped. */
  drain(): CollectedIssue[] {
    const out = this.#issues;
    if (this.#dropped > 0) {
      out.push({ type: 'console', message: `${String(this.#dropped)} more issues were not kept.` });
    }
    this.#issues = [];
    this.#dropped = 0;
    return out;
  }
}
