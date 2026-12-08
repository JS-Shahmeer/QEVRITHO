import { z } from 'zod';

/**
 * Messages between the core's utility process and main about engine workers. The packaged app has
 * the `runAsNode` fuse off, so the core can't start Node workers itself: it asks main, which starts
 * an Electron utility process from an allowed entry and connects the two with a MessageChannel.
 * No Electron imports here: the core's utility process uses this file too.
 */
export const SpawnWorkerMessage = z.object({
  type: z.literal('spawnWorker'),
  id: z.number().int().nonnegative(),
  entry: z.string().min(1).max(4096),
  env: z.record(z.string().max(200), z.string().max(4096)).default({}),
});
export type SpawnWorkerMessage = z.infer<typeof SpawnWorkerMessage>;

export const WorkerSpawnedMessage = z.object({
  type: z.literal('workerSpawned'),
  id: z.number().int().nonnegative(),
  pid: z.number().int().positive(),
});
export const WorkerFailedMessage = z.object({
  type: z.literal('workerFailed'),
  id: z.number().int().nonnegative(),
  message: z.string().max(500),
});
export const WorkerExitedMessage = z.object({
  type: z.literal('workerExited'),
  id: z.number().int().nonnegative(),
  code: z.number().int().nullable(),
});
export const WorkerReply = z.discriminatedUnion('type', [
  WorkerSpawnedMessage,
  WorkerFailedMessage,
  WorkerExitedMessage,
]);
export type WorkerReply = z.infer<typeof WorkerReply>;

/** Only these variables from the core's request reach a worker (the rest comes from main). */
export function workerEnv(requested: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(requested).filter(([key]) => key.startsWith('QEV_')));
}
