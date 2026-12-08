import { isTerminalRunState, type ReportFormat, type ReportRecord } from '@qevritho/contracts';
import {
  AgentRepository,
  FindingsRepository,
  ProjectsRepository,
  ReportsRepository,
  RunsRepository,
  type Db,
} from '@qevritho/database';
import { locateEvidence, resolveInside } from '@qevritho/evidence';
import {
  assertNoSecrets,
  buildRunReport,
  imagesToEmbed,
  redactReport,
  renderRunReportHtml,
  reportJson,
  type EmbeddedImage,
} from '@qevritho/reporting';
import { QevError, type QevLogger } from '@qevritho/shared';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { CoreHandlers } from './handler-types.js';
import type { InternalHandlers } from './vault-handlers.js';

const EXTENSION: Record<ReportFormat, string> = { html: 'html', pdf: 'pdf', json: 'json' };

/**
 * Run reports (work package 15). A report is built only from the database and the evidence store,
 * redacted with the secrets main passes for this one call, checked again for them, and written to
 * `<project folder>/reports/<runId>/`. Main turns the HTML into a PDF; the core stores that too.
 */
export function createReportHandlers(options: {
  db: Db;
  now: () => number;
  logger: QevLogger;
  dataDir: string | undefined;
}): {
  handlers: CoreHandlers;
  internal: Pick<InternalHandlers, 'reports.create' | 'reports.savePdf' | 'reports.locate'>;
} {
  const { db, now, logger } = options;
  const runs = new RunsRepository(db, now);
  const projects = new ProjectsRepository(db, now);
  const agent = new AgentRepository(db, now);
  const findings = new FindingsRepository(db, now);
  const reports = new ReportsRepository(db, now);

  const dataDir = (): string => {
    if (options.dataDir === undefined) {
      throw new QevError('unavailable', 'No data folder is configured.');
    }
    return options.dataDir;
  };

  /** `<project folder>/reports`, refusing a project folder outside the data folder. */
  const reportsRoot = (projectDataDir: string): string => {
    const projectDir = resolveInside(dataDir(), projectDataDir);
    if (projectDir === null) throw new QevError('internal', 'The project folder is not valid.');
    return resolve(projectDir, 'reports');
  };

  const finishedRun = (runId: string) => {
    const run = runs.get(runId);
    if (!isTerminalRunState(run.state)) {
      throw new QevError('validation', 'Reports are available once the run has finished.');
    }
    return run;
  };

  const write = async (
    runId: string,
    format: ReportFormat,
    content: string | Buffer,
  ): Promise<ReportRecord> => {
    const { projectId, projectDataDir } = runs.projectDataDirOf(runId);
    const id = reports.newId();
    const relative = `reports/${runId}/${id}.${EXTENSION[format]}`;
    const path = resolveInside(dirname(reportsRoot(projectDataDir)), relative);
    if (path === null) throw new QevError('internal', 'The report path is not valid.');
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content, { flag: 'wx' });
    const record = reports.record({ id, projectId, runId, format, path: relative });
    logger.info({ runId, reportId: id, format }, 'report: written');
    return record;
  };

  const images = async (
    runId: string,
    evidenceIds: readonly string[],
  ): Promise<Map<string, EmbeddedImage>> => {
    const out = new Map<string, EmbeddedImage>();
    for (const evidenceId of evidenceIds) {
      const location = runs.locateEvidence(evidenceId);
      const path = await locateEvidence(dataDir(), location.projectDataDir, location.storagePath);
      if (path === null) {
        logger.warn({ runId, evidenceId }, 'report: screenshot missing, left out');
        continue;
      }
      out.set(evidenceId, {
        mime: location.mime as EmbeddedImage['mime'],
        base64: (await readFile(path)).toString('base64'),
      });
    }
    return out;
  };

  const handlers: CoreHandlers = {
    'reports.list': ({ projectId, runId }) => {
      projects.get(projectId);
      return Promise.resolve(reports.list(projectId, runId));
    },
    // Exporting needs this environment's secrets for redaction, which only main can decrypt.
    'reports.export': () =>
      Promise.reject(new QevError('validation', 'Reports are exported through the app window.')),
  };

  const internal: Pick<InternalHandlers, 'reports.create' | 'reports.savePdf' | 'reports.locate'> =
    {
      'reports.create': async ({ runId, format, appVersion, knownSecrets }) => {
        const run = finishedRun(runId);
        const { project, environments } = projects.get(run.projectId);
        const environment = environments.find((env) => env.id === run.environmentId);
        if (environment === undefined) {
          throw new QevError('not_found', 'The run’s environment no longer exists.');
        }
        const report = redactReport(
          buildRunReport({
            appVersion,
            generatedAt: now(),
            project,
            environment,
            run,
            pages: agent.pagesOfRun(runId),
            plan: agent.planOf(runId),
            results: agent.listResults(runId),
            findings: findings.list(run.projectId, runId),
            evidence: runs.listEvidence(runId),
            actions: agent.listActions(runId),
          }),
          knownSecrets,
        );
        const content =
          format === 'json'
            ? reportJson(report)
            : renderRunReportHtml(report, await images(runId, imagesToEmbed(report)));
        assertNoSecrets(content, knownSecrets);
        return write(runId, format, content);
      },
      'reports.savePdf': async ({ runId, base64 }) => {
        finishedRun(runId);
        const pdf = Buffer.from(base64, 'base64');
        if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') {
          throw new QevError('validation', 'That is not a PDF file.');
        }
        return write(runId, 'pdf', pdf);
      },
      'reports.locate': async ({ reportId }) => {
        const { record, path: relative, projectDataDir } = reports.locate(reportId);
        const root = reportsRoot(projectDataDir);
        const path = resolveInside(dirname(root), relative);
        const info = path === null ? undefined : await lstat(path).catch(() => undefined);
        if (path === null || !path.startsWith(root + sep) || info?.isFile() !== true) {
          throw new QevError('not_found', 'Report file not found.');
        }
        return { path, format: record.format };
      },
    };

  return { handlers, internal };
}
