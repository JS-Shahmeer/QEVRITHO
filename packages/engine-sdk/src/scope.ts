import type { ScopePolicy } from './contract.js';

export type ScopeDecision = { allowed: true } | { allowed: false; reason: string };

/** Lower-cased, percent-decoded path without a trailing slash, so `/Admin/` and `/%61dmin` match `/admin`. */
function normalizePath(path: string): string {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // Malformed escapes: compare the raw path.
  }
  const lower = decoded.toLowerCase().replace(/\/{2,}/g, '/');
  return lower.length > 1 && lower.endsWith('/') ? lower.slice(0, -1) : lower;
}

/** True if `path` is `prefix` or below it (`/admin` covers `/admin/users`, not `/administrator`). */
export function isUnderPath(path: string, prefix: string): boolean {
  const p = normalizePath(path);
  const x = normalizePath(prefix);
  if (x === '/' || x === '') return true;
  return p === x || p.startsWith(`${x}/`);
}

/**
 * Decides whether the engine may visit a URL (SECURITY_ARCHITECTURE §5): http(s) only, an allowed
 * origin, and not under an excluded path. Engines check this themselves as defence in depth, even
 * though the agent also checks before asking.
 */
export function checkScope(url: string, scope: ScopePolicy): ScopeDecision {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { allowed: false, reason: 'not a valid URL' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: `${parsed.protocol} URLs are never visited` };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return { allowed: false, reason: 'URLs with embedded credentials are not allowed' };
  }
  if (!scope.allowedOrigins.includes(parsed.origin)) {
    return { allowed: false, reason: `${parsed.origin} is outside the authorized scope` };
  }
  const excluded = scope.excludedPaths.find((path) => isUnderPath(parsed.pathname, path));
  if (excluded !== undefined) {
    return { allowed: false, reason: `${excluded} is on the never-visit list` };
  }
  return { allowed: true };
}
