import { pino, type DestinationStream, type Logger, type LoggerOptions } from 'pino';
import { defaultRedactor, type Redactor } from './redaction.js';

export type QevLogger = Logger;

export interface CreateLoggerOptions {
  /** Process or component name, e.g. `main`, `core`, `worker:browser`. */
  name: string;
  level?: LoggerOptions['level'];
  redactor?: Redactor;
  /** Correlation fields bound to every line, e.g. `{ runId, projectId }`. */
  bindings?: Record<string, string>;
  /** Where to write. Defaults to stdout; production passes a rotating file destination. */
  destination?: DestinationStream;
}

/**
 * Structured JSON logger (ADR-012). Every record, including the message string and error objects, is
 * passed through the redactor before it is serialized, so secrets cannot reach log files.
 */
export function createLogger(options: CreateLoggerOptions): QevLogger {
  const redactor = options.redactor ?? defaultRedactor;

  const pinoOptions: LoggerOptions = {
    name: options.name,
    level: options.level ?? 'info',
    base: { pid: process.pid, ...options.bindings },
    timestamp: pino.stdTimeFunctions.isoTime,
    messageKey: 'msg',
    formatters: {
      level: (label) => ({ level: label }),
      log: (object) => redactor.redact(object),
      bindings: (bindings) => redactor.redact(bindings),
    },
    serializers: {
      err: (err: unknown) => redactor.redact(err),
    },
    hooks: {
      logMethod(args, method) {
        const redacted = args.map((arg: unknown) =>
          typeof arg === 'string' ? redactor.redactString(arg) : arg,
        ) as Parameters<typeof method>;
        method.apply(this, redacted);
      },
    },
  };

  return options.destination === undefined
    ? pino(pinoOptions)
    : pino(pinoOptions, options.destination);
}
