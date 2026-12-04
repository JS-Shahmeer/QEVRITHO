import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  isInsideProjectsDir,
  mimeTypeFor,
  parseEvidenceUrl,
  resolveAppAssetPath,
} from './protocol.js';

const root = resolve('/qev/out/renderer');

describe('resolveAppAssetPath', () => {
  it('serves files inside the renderer root', () => {
    expect(resolveAppAssetPath(root, 'app://qevritho/index.html')).toBe(join(root, 'index.html'));
    expect(resolveAppAssetPath(root, 'app://qevritho/assets/index-abc.js')).toBe(
      join(root, 'assets', 'index-abc.js'),
    );
  });

  it('maps the root URL to index.html', () => {
    expect(resolveAppAssetPath(root, 'app://qevritho/')).toBe(join(root, 'index.html'));
  });

  it.each([
    'app://qevritho/../secrets.db',
    'app://qevritho/%2e%2e/%2e%2e/Windows/win.ini',
    'app://qevritho/assets/..%2F..%2F..%2Fetc%2Fpasswd',
    'app://qevritho/C:/Windows/win.ini',
    'app://qevritho/%5C%5Cserver%5Cshare%5Cfile',
    'app://qevritho/index.html%00.png',
    'app://other-host/index.html',
    'file:///etc/passwd',
    'not a url',
  ])('rejects %s', (url) => {
    expect(resolveAppAssetPath(root, url)).toBeNull();
  });
});

describe('mimeTypeFor', () => {
  it('maps known extensions and defaults to octet-stream', () => {
    expect(mimeTypeFor('a/index.html')).toBe('text/html; charset=utf-8');
    expect(mimeTypeFor('a/app.JS')).toBe('text/javascript; charset=utf-8');
    expect(mimeTypeFor('a/blob.bin')).toBe('application/octet-stream');
  });
});

const ID = '01JDZQ4Y5N8V6W7X8Y9Z0A1B2C';

describe('parseEvidenceUrl', () => {
  it('accepts a bare evidence id', () => {
    expect(parseEvidenceUrl(`qev-evidence://evidence/${ID}`)).toBe(ID);
  });

  it.each([
    `qev-evidence://evidence/../../qevritho.db`,
    `qev-evidence://evidence/${ID}/../../qevritho.db`,
    `qev-evidence://evidence/..%2F..%2Fqevritho.db`,
    `qev-evidence://evidence/%2e%2e/${ID}`,
    `qev-evidence://evidence/C:/Windows/win.ini`,
    `qev-evidence://evidence/${ID}?path=../../x`,
    `qev-evidence://evidence/${ID}#x`,
    `qev-evidence://user:pass@evidence/${ID}`,
    `qev-evidence://other/${ID}`,
    `qev-evidence://evidence/${ID.toLowerCase()}`,
    `qev-evidence://evidence/${ID}.png`,
    `app://qevritho/${ID}`,
    'file:///etc/passwd',
    'not a url',
  ])('rejects %s', (url) => {
    expect(parseEvidenceUrl(url)).toBeNull();
  });
});

describe('isInsideProjectsDir', () => {
  const dataDir = resolve('/qev/data');
  it('accepts files under projects/ only', () => {
    expect(isInsideProjectsDir(dataDir, join(dataDir, 'projects', 'p1', 'evidence', 'a.png'))).toBe(
      true,
    );
    expect(isInsideProjectsDir(dataDir, join(dataDir, 'qevritho.db'))).toBe(false);
    expect(isInsideProjectsDir(dataDir, join(dataDir, 'projects'))).toBe(false);
    expect(isInsideProjectsDir(dataDir, join(dataDir, 'projects', '..', 'qevritho.db'))).toBe(
      false,
    );
    expect(isInsideProjectsDir(dataDir, resolve('/etc/passwd'))).toBe(false);
  });
});
