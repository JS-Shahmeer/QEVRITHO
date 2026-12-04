import type { EngineErrorKind, EngineResult, EvidenceDraft } from '@qevritho/contracts';
import { RETRYABLE_ENGINE_ERRORS } from './errors.js';

/** Builders for the three result shapes (spec Rule 5), with timings filled in. */
export class ResultBuilder {
  private readonly startedAt: number;

  constructor(private readonly now: () => number = Date.now) {
    this.startedAt = now();
  }

  private timings() {
    return { startedAt: this.startedAt, durationMs: Math.max(0, this.now() - this.startedAt) };
  }

  ok(data: unknown, evidence: EvidenceDraft[] = []): EngineResult {
    return { status: 'ok', data, evidence, timings: this.timings() };
  }

  /** The application under test misbehaved (an expectation failed). */
  assertionFailed(message: string, data: unknown, evidence: EvidenceDraft[] = []): EngineResult {
    return { status: 'assertion_failed', message, data, evidence, timings: this.timings() };
  }

  /** The test infrastructure could not do what was asked. */
  error(kind: EngineErrorKind, message: string, evidence: EvidenceDraft[] = []): EngineResult {
    return {
      status: 'error',
      kind,
      message,
      retryable: RETRYABLE_ENGINE_ERRORS.includes(kind),
      evidence,
      timings: this.timings(),
    };
  }
}
