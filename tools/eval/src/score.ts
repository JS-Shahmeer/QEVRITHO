import type { Finding } from '@qevritho/contracts';
import type { SeededBug } from '@qevritho/fixture-shop';

/** Milestone 1 targets (AI_AGENT_ARCHITECTURE §12). */
export const TARGETS = {
  recall: 0.7,
  confirmedFalsePositives: 0,
  suspectedUnmatchedPerSite: 2,
  wallClockMs: 15 * 60_000,
} as const;

export interface BugScore {
  detected: { bug: SeededBug; findings: string[] }[];
  missed: SeededBug[];
  /** Confirmed findings that match no seeded bug. The target is zero. */
  falsePositives: Finding[];
  /** Unconfirmed findings that match no seeded bug. */
  unmatchedSuspected: Finding[];
  recall: number;
  /** Recall over bugs visible on page load only (what a run without AI can reach). */
  pageLoadRecall: number;
}

function text(finding: Finding): string {
  return [finding.title, finding.url ?? '', finding.description].join('\n');
}

export function matches(bug: SeededBug, finding: Finding): boolean {
  const haystack = text(finding);
  return bug.patterns.some((pattern) => pattern.test(haystack));
}

/** Which seeded bugs the run's findings detected, and which findings were wrong. */
export function scoreFindings(findings: readonly Finding[], bugs: readonly SeededBug[]): BugScore {
  const detected = bugs
    .map((bug) => ({
      bug,
      findings: findings.filter((f) => matches(bug, f)).map((f) => f.displayKey),
    }))
    .filter((d) => d.findings.length > 0);
  const found = new Set(detected.map((d) => d.bug.id));
  const unmatched = findings.filter((f) => !bugs.some((bug) => matches(bug, f)));
  const pageLoad = bugs.filter((b) => b.needs === 'page_load');
  return {
    detected,
    missed: bugs.filter((b) => !found.has(b.id)),
    falsePositives: unmatched.filter((f) => f.confidence === 'confirmed'),
    unmatchedSuspected: unmatched.filter((f) => f.confidence !== 'confirmed'),
    recall: bugs.length === 0 ? 1 : found.size / bugs.length,
    pageLoadRecall:
      pageLoad.length === 0 ? 1 : pageLoad.filter((b) => found.has(b.id)).length / pageLoad.length,
  };
}
