import { extname, isAbsolute, normalize, relative, resolve, sep } from 'node:path';
import { EVIDENCE_HOST, EVIDENCE_SCHEME } from '@qevritho/contracts';
import { APP_HOST, APP_SCHEME } from './security.js';

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

/** A `..` path segment, literal or percent-encoded, delimited by `/`, `\\` (or their encodings) or the end. */
const DOT_DOT_SEGMENT = /(?:^|[/\\]|%2f|%5c)(?:\.|%2e){2}(?:[/\\?#]|%2f|%5c|$)/i;

export function mimeTypeFor(filePath: string): string {
  return MIME_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

/**
 * Map an `app://qevritho/<path>` URL to a file inside `rootDir`, or null if the URL is foreign,
 * malformed, or would escape the root (path traversal, absolute paths, drive letters, UNC paths).
 */
export function resolveAppAssetPath(rootDir: string, requestUrl: string): string | null {
  // WHATWG URL parsing silently collapses `..` / `%2e%2e` segments, which would hide a traversal
  // attempt. The UI never requests such paths, so any dot-dot segment in the raw URL is rejected.
  if (DOT_DOT_SEGMENT.test(requestUrl)) return null;

  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }
  if (url.protocol !== `${APP_SCHEME}:` || url.host !== APP_HOST) return null;

  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const relativePart = pathname.replace(/^\/+/, '');
  if (
    isAbsolute(relativePart) ||
    /^[a-zA-Z]:/.test(relativePart) ||
    relativePart.startsWith('\\\\')
  ) {
    return null;
  }

  const root = resolve(rootDir);
  const candidate = resolve(root, normalize(relativePart));
  const rel = relative(root, candidate);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel) || rel.split(sep).includes('..')) {
    return null;
  }
  return candidate;
}

const EVIDENCE_URL = new RegExp(`^${EVIDENCE_SCHEME}://${EVIDENCE_HOST}/([0-9A-HJKMNP-TV-Z]{26})$`);

/**
 * The evidence id in a `qev-evidence://evidence/<id>` URL, or null. The raw URL must be exactly that
 * shape (no encoding, dot segments, query or fragment), so nothing from the URL is ever used as a
 * path: the core maps the id to a file through the database.
 */
export function parseEvidenceUrl(requestUrl: string): string | null {
  return EVIDENCE_URL.exec(requestUrl)?.[1] ?? null;
}

/** True if `filePath` is inside `<dataDir>/projects` (a second check on what the core returned). */
export function isInsideProjectsDir(dataDir: string, filePath: string): boolean {
  const root = resolve(dataDir, 'projects');
  const rel = relative(root, resolve(filePath));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel) && !rel.split(sep).includes('..');
}
