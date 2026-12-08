import { describe, expect, it } from 'vitest';
import { exportReport } from './report-export.js';

/** A stand-in core that records what main sends it. */
function fakeCore() {
  const sent: [string, Record<string, unknown>][] = [];
  const core = {
    request: (channel: string, payload: unknown): Promise<unknown> => {
      sent.push([channel, payload as Record<string, unknown>]);
      switch (channel) {
        case 'runs.get':
          return Promise.resolve({ id: 'run', environmentId: 'env' });
        case 'runs.secretsFor':
          return Promise.resolve({
            provider: { providerId: 'p', kind: 'anthropic', secretId: 'key' },
            login: { usernameSecretId: 'user', passwordSecretId: 'pass' },
          });
        case 'reports.create':
          return Promise.resolve({ id: 'html-report', format: 'html' });
        case 'reports.locate':
          return Promise.resolve({ path: '/data/projects/p/reports/run/html-report.html' });
        case 'reports.savePdf':
          return Promise.resolve({ id: 'pdf-report', format: 'pdf' });
        default:
          return Promise.reject(new Error(`unexpected ${channel}`));
      }
    },
  };
  return { core, sent };
}

const released: string[] = [];
const vault = {
  reveal: (secretId: string) =>
    Promise.resolve({
      value: { key: 'sk-ant-secret-key-123', user: 'qa@example.test', pass: 'Pass-Word-77' }[
        secretId
      ] as string,
      kind: 'target_password' as const,
      release: () => {
        released.push(secretId);
      },
    }),
};

describe('exportReport', () => {
  it('passes the AI key and test password (not the username) for redaction, then lets go', async () => {
    const { core, sent } = fakeCore();
    const record = await exportReport(
      { core, vault, appVersion: '1.0.0', printToPdf: () => Promise.reject(new Error('no')) },
      { runId: 'run', format: 'json' },
    );
    expect(record.id).toBe('html-report');
    const create = sent.find(([c]) => c === 'reports.create')?.[1];
    expect(create).toMatchObject({ format: 'json', appVersion: '1.0.0' });
    expect(create?.['knownSecrets']).toEqual(['sk-ant-secret-key-123', 'Pass-Word-77']);
    expect(released.sort()).toEqual(['key', 'pass', 'user']);
  });

  it('prints a PDF from a fresh HTML report and hands it to the core', async () => {
    const { core, sent } = fakeCore();
    const printed: string[] = [];
    const record = await exportReport(
      {
        core,
        vault,
        appVersion: '1.0.0',
        printToPdf: (path) => {
          printed.push(path);
          return Promise.resolve(Buffer.from('%PDF-1.7 test'));
        },
      },
      { runId: 'run', format: 'pdf' },
    );
    expect(record.id).toBe('pdf-report');
    expect(sent.find(([c]) => c === 'reports.create')?.[1]).toMatchObject({ format: 'html' });
    expect(printed).toEqual(['/data/projects/p/reports/run/html-report.html']);
    const saved = sent.find(([c]) => c === 'reports.savePdf')?.[1];
    expect(Buffer.from(String(saved?.['base64']), 'base64').toString()).toBe('%PDF-1.7 test');
  });
});
