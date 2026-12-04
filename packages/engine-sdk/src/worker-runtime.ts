import type { EngineResult } from '@qevritho/contracts';
import { defaultRedactor, newId } from '@qevritho/shared';
import { ChannelError, createChannel, type LineInput, type LineOutput } from './channel.js';
import type { EngineSession, TestEngine } from './contract.js';
import { WorkerMethods, SESSION_EVENT, type WorkerMethod } from './protocol.js';
import { ResultBuilder } from './results.js';

export interface WorkerIo {
  input: LineInput;
  output: LineOutput;
  /** Called once the worker has shut down; the real entry exits the process. */
  exit: (code: number) => void;
}

const processIo = (): WorkerIo => ({
  input: process.stdin,
  output: process.stdout,
  exit: (code) => process.exit(code),
});

/**
 * Serves one engine inside a worker process. Stdout carries only protocol lines, so engines must log
 * to stderr. If the core goes away (stdin closes) or asks to shut down, every session is closed so
 * the browsers and tools it started exit with it.
 */
export function runEngineWorker(engine: TestEngine, io: WorkerIo = processIo()): void {
  const sessions = new Map<string, EngineSession>();
  const actions = new Map<string, AbortController>();
  const capabilities = new Map(engine.capabilities.map((c) => [c.name, c]));
  let stopping: Promise<void> | undefined;

  const shutdown = (code = 0): Promise<void> => {
    stopping ??= (async () => {
      for (const controller of actions.values()) controller.abort();
      await Promise.allSettled([...sessions.values()].map((s) => s.close()));
      sessions.clear();
      io.exit(code);
    })();
    return stopping;
  };

  const session = (id: string): EngineSession => {
    const found = sessions.get(id);
    if (found === undefined) throw new ChannelError('not_found', 'No such engine session.');
    return found;
  };

  const handlers: { [M in WorkerMethod]: (params: unknown) => Promise<unknown> } = {
    detect: async (p) => engine.detect(WorkerMethods.detect.parse(p).host),
    install: async (p) => {
      if (engine.install === undefined) {
        throw new ChannelError('unsupported', `${engine.manifest.displayName} can't be installed.`);
      }
      return engine.install(WorkerMethods.install.parse(p).host, new AbortController().signal);
    },
    openSession: async (p) => {
      const { config } = WorkerMethods.openSession.parse(p);
      const id = newId();
      const { options, ...rest } = config;
      const opened = await engine.openSession(
        { ...rest, ...(options === undefined ? {} : { options }) },
        {
          runId: config.runId,
          artifactsDir: config.artifactsDir,
          scope: config.scope,
          resolveSecret: async (ref) => {
            const { value } = (await channel.request('resolveSecret', { sessionId: id, ref })) as {
              value: string;
            };
            // Mask it in this process's logs for as long as the worker lives.
            defaultRedactor.addSecret(value);
            return value;
          },
          emit: (event) => {
            channel.emit(SESSION_EVENT, { sessionId: id, event });
          },
        },
      );
      sessions.set(id, opened);
      return { sessionId: id };
    },
    act: async (p): Promise<EngineResult> => {
      const { sessionId, actionId, capability, input } = WorkerMethods.act.parse(p);
      const target = session(sessionId);
      const result = new ResultBuilder();
      const def = capabilities.get(capability);
      if (def === undefined) {
        return result.error('unsupported', `This engine has no "${capability}" capability.`);
      }
      const parsed = def.input.safeParse(input);
      if (!parsed.success) {
        return result.error(
          'configuration_error',
          `Invalid input for ${capability}: ${parsed.error.issues
            .map((i) => `${i.path.join('.') || '(root)'} ${i.message}`)
            .join('; ')}`,
        );
      }
      const controller = new AbortController();
      actions.set(actionId, controller);
      try {
        return await target.execute({ capability, input: parsed.data }, controller.signal);
      } finally {
        actions.delete(actionId);
      }
    },
    cancel: (p) => {
      actions.get(WorkerMethods.cancel.parse(p).actionId)?.abort();
      return Promise.resolve({ cancelled: true });
    },
    closeSession: async (p) => {
      const { sessionId } = WorkerMethods.closeSession.parse(p);
      const found = sessions.get(sessionId);
      sessions.delete(sessionId);
      await found?.close();
      return { closed: true };
    },
    shutdown: () => {
      // Answer first, then stop.
      setImmediate(() => void shutdown(0));
      return Promise.resolve({ stopping: true });
    },
  };

  const channel = createChannel({
    input: io.input,
    output: io.output,
    onRequest: (method, params) => {
      const handler = (handlers as Record<string, ((p: unknown) => Promise<unknown>) | undefined>)[
        method
      ];
      if (handler === undefined) {
        return Promise.reject(new ChannelError('validation', `Unknown method "${method}".`));
      }
      return handler(params);
    },
    // The core is gone: don't leave a browser running.
    onClose: () => void shutdown(0),
  });

  if (io.input === process.stdin) {
    process.on('SIGTERM', () => void shutdown(0));
    process.on('SIGINT', () => void shutdown(0));
  }
}
