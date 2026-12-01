import { describe, expect, it } from 'vitest';
import { QevError, toSafeError } from './errors.js';
import { err, ok, unwrap } from './result.js';
import { newId } from './ids.js';

describe('QevError', () => {
  it('produces redacted, stack-free JSON for the UI', () => {
    const error = new QevError('validation', 'bad key sk-ant-api03-PLANTEDplanted123456', {
      details: { password: 'x', field: 'apiKey' },
    });
    expect(error.toSafeJSON()).toEqual({
      kind: 'validation',
      message: 'bad key [REDACTED]',
      details: { password: '[REDACTED]', field: 'apiKey' },
    });
  });
});

describe('toSafeError', () => {
  it('hides the internals of unknown errors', () => {
    expect(toSafeError(new TypeError('x is undefined at C:\\Users\\me\\secret.ts'))).toEqual({
      kind: 'internal',
      message: 'An unexpected error occurred. See the log for details.',
    });
  });

  it('maps AbortError to cancelled', () => {
    const abort = new Error('aborted');
    abort.name = 'AbortError';
    expect(toSafeError(abort).kind).toBe('cancelled');
  });
});

describe('Result', () => {
  it('unwraps ok values and throws errors', () => {
    expect(unwrap(ok(5))).toBe(5);
    expect(() => unwrap(err(new Error('nope')))).toThrow('nope');
    expect(() => unwrap(err('plain'))).toThrow('plain');
  });
});

describe('newId', () => {
  it('generates sortable, unique ULIDs', () => {
    const ids = Array.from({ length: 1000 }, () => newId(1_700_000_000_000));
    expect(new Set(ids).size).toBe(1000);
    expect([...ids].sort()).toEqual(ids);
    expect(ids[0]).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });
});
