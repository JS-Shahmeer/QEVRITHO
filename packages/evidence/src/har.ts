import { REDACTED, type Redactor } from '@qevritho/shared';

/** Headers that carry credentials. They are removed from HAR files, not just masked. */
const CREDENTIAL_HEADERS = new Set([
  'authorization',
  'proxy-authorization',
  'cookie',
  'set-cookie',
  'x-api-key',
  'x-auth-token',
  'x-csrf-token',
  'x-xsrf-token',
]);

interface HarHeader {
  name?: unknown;
  value?: unknown;
}

function cleanHeaders(headers: unknown): unknown {
  if (!Array.isArray(headers)) return headers;
  return headers.filter((header: HarHeader) => {
    const name = typeof header.name === 'string' ? header.name.toLowerCase() : '';
    return !CREDENTIAL_HEADERS.has(name);
  });
}

function cleanMessage(message: unknown): unknown {
  if (message === null || typeof message !== 'object') return message;
  const out: Record<string, unknown> = { ...(message as Record<string, unknown>) };
  if ('headers' in out) out['headers'] = cleanHeaders(out['headers']);
  if ('cookies' in out) out['cookies'] = [];
  return out;
}

/**
 * Removes cookies and credential headers from every request and response of a HAR document, then
 * masks known secrets and token patterns everywhere else (URLs, query strings, bodies).
 * Never mutates the input.
 */
export function redactHar(har: unknown, redactor: Redactor): unknown {
  if (har === null || typeof har !== 'object') return redactor.redact(har);
  const root = har as { log?: { entries?: unknown } };
  const entries = root.log?.entries;
  if (!Array.isArray(entries)) return redactor.redact(har);
  const cleaned = {
    ...root,
    log: {
      ...root.log,
      entries: entries.map((entry: unknown) => {
        if (entry === null || typeof entry !== 'object') return entry;
        const e = entry as Record<string, unknown>;
        return { ...e, request: cleanMessage(e['request']), response: cleanMessage(e['response']) };
      }),
    },
  };
  return redactor.redact(cleaned);
}

/** True if a HAR document still holds a cookie or a credential header (used by tests and checks). */
export function harHasCredentials(har: unknown): boolean {
  const entries = (har as { log?: { entries?: unknown } } | null)?.log?.entries;
  if (!Array.isArray(entries)) return false;
  return entries.some((entry: Record<string, unknown> | null) =>
    ['request', 'response'].some((side) => {
      const message = entry?.[side] as { headers?: unknown; cookies?: unknown } | undefined;
      const cookies = Array.isArray(message?.cookies) ? message.cookies.length : 0;
      const headers = Array.isArray(message?.headers) ? (message.headers as HarHeader[]) : [];
      return (
        cookies > 0 ||
        headers.some(
          (h) =>
            typeof h.name === 'string' &&
            CREDENTIAL_HEADERS.has(h.name.toLowerCase()) &&
            h.value !== REDACTED,
        )
      );
    }),
  );
}
