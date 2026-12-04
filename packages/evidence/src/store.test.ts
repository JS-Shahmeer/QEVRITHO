import { REDACTED, Redactor } from '@qevritho/shared';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { harHasCredentials } from './har.js';
import { isSafeRelativePath, resolveInside } from './paths.js';
import { DEFAULT_RETENTION_POLICY, expiredEvidence, retentionClassFor } from './retention.js';
import { ingestEvidence, locateEvidence, readEvidenceText } from './store.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const TOKEN = 'abcDEF123456789secretTOKEN';

const har = {
  log: {
    version: '1.2',
    entries: [
      {
        request: {
          method: 'GET',
          url: `https://shop.example.com/api?access_token=${TOKEN}&q=shoes`,
          headers: [
            { name: 'Accept', value: 'application/json' },
            { name: 'Authorization', value: `Bearer ${TOKEN}` },
            { name: 'Cookie', value: 'sid=s3cr3tSESSION' },
          ],
          cookies: [{ name: 'sid', value: 's3cr3tSESSION' }],
        },
        response: {
          status: 200,
          headers: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Set-Cookie', value: 'sid=s3cr3tSESSION; HttpOnly' },
          ],
          cookies: [{ name: 'sid', value: 's3cr3tSESSION' }],
          content: { text: '{"ok":true}' },
        },
      },
    ],
  },
};

let dataDir: string;
let artifactsDir: string;
const projectDataDir = 'projects/01J0000000000000000000000A';

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'qev-evidence-data-'));
  artifactsDir = mkdtempSync(join(tmpdir(), 'qev-evidence-run-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(artifactsDir, { recursive: true, force: true });
});

function put(rel: string, content: string | Buffer): void {
  const path = join(artifactsDir, rel);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, content);
}

describe('path safety', () => {
  it.each([
    ['../outside.png'],
    ['a/../../outside.png'],
    ['..\\outside.png'],
    ['/etc/passwd'],
    ['C:\\Windows\\win.ini'],
    ['c:relative'],
    ['\\\\server\\share\\file'],
    ['bad\0name'],
    [''],
  ])('refuses %j', (path) => {
    expect(isSafeRelativePath(path)).toBe(false);
    expect(resolveInside(artifactsDir, path)).toBeNull();
  });

  it('accepts nested relative paths with either separator', () => {
    expect(resolveInside(artifactsDir, 'screenshots/home.png')).toBe(
      join(artifactsDir, 'screenshots', 'home.png'),
    );
    expect(resolveInside(artifactsDir, 'screenshots\\home.png')).toBe(
      join(artifactsDir, 'screenshots', 'home.png'),
    );
  });
});

