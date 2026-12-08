import { DiagnosticsReport, type DetectionReport } from '@qevritho/contracts';
import { createLogger } from '@qevritho/shared';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { createDiagnosticsHandlers, type BrowserDetector } from './diagnostics-handlers.js';

const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});

const dirs: string[] = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const edge: DetectionReport = {
  engineId: 'browser',
  status: 'ok',
  version: '131.0.2903.70',
  path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  details: { browser: 'msedge' },
};

async function run(options: {
  detect?: BrowserDetector;
  free?: number;
  inMemory?: boolean;
}): Promise<DiagnosticsReport> {
  let dataDir: string | undefined;
  if (options.inMemory !== true) {
    dataDir = await mkdtemp(join(tmpdir(), 'qev-diag-'));
    dirs.push(dataDir);
  }
  const { handlers } = createDiagnosticsHandlers({
    now: () => 1_000,
    logger,
    dataDir,
    schemaVersion: 7,
    detectBrowser: options.detect ?? (() => Promise.resolve(edge)),
    freeBytes: () => Promise.resolve(options.free ?? 50 * 1024 ** 3),
  });
  const handler = handlers['diagnostics.run'];
  if (handler === undefined) throw new Error('missing handler');
  const report = DiagnosticsReport.parse(await handler({}));
  if (dataDir !== undefined) {
    // The write check leaves nothing behind.
    expect(await readdir(dataDir)).toEqual([]);
  }
  return report;
}

const byId = (report: DiagnosticsReport, id: string) => report.checks.find((c) => c.id === id);

describe('diagnostics.run', () => {
  it('reports every check as ok on a healthy machine', async () => {
    const report = await run({});
    expect(report.checks.map((c) => [c.id, c.status])).toEqual([
      ['browser', 'ok'],
      ['data_folder', 'ok'],
      ['disk_space', 'ok'],
      ['database', 'ok'],
    ]);
    expect(byId(report, 'browser')?.detail).toContain('Microsoft Edge 131.0.2903.70');
    expect(byId(report, 'disk_space')?.detail).toBe('50.0 GB free.');
    expect(byId(report, 'database')?.detail).toContain('schema version 7');
  });

  it('tells the user how to fix a missing browser', async () => {
    const report = await run({
      detect: () =>
        Promise.resolve({ engineId: 'browser', status: 'missing', details: {} } as DetectionReport),
    });
    expect(byId(report, 'browser')).toMatchObject({
      status: 'error',
      detail: 'No supported browser was found on this computer.',
      remediation: expect.stringContaining('Microsoft Edge') as unknown,
    });
  });

  it('reports a browser engine that fails to start without throwing', async () => {
    const report = await run({ detect: () => Promise.reject(new Error('spawn failed')) });
    expect(byId(report, 'browser')).toMatchObject({
      status: 'error',
      detail: 'The browser engine could not be started.',
    });
  });

  it('warns about low disk space and fails when it is critical', async () => {
    expect(byId(await run({ free: 1024 ** 3 }), 'disk_space')?.status).toBe('warning');
    expect(byId(await run({ free: 100 * 1024 ** 2 }), 'disk_space')).toMatchObject({
      status: 'error',
      detail: "Only 0.1 GB free on the data folder's disk.",
    });
  });

  it('warns when data is kept in memory only', async () => {
    const report = await run({ inMemory: true });
    expect(report.dataDir).toBe('');
    expect(byId(report, 'data_folder')?.status).toBe('warning');
  });
});
