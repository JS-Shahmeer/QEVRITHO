import type { ReportFormat, ReportRecord, TestRun } from '@qevritho/contracts';
import type { ProviderCore } from './provider-test.js';
import { withRunSecrets } from './run-start.js';
import type { SecretVault } from './secret-vault.js';

export interface ReportExportDeps {
  core: ProviderCore;
  vault: Pick<SecretVault, 'reveal'>;
  appVersion: string;
  /** Prints an HTML report file to PDF in a window that can't run scripts or reach the network. */
  printToPdf: (htmlPath: string) => Promise<Buffer>;
}

/**
 * `reports.export`. The core builds the report; main adds the values it alone can decrypt (the
 * environment's test password and the AI key) so the core can mask them and refuse a report that
 * still holds one. A PDF is printed here from a fresh HTML report and handed back to the core.
 */
export async function exportReport(
  deps: ReportExportDeps,
  request: { runId: string; format: ReportFormat },
): Promise<ReportRecord> {
  const { core } = deps;
  const run = (await core.request('runs.get', { runId: request.runId })) as TestRun;
  const html = await withRunSecrets(core, deps.vault, run.environmentId, async (secrets) => {
    const knownSecrets = [secrets.apiKey, secrets.login?.password].filter(
      (value): value is string => value !== undefined && value !== '',
    );
    return (await core.request(
      'reports.create',
      {
        runId: request.runId,
        format: request.format === 'json' ? 'json' : 'html',
        appVersion: deps.appVersion,
        knownSecrets,
      },
      { timeoutMs: 120_000 },
    )) as ReportRecord;
  });
  if (request.format !== 'pdf') return html;
  const { path } = (await core.request('reports.locate', { reportId: html.id })) as {
    path: string;
  };
  const pdf = await deps.printToPdf(path);
  return (await core.request(
    'reports.savePdf',
    { runId: request.runId, base64: pdf.toString('base64') },
    { timeoutMs: 120_000 },
  )) as ReportRecord;
}
