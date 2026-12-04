import type { EngineErrorKind } from '@qevritho/contracts';

/** Kinds worth one automatic retry; the rest need a different action or a person. */
export const RETRYABLE_ENGINE_ERRORS: readonly EngineErrorKind[] = ['network_failure', 'timeout'];

/** Thrown inside an engine to end an action with a specific error kind. */
export class EngineError extends Error {
  constructor(
    readonly kind: EngineErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}
