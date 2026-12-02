import { z } from 'zod';
import { Timestamp } from './common.js';

/**
 * Wire format for main ↔ core RPC over a MessagePort (SYSTEM_ARCHITECTURE §5.2).
 *
 * Requests carry an IPC channel name from `IPC_CHANNELS` and are answered exactly once. Events flow
 * from core to main and are forwarded to the UI only if they match `IPC_EVENTS`. Control messages are
 * sent by main's supervisor and are never reachable from the renderer.
 */
export const RPC_MAX_CHANNEL_LENGTH = 100;

export const RpcError = z.object({
  kind: z.string().min(1).max(50),
  message: z.string().max(2000),
  details: z.unknown().optional(),
});
export type RpcError = z.infer<typeof RpcError>;

export const RpcRequestMessage = z.object({
  type: z.literal('req'),
  id: z.number().int().nonnegative(),
  channel: z.string().min(1).max(RPC_MAX_CHANNEL_LENGTH),
  payload: z.unknown(),
});
export type RpcRequestMessage = z.infer<typeof RpcRequestMessage>;

export const RpcResponseMessage = z.discriminatedUnion('ok', [
  z.object({
    type: z.literal('res'),
    id: z.number().int().nonnegative(),
    ok: z.literal(true),
    data: z.unknown(),
  }),
  z.object({
    type: z.literal('res'),
    id: z.number().int().nonnegative(),
    ok: z.literal(false),
    error: RpcError,
  }),
]);
export type RpcResponseMessage = z.infer<typeof RpcResponseMessage>;

export const RpcEventMessage = z.object({
  type: z.literal('evt'),
  topic: z.string().min(1).max(RPC_MAX_CHANNEL_LENGTH),
  payload: z.unknown(),
});
export type RpcEventMessage = z.infer<typeof RpcEventMessage>;

export const RpcControlMessage = z.object({
  type: z.literal('ctl'),
  action: z.enum(['shutdown']),
});
export type RpcControlMessage = z.infer<typeof RpcControlMessage>;

/** Health snapshot reported by the core service. */
export const CoreHealth = z.object({
  status: z.literal('ready'),
  pid: z.number().int().positive(),
  version: z.string().max(50),
  startedAt: Timestamp,
  uptimeMs: z.number().int().nonnegative(),
  jobs: z.object({
    queued: z.number().int().nonnegative(),
    running: z.number().int().nonnegative(),
  }),
  database: z.object({
    /** Highest migration applied. */
    schemaVersion: z.number().int().nonnegative(),
    /** When this data folder was first used; proves data persists across restarts. */
    firstStartedAt: Timestamp,
  }),
});
export type CoreHealth = z.infer<typeof CoreHealth>;
