import { z } from 'zod';

/**
 * Line-delimited JSON-RPC between the core and an engine worker over stdio (SYSTEM_ARCHITECTURE
 * §5.3). Both sides can send requests: the core asks the worker to act, the worker asks the core to
 * resolve a secret. Events flow one way, worker → core. Binary evidence never crosses: the worker
 * writes files to the run folder and sends paths.
 */
const Request = z.object({
  t: z.literal('req'),
  id: z.number().int().nonnegative(),
  method: z.string().min(1).max(64),
  params: z.unknown(),
});
const Response = z.discriminatedUnion('ok', [
  z.object({ t: z.literal('res'), id: z.number().int(), ok: z.literal(true), result: z.unknown() }),
  z.object({
    t: z.literal('res'),
    id: z.number().int(),
    ok: z.literal(false),
    error: z.object({ kind: z.string(), message: z.string() }),
  }),
]);
const Event = z.object({ t: z.literal('evt'), name: z.string().min(1).max(64), data: z.unknown() });
const Message = z.union([Request, Response, Event]);

/** Lines longer than this are dropped (a screencast frame is well under 1 MB). */
export const MAX_LINE_BYTES = 8 * 1024 * 1024;

export class ChannelError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
    this.name = 'ChannelError';
  }
}

export interface LineInput {
  on(event: 'data', listener: (chunk: Buffer | string) => void): unknown;
  on(event: 'end' | 'close', listener: () => void): unknown;
}
export interface LineOutput {
  write(chunk: string): boolean;
}

export interface ChannelOptions {
  input: LineInput;
  output: LineOutput;
  onRequest: (method: string, params: unknown) => Promise<unknown>;
  onEvent?: (name: string, data: unknown) => void;
  /** The other side went away (stdin closed). */
  onClose?: () => void;
  /** A malformed line was ignored (never echoed, it may hold anything). */
  onMalformed?: () => void;
}

export interface Channel {
  request(method: string, params: unknown, options?: { timeoutMs?: number }): Promise<unknown>;
  emit(name: string, data: unknown): void;
  /** Rejects every pending request (used when the other side died). */
  failPending(error: Error): void;
}

export function createChannel(options: ChannelOptions): Channel {
  const { input, output, onRequest, onEvent, onClose, onMalformed } = options;
  let nextId = 0;
  let closed = false;
  const pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void; timer?: NodeJS.Timeout }
  >();

  const send = (message: z.input<typeof Message>) => {
    if (closed) return;
    output.write(`${JSON.stringify(message)}\n`);
  };

  const handle = (line: string) => {
    let parsed: z.output<typeof Message>;
    try {
      const result = Message.safeParse(JSON.parse(line));
      if (!result.success) {
        onMalformed?.();
        return;
      }
      parsed = result.data;
    } catch {
      onMalformed?.();
      return;
    }
    if (parsed.t === 'evt') {
      onEvent?.(parsed.name, parsed.data);
      return;
    }
    if (parsed.t === 'res') {
      const waiter = pending.get(parsed.id);
      if (waiter === undefined) return;
      pending.delete(parsed.id);
      if (waiter.timer !== undefined) clearTimeout(waiter.timer);
      if (parsed.ok) waiter.resolve(parsed.result);
      else waiter.reject(new ChannelError(parsed.error.kind, parsed.error.message));
      return;
    }
    const { id } = parsed;
    onRequest(parsed.method, parsed.params).then(
      (result) => {
        send({ t: 'res', id, ok: true, result: result ?? null });
      },
      (error: unknown) => {
        const kind =
          error instanceof ChannelError
            ? error.kind
            : typeof (error as { kind?: unknown }).kind === 'string'
              ? (error as { kind: string }).kind
              : 'internal';
        const message = error instanceof Error ? error.message : 'Request failed.';
        send({ t: 'res', id, ok: false, error: { kind, message } });
      },
    );
  };

  let buffer = '';
  input.on('data', (chunk) => {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let newline = buffer.indexOf('\n');
    while (newline !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (line.length > 0) handle(line);
      newline = buffer.indexOf('\n');
    }
    if (buffer.length > MAX_LINE_BYTES) {
      buffer = '';
      onMalformed?.();
    }
  });
  const end = () => {
    if (closed) return;
    closed = true;
    const error = new ChannelError('unavailable', 'The engine connection closed.');
    for (const waiter of pending.values()) {
      if (waiter.timer !== undefined) clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    pending.clear();
    onClose?.();
  };
  input.on('end', end);
  input.on('close', end);

  return {
    request(method, params, requestOptions = {}) {
      if (closed) {
        return Promise.reject(new ChannelError('unavailable', 'The engine connection is closed.'));
      }
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const waiter: {
          resolve: (v: unknown) => void;
          reject: (e: Error) => void;
          timer?: NodeJS.Timeout;
        } = { resolve, reject };
        if (requestOptions.timeoutMs !== undefined) {
          waiter.timer = setTimeout(() => {
            pending.delete(id);
            reject(new ChannelError('timeout', `The engine did not answer "${method}" in time.`));
          }, requestOptions.timeoutMs);
        }
        pending.set(id, waiter);
        send({ t: 'req', id, method, params });
      });
    },
    emit(name, data) {
      send({ t: 'evt', name, data });
    },
    failPending(error) {
      for (const waiter of pending.values()) {
        if (waiter.timer !== undefined) clearTimeout(waiter.timer);
        waiter.reject(error);
      }
      pending.clear();
    },
  };
}
