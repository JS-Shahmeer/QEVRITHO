import type { z } from 'zod';
import {
  CORE_CHANNELS,
  IPC_CHANNELS,
  isCoreChannel,
  isIpcChannel,
  type CoreHealth,
} from '@qevritho/contracts';
import { openDatabase, SettingsRepository, type DatabaseHandle } from '@qevritho/database';
import { QevError, serveRpc, type MessageEndpoint, type QevLogger } from '@qevritho/shared';
import { join } from 'node:path';
import type { CoreHandlers } from './handler-types.js';
import { JobQueue } from './job-queue.js';
import { createEvidenceHandlers, type EvidenceService } from './evidence-handlers.js';
import { createProjectHandlers } from './project-handlers.js';
import {
  createProviderHandlers,
  defaultProviderFactory,
  type LlmProviderFactory,
} from './provider-handlers.js';
import { seedSampleEvidence } from './sample-evidence.js';
import { createSafetyHandlers, type SafetyService } from './safety-handlers.js';
import { createVaultHandlers } from './vault-handlers.js';
import { createReportHandlers } from './report-handlers.js';
import { createRunHandlers } from './run-handlers.js';
import { createDiagnosticsHandlers } from './diagnostics-handlers.js';
import type { WorkerLauncher } from '@qevritho/engine-sdk';
import { RunManager, type RunEngineFactory } from './run-manager.js';
import type { AgentLimits } from '@qevritho/agent';

export type { CoreHandler, CoreHandlers } from './handler-types.js';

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
  /**
   * Folder holding `qevritho.db` (the app's user-data folder). Omitted in tests: the database is
   * then kept in memory.
   */
  dataDir?: string;
  /** Builds AI providers for connection tests and runs. Tests pass a fake. */
  createProvider?: LlmProviderFactory;
  /** Development builds only: add a sample project whose run has evidence to look at. */
  seedSampleEvidence?: boolean;
  /** The browser engine for runs. Default: the browser engine worker process. */
  runEngine?: RunEngineFactory;
  /** How engine workers are started. The desktop app asks main (no Node-mode executable there). */
  launchWorker?: WorkerLauncher;
  /** Smaller agent limits (tests). */
  agentLimits?: Partial<AgentLimits>;
}

export const DATABASE_FILE_NAME = 'qevritho.db';

export interface CoreService {
  readonly queue: JobQueue;
  readonly database: DatabaseHandle;
  readonly evidence: EvidenceService;
  readonly safety: SafetyService;
  readonly runs: RunManager;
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
  // Opening the database runs pending migrations (with a backup first). If it throws, the process
  // exits and the supervisor reports the failure rather than serving requests without storage.
  const database = openDatabase({
    path: options.dataDir === undefined ? ':memory:' : join(options.dataDir, DATABASE_FILE_NAME),
    logger,
  });
  const settings = new SettingsRepository(database.db, now);
  const firstStartedAt = settings.getOrInit('app.first_started_at', () => startedAt);
  // Main-only channels (not in IPC_CHANNELS, so the renderer cannot reach them through main).
  const projects = createProjectHandlers({
    db: database.db,
    now,
    logger,
    dataDir: options.dataDir,
  });
  const providers = createProviderHandlers({
    db: database.db,
    now,
    logger,
    ...(options.createProvider === undefined ? {} : { createProvider: options.createProvider }),
  });
  const evidence = createEvidenceHandlers({
    db: database.db,
    now,
    logger,
    dataDir: options.dataDir,
  });
  const safety = createSafetyHandlers({
    db: database.db,
    now,
    emit: (topic, payload) => {
      server.emit(topic, payload);
    },
  });
  const runs = new RunManager({
    db: database.db,
    now,
    logger,
    dataDir: options.dataDir,
    emit: (topic, payload) => {
      server.emit(topic, payload);
    },
    evidence: evidence.service,
    safety: safety.service,
    createProvider: options.createProvider ?? defaultProviderFactory,
    ...(options.runEngine === undefined ? {} : { engine: options.runEngine }),
    ...(options.launchWorker === undefined ? {} : { launchWorker: options.launchWorker }),
    ...(options.agentLimits === undefined ? {} : { limits: options.agentLimits }),
  });
  const runHandlers = createRunHandlers({ db: database.db, now, manager: runs });
  const reports = createReportHandlers({
    db: database.db,
    now,
    logger,
    dataDir: options.dataDir,
  });
  const diagnostics = createDiagnosticsHandlers({
    now,
    logger,
    dataDir: options.dataDir,
    schemaVersion: database.schemaVersion,
    ...(options.launchWorker === undefined ? {} : { launchWorker: options.launchWorker }),
  });
  const internal = {
    ...reports.internal,
    ...createVaultHandlers(database.db, now),
    ...runHandlers.internal,
    ...projects.internal,
    ...providers.internal,
    ...evidence.internal,
  } as Record<string, (req: unknown) => Promise<unknown>>;

  const handlers: CoreHandlers = {
    'core.health': (): Promise<CoreHealth> =>
      Promise.resolve({
        status: 'ready',
        pid,
        version,
        startedAt,
        uptimeMs: Math.max(0, now() - startedAt),
        jobs: queue.stats(),
        database: { schemaVersion: database.schemaVersion, firstStartedAt },
      }),
    ...projects.handlers,
    ...providers.handlers,
    ...evidence.handlers,
    ...safety.handlers,
    ...runHandlers.handlers,
    ...reports.handlers,
    ...diagnostics.handlers,
    ...options.handlers,
  };

  const handle = async (channel: string, payload: unknown): Promise<unknown> => {
    let schema: { req: z.ZodType; res: z.ZodType };
    let handler: ((req: unknown) => Promise<unknown>) | undefined;
    if (isIpcChannel(channel)) {
      schema = IPC_CHANNELS[channel];
      handler = handlers[channel] as ((req: unknown) => Promise<unknown>) | undefined;
    } else if (isCoreChannel(channel)) {
      schema = CORE_CHANNELS[channel];
      handler = internal[channel];
    } else {
      throw new QevError('validation', 'Request rejected: unknown channel.');
    }
    const parsed = schema.req.safeParse(payload);
    if (!parsed.success) {
      throw new QevError('validation', 'Request rejected: invalid payload.', {
        details: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
      });
    }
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
      await runs.shutdown();
      await queue.shutdown({ graceMs: shutdownGraceMs });
      server.dispose();
      database.close();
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

  // Runs the app was closed during are paused (or cancelled if they never started).
  runs.recover();

  if (options.seedSampleEvidence === true && options.dataDir !== undefined) {
    seedSampleEvidence({
      db: database.db,
      now,
      logger,
      evidence: evidence.service,
      safety: safety.service,
    }).catch((error: unknown) => {
      logger.warn({ err: error }, 'core: could not create sample evidence');
    });
  }

  logger.info({ pid, version, schemaVersion: database.schemaVersion }, 'core: ready');
  return {
    queue,
    database,
    evidence: evidence.service,
    safety: safety.service,
    runs,
    emit: (topic, payload) => {
      server.emit(topic, payload);
    },
    shutdown,
  };
}
