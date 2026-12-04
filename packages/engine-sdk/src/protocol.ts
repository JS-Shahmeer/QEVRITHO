import { HostKind } from '@qevritho/contracts';
import { z } from 'zod';

/** Request payloads of the core ↔ worker protocol (validated on arrival in the worker). */
export const ExecutionHostSchema = z.object({
  kind: HostKind,
  platform: z.enum(['win32', 'darwin', 'linux']),
  toolsDir: z.string().min(1),
});

export const SessionConfigSchema = z.object({
  runId: z.string().min(1).max(64),
  artifactsDir: z.string().min(1),
  scope: z.object({
    allowedOrigins: z.array(z.string()).min(1),
    excludedPaths: z.array(z.string()),
  }),
  options: z.record(z.string(), z.unknown()).optional(),
});

export const WorkerMethods = {
  detect: z.object({ host: ExecutionHostSchema }),
  install: z.object({ host: ExecutionHostSchema }),
  openSession: z.object({ config: SessionConfigSchema }),
  act: z.object({
    sessionId: z.string().min(1),
    actionId: z.string().min(1),
    capability: z.string().min(1),
    input: z.unknown(),
  }),
  cancel: z.object({ actionId: z.string().min(1) }),
  closeSession: z.object({ sessionId: z.string().min(1) }),
  shutdown: z.object({}),
} as const;
export type WorkerMethod = keyof typeof WorkerMethods;

/** Worker → core: resolve a secret reference for a session. The answer is `{ value }`. */
export const ResolveSecretParams = z.object({
  sessionId: z.string().min(1),
  ref: z.string().min(1).max(200),
});

/** Worker → core event carrying an `EngineEvent` for a session. */
export const SESSION_EVENT = 'session.event';
export const SessionEventData = z.object({
  sessionId: z.string(),
  event: z.object({ type: z.string(), data: z.unknown() }),
});
