import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger } from './logger.js';
import { Redactor } from './redaction.js';

function captureLogger(redactor = new Redactor()) {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const logger = createLogger({
    name: 'test',
    redactor,
    destination,
    bindings: { runId: 'run-1' },
  });
  return { logger, lines, redactor };
}

const KEY = 'sk-ant-api03-PLANTEDplantedPLANTED1234567890';

describe('createLogger', () => {
  it('writes structured JSON with name, level and correlation bindings', () => {
    const { logger, lines } = captureLogger();
    logger.info({ step: 3 }, 'navigated');
    const record = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(record).toMatchObject({
      name: 'test',
      level: 'info',
      runId: 'run-1',
      step: 3,
      msg: 'navigated',
    });
  });

  it('never writes planted secrets, whether in the message, fields or errors', () => {
    const { logger, lines, redactor } = captureLogger();
    redactor.addSecret('customer-pass-777');

    logger.info(`calling provider with ${KEY}`);
    logger.warn({ headers: { authorization: `Bearer ${KEY}` }, apiKey: KEY }, 'request');
    logger.error(
      { err: new Error(`login failed for password customer-pass-777 and key ${KEY}`) },
      'boom',
    );
    logger.info({ typed: 'customer-pass-777' }, 'filled field');

    const output = lines.join('\n');
    expect(lines).toHaveLength(4);
    expect(output).not.toContain('PLANTED');
    expect(output).not.toContain('customer-pass-777');
    expect(output).toContain('[REDACTED]');
  });
});
