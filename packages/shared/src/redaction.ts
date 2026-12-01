/**
 * Central redaction (SECURITY_ARCHITECTURE §4.2).
 *
 * Applied to log records, agent action records, LLM call records, evidence text, reports and
 * diagnostic exports. Three layers:
 *  1. Sensitive KEYS: any property whose name looks like a credential is replaced wholesale.
 *  2. Known VALUES: secrets registered for the current process/run are replaced wherever they appear.
 *  3. PATTERNS: well-known token formats (API keys, bearer tokens, JWTs, private keys, cookies).
 */

export const REDACTED = '[REDACTED]';

const SENSITIVE_KEY =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|api[-_]?key|apikey|access[-_]?token|refresh[-_]?token|id[-_]?token|token|secret|client[-_]?secret|password|passwd|pwd|passphrase|private[-_]?key|session|sessionid|session[-_]?token|credentials?)$/i;

interface Pattern {
  name: string;
  regex: RegExp;
  /** Replace only this capture group (1-based); otherwise the whole match. */
  group?: number;
}

const PATTERNS: readonly Pattern[] = [
  {
    name: 'private-key',
    regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  },
  { name: 'anthropic-key', regex: /sk-ant-[A-Za-z0-9_-]{10,}/g },
  { name: 'openai-key', regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g },
  { name: 'google-key', regex: /\bAIza[0-9A-Za-z_-]{30,}/g },
  { name: 'github-token', regex: /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}/g },
  { name: 'aws-access-key', regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'jwt', regex: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
  { name: 'bearer', regex: /\b((?:Bearer|Basic)\s+)([A-Za-z0-9._~+/=-]{8,})/gi, group: 2 },
  {
    name: 'credential-param',
    regex:
      /([?&;\s"']?(?:access_token|refresh_token|id_token|token|api_key|apikey|key|password|passwd|secret|session|sessionid|sid|auth)=)([^&\s"';]+)/gi,
    group: 2,
  },
  { name: 'cookie-header', regex: /\b((?:set-)?cookie:\s*)([^\r\n]+)/gi, group: 2 },
];

/** Values shorter than this are not registered as known secrets (too likely to collide with text). */
const MIN_KNOWN_SECRET_LENGTH = 6;
const MAX_DEPTH = 20;

export class Redactor {
  private readonly knownSecrets = new Set<string>();

  /** Register a secret value so it is masked wherever it appears. Returns a function that unregisters it. */
  addSecret(value: string): () => void {
    if (value.length < MIN_KNOWN_SECRET_LENGTH) {
      return () => undefined;
    }
    this.knownSecrets.add(value);
    return () => {
      this.knownSecrets.delete(value);
    };
  }

  get knownSecretCount(): number {
    return this.knownSecrets.size;
  }

  isSensitiveKey(key: string): boolean {
    return SENSITIVE_KEY.test(key);
  }

  redactString(input: string): string {
    let output = input;
    // Longest first so a secret containing another secret is fully masked.
    const known = [...this.knownSecrets].sort((a, b) => b.length - a.length);
    for (const secret of known) {
      if (output.includes(secret)) output = output.split(secret).join(REDACTED);
    }
    for (const pattern of PATTERNS) {
      pattern.regex.lastIndex = 0;
      output = output.replace(pattern.regex, (_match: string, ...groups: unknown[]) => {
        if (pattern.group === undefined) return REDACTED;
        const prefix = groups
          .slice(0, pattern.group - 1)
          .filter((g) => typeof g === 'string')
          .join('');
        return `${prefix}${REDACTED}`;
      });
    }
    return output;
  }

  /** Deep-copy `value` with sensitive keys, known secrets and token patterns masked. Never mutates input. */
  redact<T>(value: T): T {
    return this.redactValue(value, 0, new WeakSet()) as T;
  }

  private redactValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
    if (typeof value === 'string') return this.redactString(value);
    if (value === null || typeof value !== 'object') return value;
    if (depth >= MAX_DEPTH) return '[TRUNCATED]';
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);

    if (value instanceof Error) {
      const out: Record<string, unknown> = {
        type: value.name,
        message: this.redactString(value.message),
      };
      if (value.stack !== undefined) out['stack'] = this.redactString(value.stack);
      for (const [key, inner] of Object.entries(value)) {
        out[key] = this.isSensitiveKey(key) ? REDACTED : this.redactValue(inner, depth + 1, seen);
      }
      return out;
    }
    if (Array.isArray(value)) {
      return value.map((item) => this.redactValue(item, depth + 1, seen));
    }
    if (value instanceof Date) return value;
    if (value instanceof Map) {
      return new Map(
        [...value.entries()].map(([k, v]) => [
          k,
          typeof k === 'string' && this.isSensitiveKey(k)
            ? REDACTED
            : this.redactValue(v, depth + 1, seen),
        ]),
      );
    }

    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key] = this.isSensitiveKey(key) ? REDACTED : this.redactValue(inner, depth + 1, seen);
    }
    return out;
  }
}

/** Process-wide redactor used by loggers unless a specific one is supplied. */
export const defaultRedactor = new Redactor();
