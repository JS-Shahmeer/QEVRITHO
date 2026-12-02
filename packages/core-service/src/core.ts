import {
  IPC_CHANNELS,
  isIpcChannel,
  type CoreHealth,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse,
} from '@qevritho/contracts';
import { QevError, serveRpc, type MessageEndpoint, type QevLogger } from '@qevritho/shared';
import { JobQueue } from './job-queue.js';

export type CoreHandler<C extends IpcChannel> = (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
export type CoreHandlers = { [C in IpcChannel]?: CoreHandler<C> };

export interface CoreOptions {
  endpoint: MessageEndpoint;
  logger: QevLogger;
  version: string;
  /** Called once the core has shut down cleanly and the process should exit. */
  onExit: (code: number) => void;
  pid?: number;
  now?: () => number;
  /** Extra handlers (tests, later work packages). They override the built-in ones. */
  handlers?: CoreHandlers;
  /** How long running jobs get to stop on shutdown. Default 3 s. */
  shutdownGraceMs?: number;
}

export interface CoreService {
  readonly queue: JobQueue;
  /** Send an event to main; main forwards only topics in `IPC_EVENTS` to the UI. */
  emit(topic: string, payload: unknown): void;
  shutdown(): Promise<void>;
}

/**
 * Starts the core service on `endpoint`. The core re-validates every request against `IPC_CHANNELS`
 * even though main already did (defence in depth), and validates every response it sends back.
 */
export function startCore(options: CoreOptions): CoreService {
  const {
    endpoint,
    logger,
    version,
    onExit,
    pid = process.pid,
    now = Date.now,
    shutdownGraceMs = 3_000,
  } = options;
  const startedAt = now();
  const queue = new JobQueue({ concurrency: 1, logger });

  const handlers: CoreHandlers = {
    'core.health': (): Promise<CoreHealth> =>
      Promise.resolve({
        status: 'ready',
        pid,
        version,
        startedAt,
        uptimeMs: Math.max(0, now() - startedAt),
        jobs: queue.stats(),
      }),
    ...options.handlers,
  };

  const handle = async (channel: string, payload: unknown): Promise<unknown> => {
    if (!isIpcChannel(channel))
      throw new QevError('validation', 'Request rejected: unknown channel.');
    const schema = IPC_CHANNELS[channel];
    const parsed = schema.req.safeParse(payload);
    if (!parsed.success) {
      throw new QevError('validation', 'Request rejected: invalid payload.', {
        details: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      });
    }
    const handler = handlers[channel] as ((req: unknown) => Promise<unknown>) | undefined;
    if (handler === undefined) {
      throw new QevError('unavailable', 'Not implemented in the core service yet.');
    }
    const result = await handler(parsed.data);
    const checked = schema.res.safeParse(result);
    if (!checked.success) {
      logger.error(
        { channel, issues: checked.error.issues },
        'core: handler returned an invalid response',
      );
      throw new QevError('internal', 'The service returned an invalid response.');
    }
    return checked.data;
  };

  let stopping: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    stopping ??= (async () => {
      logger.info('core: shutting down');
      await queue.shutdown({ graceMs: shutdownGraceMs });
      server.dispose();
      onExit(0);
    })();
    return stopping;
  };

  const server = serveRpc(endpoint, {
    handle,
    logger,
    // `shutdown` is the only control action the contract allows.
    onControl: () => {
      void shutdown();
    },
  });

  logger.info({ pid, version }, 'core: ready');
  return {
    queue,
    emit: (topic, payload) => {
      server.emit(topic, payload);
    },
    shutdown,
  };
}
