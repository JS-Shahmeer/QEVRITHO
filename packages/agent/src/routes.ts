import { createHash } from 'node:crypto';

/**
 * Addresses and fingerprints. Pages are grouped by route pattern (`/products/:id`), so the explorer
 * visits one example of each kind of page rather than every product, and the same problem on two
 * product pages is one finding.
 */

const ID_SEGMENT =
  /^(\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{16,}|[0-9A-HJKMNP-TV-Z]{26})$/i;

/** The URL without its fragment; undefined when it isn't an http(s) URL. */
export function normalizeUrl(raw: string, base?: string): string | undefined {
  try {
    const url = new URL(raw, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    url.hash = '';
    return url.href;
  } catch {
    return undefined;
  }
}

/** `/products/42?page=2` → `/products/:id`. Query strings are ignored. */
export function routePattern(raw: string): string {
  let path: string;
  try {
    path = new URL(raw).pathname;
  } catch {
    path = raw.split(/[?#]/)[0] ?? raw;
  }
  const segments = path
    .split('/')
    .filter((s) => s !== '')
    .map((s) => (ID_SEGMENT.test(s) ? ':id' : s.toLowerCase()));
  return `/${segments.join('/')}`;
}

/** The origin plus route pattern, for grouping requests to the same endpoint. */
export function endpointOf(raw: string): string {
  try {
    const url = new URL(raw);
    return `${url.origin}${routePattern(url.href)}`;
  } catch {
    return raw.slice(0, 200);
  }
}

/** Numbers, addresses and quoted values vary between sightings of the same problem. */
export function normalizeMessage(message: string): string {
  return message
    .replace(/https?:\/\/[^\s'")]+/g, (url) => endpointOf(url))
    .replace(/\d+/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
    .toLowerCase();
}

/** A stable 32-character fingerprint of the parts. */
export function fingerprint(parts: readonly string[]): string {
  return createHash('sha256').update(parts.join('␟')).digest('hex').slice(0, 32);
}

/** The base URL without a trailing slash, for `{{env.baseUrl}}`. */
export function trimBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}
