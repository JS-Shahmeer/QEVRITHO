import {
  CRITICAL_DISK_BYTES,
  LOW_DISK_BYTES,
  type DetectionReport,
  type DiagnosticCheck,
  type DiagnosticsReport,
} from '@qevritho/contracts';
import { localHost, type WorkerLauncher } from '@qevritho/engine-sdk';
import type { QevLogger } from '@qevritho/shared';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, statfs, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CoreHandlers } from './handler-types.js';
import { startBrowserWorker, toolsDirFor } from './run-manager.js';

/** Finds and starts a browser the way a run does, in an engine worker. Tests pass a fake. */
export type BrowserDetector = () => Promise<DetectionReport>;

export interface DiagnosticsOptions {
  now: () => number;
  logger: QevLogger;
  dataDir: string | undefined;
  schemaVersion: number;
  launchWorker?: WorkerLauncher;
  detectBrowser?: BrowserDetector;
  /** Free bytes on the data folder's disk. Tests pass a fake. */
  freeBytes?: (path: string) => Promise<number>;
}

const BROWSER_NAMES: Record<string, string> = {
  msedge: 'Microsoft Edge',
  chrome: 'Google Chrome',
  chromium: 'Chromium',
  custom: 'Custom browser',
};

const BROWSER_REMEDIATION =
  'Install Microsoft Edge (part of Windows) or Google Chrome, then select Check again.';

async function defaultFreeBytes(path: string): Promise<number> {
  const stats = await statfs(path);
  return stats.bavail * stats.bsize;
}

function gigabytes(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

/** First-run and Diagnostics checks (work package 17). Each check reports; none throws. */
export function createDiagnosticsHandlers(options: DiagnosticsOptions): { handlers: CoreHandlers } {
  const { logger, dataDir } = options;

  const detectBrowser: BrowserDetector =
    options.detectBrowser ??
    (async () => {
      const toolsDir = toolsDirFor(dataDir);
      const host = await startBrowserWorker(
        {
          logger,
          toolsDir,
          ...(options.launchWorker === undefined ? {} : { launcher: options.launchWorker }),
        },
        { resolveSecret: () => Promise.reject(new Error('No secrets during diagnostics.')) },
      );
      try {
        return await host.detect(localHost(toolsDir));
      } finally {
        await host.shutdown(2_000).catch(() => undefined);
        await host.kill();
      }
    });

  const browserCheck = async (): Promise<DiagnosticCheck> => {
    try {
      const report = await detectBrowser();
      const kind = typeof report.details['browser'] === 'string' ? report.details['browser'] : '';
      const name = BROWSER_NAMES[kind] ?? 'A browser';
      if (report.status === 'ok') {
        return {
          id: 'browser',
          status: 'ok',
          title: 'Browser',
          detail: `${name}${report.version === undefined ? '' : ` ${report.version}`} starts and is ready for test runs.`,
        };
      }
      return {
        id: 'browser',
        status: 'error',
        title: 'Browser',
        detail:
          report.status === 'missing'
            ? 'No supported browser was found on this computer.'
            : `${name} was found but did not start.`,
        remediation: report.remediation ?? BROWSER_REMEDIATION,
      };
    } catch (error) {
      logger.warn({ err: error }, 'diagnostics: browser check failed');
      return {
        id: 'browser',
        status: 'error',
        title: 'Browser',
        detail: 'The browser engine could not be started.',
        remediation: 'Restart QEVRITHO. If this keeps happening, reinstall it.',
      };
    }
  };

  const dataFolderCheck = async (): Promise<DiagnosticCheck> => {
    if (dataDir === undefined) {
      return {
        id: 'data_folder',
        status: 'warning',
        title: 'Data folder',
        detail: 'Data is kept in memory only and is lost when the app closes.',
      };
    }
    const probe = join(dataDir, `.write-check-${randomUUID()}`);
    try {
      await mkdir(dataDir, { recursive: true });
      await writeFile(probe, 'ok', { flag: 'wx' });
      return {
        id: 'data_folder',
        status: 'ok',
        title: 'Data folder',
        detail: 'Projects, evidence and reports can be saved.',
      };
    } catch {
      return {
        id: 'data_folder',
        status: 'error',
        title: 'Data folder',
        detail: 'QEVRITHO cannot save files in its data folder.',
        remediation:
          'Check that the folder exists and that your Windows account can write to it, and that no security tool is blocking it.',
      };
    } finally {
      await rm(probe, { force: true }).catch(() => undefined);
    }
  };

  const diskCheck = async (): Promise<DiagnosticCheck> => {
    if (dataDir === undefined) {
      return {
        id: 'disk_space',
        status: 'ok',
        title: 'Disk space',
        detail: 'Not checked: nothing is saved to disk.',
      };
    }
    try {
      const free = await (options.freeBytes ?? defaultFreeBytes)(dataDir);
      if (free < CRITICAL_DISK_BYTES) {
        return {
          id: 'disk_space',
          status: 'error',
          title: 'Disk space',
          detail: `Only ${gigabytes(free)} free on the data folder's disk.`,
          remediation: 'Free up at least 2 GB. Runs save screenshots, traces and reports.',
        };
      }
      if (free < LOW_DISK_BYTES) {
        return {
          id: 'disk_space',
          status: 'warning',
          title: 'Disk space',
          detail: `${gigabytes(free)} free on the data folder's disk.`,
          remediation: 'Free up some space: runs save screenshots, traces and reports.',
        };
      }
      return {
        id: 'disk_space',
        status: 'ok',
        title: 'Disk space',
        detail: `${gigabytes(free)} free.`,
      };
    } catch {
      return {
        id: 'disk_space',
        status: 'warning',
        title: 'Disk space',
        detail: 'Free space could not be measured.',
      };
    }
  };

  return {
    handlers: {
      'diagnostics.run': async (): Promise<DiagnosticsReport> => {
        const [browser, folder, disk] = await Promise.all([
          browserCheck(),
          dataFolderCheck(),
          diskCheck(),
        ]);
        return {
          checkedAt: options.now(),
          dataDir: dataDir ?? '',
          checks: [
            browser,
            folder,
            disk,
            {
              id: 'database',
              status: 'ok',
              title: 'Database',
              detail: `Open, schema version ${String(options.schemaVersion)}.`,
            },
          ],
        };
      },
    },
  };
}
