import { RunReport } from '@qevritho/contracts';
import { QevError, Redactor } from '@qevritho/shared';

/** Most screenshots embedded in one HTML report (a few MB at most). */
export const MAX_EMBEDDED_IMAGES = 24;

const EMBEDDABLE = new Set(['image/png', 'image/jpeg', 'image/webp']);

/**
 * Masks secrets in every text of the report: token patterns always, and `knownSecrets` (the
 * environment's test login and the AI key) wherever they appear. Returns a validated copy.
 */
export function redactReport(report: RunReport, knownSecrets: readonly string[]): RunReport {
  const redactor = new Redactor();
  for (const secret of knownSecrets) redactor.addSecret(secret);
  return RunReport.parse(redactor.redact(report));
}

/**
 * Last check before a report is written: fails closed if any known secret is still in the output.
 * Uses the redactor's minimum length, so a value too short to mask never blocks a report.
 */
export function assertNoSecrets(output: string, knownSecrets: readonly string[]): void {
  for (const secret of knownSecrets) {
    if (secret.length >= 6 && output.includes(secret)) {
      throw new QevError('internal', 'The report still contained a secret, so it was not saved.');
    }
  }
}

export function reportJson(report: RunReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

/** Screenshots that back a finding, in report order, at most `MAX_EMBEDDED_IMAGES`. */
export function imagesToEmbed(report: RunReport): string[] {
  return report.evidence
    .filter((ev) => ev.kind === 'screenshot' && ev.findingIds.length > 0 && EMBEDDABLE.has(ev.mime))
    .slice(0, MAX_EMBEDDED_IMAGES)
    .map((ev) => ev.id);
}
