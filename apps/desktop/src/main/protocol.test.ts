import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mimeTypeFor, resolveAppAssetPath } from './protocol.js';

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
