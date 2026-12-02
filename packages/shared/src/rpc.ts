import {
  RpcControlMessage,
  RpcEventMessage,
  RpcRequestMessage,
  RpcResponseMessage,
  type RpcError,
} from '@qevritho/contracts';
import { QevError, toSafeError, type ErrorKind } from './errors.js';
import type { QevLogger } from './logger.js';

/**
 * Minimal message-passing endpoint. Electron's `MessagePortMain` and Node's `worker_threads` ports are
 * adapted to this shape, which keeps the RPC layer free of Electron and testable in plain Node.
 */
export interface MessageEndpoint {
  postMessage(message: unknown): void;
  /** Subscribe to incoming messages; returns an unsubscribe function. */
  onMessage(listener: (message: unknown) => void): () => void;
}

const ERROR_KINDS: ReadonlySet<string> = new Set<ErrorKind>([
  'validation',
  'not_found',
  'conflict',
  'permission_denied',
  'out_of_scope',
  'budget_exhausted',
  'cancelled',
  'timeout',
  'unavailable',
  'internal',
]);

function errorFromWire(error: RpcError): QevError {
  const kind = ERROR_KINDS.has(error.kind) ? (error.kind as ErrorKind) : 'internal';
  return new QevError(
    kind,
    error.message,
    error.details === undefined ? {} : { details: error.details },
  );
}

export interface RpcClientOptions {
  /** Per-request timeout unless overridden. Default 30 s. */
  defaultTimeoutMs?: number;
  /** Called for every well-formed event message from the server. */
  onEvent?: (topic: string, payload: unknown) => void;
  logger?: QevLogger;
}

export interface RpcClient {
  /** Resolves with the response data, or rejects with a `QevError`. */
  request(channel: string, payload: unknown, options?: { timeoutMs?: number }): Promise<unknown>;
  /** Sends a control message (supervisor only). */
  control(action: RpcControlMessage['action']): void;
  /** Number of requests still waiting for a response. */
  readonly pending: number;
  /** Rejects every pending request with `error` and stops listening. */
  dispose(error?: QevError): void;
}

interface Pending {
  resolve: (data: unknown) => void;
  reject: (error: QevError) => void;
  timer: ReturnType<typeof setTimeout>;
}

export function createRpcClient(
  endpoint: MessageEndpoint,
  options: RpcClientOptions = {},
): RpcClient {
  const { defaultTimeoutMs = 30_000, onEvent, logger } = options;
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let disposed = false;

  const unsubscribe = endpoint.onMessage((raw) => {
    const response = RpcResponseMessage.safeParse(raw);
    if (response.success) {
      const entry = pending.get(response.data.id);
      if (entry === undefined) return; // late answer to a request that already timed out
      pending.delete(response.data.id);
      clearTimeout(entry.timer);
      if (response.data.ok) entry.resolve(response.data.data);
      else entry.reject(errorFromWire(response.data.error));
      return;
    }
    const event = RpcEventMessage.safeParse(raw);
    if (event.success) {
      onEvent?.(event.data.topic, event.data.payload);
      return;
    }
    logger?.warn('rpc client: ignored malformed message');
  });

  return {
    request(channel, payload, requestOptions = {}) {
      if (disposed) {
        return Promise.reject(new QevError('unavailable', 'The service connection is closed.'));
      }
      const id = nextId++;
      const timeoutMs = requestOptions.timeoutMs ?? defaultTimeoutMs;
      return new Promise<unknown>((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(id);
          reject(
            new QevError(
              'timeout',
              `The service did not answer "${channel}" within ${String(timeoutMs)} ms.`,
            ),
          );
        }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        const message: RpcRequestMessage = { type: 'req', id, channel, payload };
        endpoint.postMessage(message);
      });
    },
    control(action) {
      if (disposed) return;
      const message: RpcControlMessage = { type: 'ctl', action };
      endpoint.postMessage(message);
    },
    get pending() {
      return pending.size;
    },
    dispose(error = new QevError('unavailable', 'The service connection was closed.')) {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(error);
      }
      pending.clear();
    },
  };
}

export interface RpcServerOptions {
  /** Handles one validated request envelope. Throw a `QevError` for an expected failure. */
  handle: (channel: string, payload: unknown) => Promise<unknown>;
  onControl?: (action: RpcControlMessage['action']) => void;
  logger?: QevLogger;
}

export interface RpcServer {
  emit(topic: string, payload: unknown): void;
  dispose(): void;
}

export function serveRpc(endpoint: MessageEndpoint, options: RpcServerOptions): RpcServer {
  const { handle, onControl, logger } = options;

  const respond = (message: RpcResponseMessage): void => {
    endpoint.postMessage(message);
  };

  const unsubscribe = endpoint.onMessage((raw) => {
    const request = RpcRequestMessage.safeParse(raw);
    if (request.success) {
      const { id, channel, payload } = request.data;
      void (async () => {
        try {
          const data = await handle(channel, payload);
          respond({ type: 'res', id, ok: true, data });
        } catch (error) {
          if (!(error instanceof QevError))
            logger?.error({ channel, err: error }, 'rpc server: handler failed');
          respond({ type: 'res', id, ok: false, error: toSafeError(error) });
        }
      })();
      return;
    }
    const control = RpcControlMessage.safeParse(raw);
    if (control.success) {
      onControl?.(control.data.action);
      return;
    }
    logger?.warn('rpc server: ignored malformed message');
  });

  return {
    emit(topic, payload) {
      const message: RpcEventMessage = { type: 'evt', topic, payload };
      endpoint.postMessage(message);
    },
    dispose: unsubscribe,
  };
}
