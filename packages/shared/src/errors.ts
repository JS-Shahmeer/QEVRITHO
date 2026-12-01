import type { Redactor } from './redaction.js';
import { defaultRedactor } from './redaction.js';

/** Broad error categories used across processes. Engine and provider errors have their own finer kinds. */
export type ErrorKind =
  | 'validation'
  | 'not_found'
  | 'conflict'
  | 'permission_denied'
  | 'out_of_scope'
  | 'budget_exhausted'
  | 'cancelled'
  | 'timeout'
  | 'unavailable'
  | 'internal';

export interface SafeErrorJson {
  kind: ErrorKind;
  message: string;
  details?: unknown;
}

/**
 * Base error for QEVRITHO. `toSafeJSON` is what crosses process boundaries and reaches the UI:
 * redacted, without stack traces.
 */
export class QevError extends Error {
  readonly kind: ErrorKind;
  readonly details: unknown;

  constructor(kind: ErrorKind, message: string, options?: { cause?: unknown; details?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'QevError';
    this.kind = kind;
    this.details = options?.details;
  }

  toSafeJSON(redactor: Redactor = defaultRedactor): SafeErrorJson {
    const json: SafeErrorJson = { kind: this.kind, message: redactor.redactString(this.message) };
    if (this.details !== undefined) json.details = redactor.redact(this.details);
    return json;
  }
}

/** Convert anything thrown into a safe, redacted payload. Unknown errors never leak their internals. */
export function toSafeError(error: unknown, redactor: Redactor = defaultRedactor): SafeErrorJson {
  if (error instanceof QevError) return error.toSafeJSON(redactor);
  if (error instanceof Error && error.name === 'AbortError') {
    return { kind: 'cancelled', message: 'The operation was cancelled.' };
  }
  return { kind: 'internal', message: 'An unexpected error occurred. See the log for details.' };
}