describe('ingest', () => {
  it('stores files content-addressed and dedupes identical content', async () => {
    put('shots/a.png', PNG);
    put('shots/b.png', PNG);
    const stored = await ingestEvidence({
      dataDir,
      projectDataDir,
      artifactsDir,
      redactor: new Redactor(),
      drafts: [
        { kind: 'screenshot', localPath: 'shots/a.png', mime: 'image/png', label: 'home' },
        { kind: 'screenshot', localPath: 'shots/b.png', mime: 'image/png' },
      ],
    });
    expect(stored).toHaveLength(2);
    const [first, second] = stored;
    expect(first).toMatchObject({
      kind: 'screenshot',
      mime: 'image/png',
      redactionState: 'not_needed',
      retentionClass: 'standard',
      label: 'home',
      sizeBytes: PNG.length,
    });
    expect(first?.storagePath).toMatch(/^evidence\/[a-f0-9]{2}\/[a-f0-9]{64}\.png$/);
    expect(second?.storagePath).toBe(first?.storagePath);
    const located = await locateEvidence(dataDir, projectDataDir, first?.storagePath ?? '');
    expect(located).not.toBeNull();
    expect(readFileSync(located ?? '')).toEqual(PNG);
    // Sources are removed once stored.
    expect(existsSync(join(artifactsDir, 'shots', 'a.png'))).toBe(false);
  });

  it('strips cookies and credential headers from HAR files and masks tokens', async () => {
    put('network.har', JSON.stringify(har));
    const [stored] = await ingestEvidence({
      dataDir,
      projectDataDir,
      artifactsDir,
      redactor: new Redactor(),
      drafts: [{ kind: 'har', localPath: 'network.har', mime: 'application/json' }],
    });
    expect(stored).toMatchObject({ mime: 'application/har+json', redactionState: 'redacted' });
    const onDisk = readFileSync(
      (await locateEvidence(dataDir, projectDataDir, stored?.storagePath ?? '')) ?? '',
      'utf8',
    );
    expect(onDisk).not.toContain(TOKEN);
    expect(onDisk).not.toContain('s3cr3tSESSION');
    expect(onDisk).not.toMatch(/"(authorization|cookie|set-cookie)"/i);
    const parsed = JSON.parse(onDisk) as typeof har;
    expect(harHasCredentials(parsed)).toBe(false);
    expect(parsed.log.entries[0]?.request.headers).toEqual([
      { name: 'Accept', value: 'application/json' },
    ]);
    expect(parsed.log.entries[0]?.request.url).toContain('q=shoes');
    expect(harHasCredentials(har)).toBe(true);
  });

  it('redacts known secrets and token patterns in text evidence', async () => {
    const redactor = new Redactor();
    redactor.addSecret('hunter2-password');
    put('console.txt', `login ok for hunter2-password\nAuthorization: Bearer ${TOKEN}\n`);
    const [stored] = await ingestEvidence({
      dataDir,
      projectDataDir,
      artifactsDir,
      redactor,
      drafts: [{ kind: 'console_log', localPath: 'console.txt', mime: 'text/plain' }],
    });
    const path = await locateEvidence(dataDir, projectDataDir, stored?.storagePath ?? '');
    const { text } = await readEvidenceText(path ?? '', 1_000);
    expect(text).not.toContain('hunter2-password');
    expect(text).not.toContain(TOKEN);
    expect(text).toContain(REDACTED);
  });

  it('marks traces as never exportable', async () => {
    put('traces/run.zip', 'PK fake trace with Cookie: sid=1');
    const [stored] = await ingestEvidence({
      dataDir,
      projectDataDir,
      artifactsDir,
      redactor: new Redactor(),
      drafts: [{ kind: 'trace', localPath: 'traces/run.zip', mime: 'application/zip' }],
    });
    expect(stored).toMatchObject({
      redactionState: 'raw_never_exported',
      retentionClass: 'large',
      mime: 'application/zip',
    });
  });

  it('refuses drafts that point outside the run folder', async () => {
    writeFileSync(join(dataDir, 'secret.txt'), 'outside');
    for (const localPath of ['../secret.txt', join(dataDir, 'secret.txt'), 'a/../../x']) {
      await expect(
        ingestEvidence({
          dataDir,
          projectDataDir,
          artifactsDir,
          redactor: new Redactor(),
          drafts: [{ kind: 'console_log', localPath, mime: 'text/plain' }],
        }),
      ).rejects.toMatchObject({ kind: 'validation' });
    }
  });

  it.skipIf(process.platform === 'win32')('refuses symbolic links', async () => {
    writeFileSync(join(dataDir, 'secret.txt'), 'outside');
    symlinkSync(join(dataDir, 'secret.txt'), join(artifactsDir, 'link.txt'));
    await expect(
      ingestEvidence({
        dataDir,
        projectDataDir,
        artifactsDir,
        redactor: new Redactor(),
        drafts: [{ kind: 'console_log', localPath: 'link.txt', mime: 'text/plain' }],
      }),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('refuses an unsafe project folder', async () => {
    await expect(
      ingestEvidence({
        dataDir,
        projectDataDir: '../elsewhere',
        artifactsDir,
        redactor: new Redactor(),
        drafts: [],
      }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });
});

describe('locate', () => {
  it('refuses stored paths that escape the evidence folder', async () => {
    writeFileSync(join(dataDir, 'qevritho.db'), 'database');
    mkdirSync(join(dataDir, projectDataDir), { recursive: true });
    writeFileSync(join(dataDir, projectDataDir, 'other.txt'), 'not evidence');
    for (const storagePath of [
      '../../qevritho.db',
      'evidence/../../../qevritho.db',
      'evidence/../other.txt',
      'other.txt',
      '/etc/passwd',
      'evidence',
      'evidence/missing.png',
    ]) {
      expect(await locateEvidence(dataDir, projectDataDir, storagePath)).toBeNull();
    }
    expect(await locateEvidence(dataDir, '../outside', 'evidence/x.png')).toBeNull();
  });
});

describe('retention', () => {
  it('classifies evidence and keeps anything linked to a finding', () => {
    expect(retentionClassFor('video')).toBe('large');
    expect(retentionClassFor('har')).toBe('diagnostic');
    expect(retentionClassFor('screenshot')).toBe('standard');
    const day = 24 * 60 * 60 * 1000;
    const now = 100 * day;
    const rows = [
      {
        id: 'old-video',
        retentionClass: 'large',
        createdAt: now - 31 * day,
        linkedToFinding: false,
      },
      {
        id: 'new-video',
        retentionClass: 'large',
        createdAt: now - 5 * day,
        linkedToFinding: false,
      },
      { id: 'finding-video', retentionClass: 'large', createdAt: 0, linkedToFinding: true },
      { id: 'old-shot', retentionClass: 'standard', createdAt: 0, linkedToFinding: false },
      { id: 'old-log', retentionClass: 'diagnostic', createdAt: 0, linkedToFinding: false },
      { id: 'unknown', retentionClass: 'mystery', createdAt: 0, linkedToFinding: false },
    ];
    expect(expiredEvidence(rows, DEFAULT_RETENTION_POLICY, now)).toEqual(['old-video', 'old-log']);
  });
});
