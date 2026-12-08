import {
  portStreams,
  type LinePort,
  type WorkerLauncher,
  type WorkerProcess,
} from '@qevritho/core-service';
import { WorkerReply, type SpawnWorkerMessage } from '../main/worker-protocol.js';

/** The part of the utility process's `process.parentPort` the launcher needs. */
export interface CoreParentPort {
  postMessage(message: unknown): void;
}

interface Pending {
  resolve: (worker: WorkerProcess) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface Live {
  exitListeners: ((code: number | null) => void)[];
  exitCode?: number | null;
}

/**
 * Engine workers for the core, started by main (see worker-protocol.ts). `handle` takes the replies
 * main sends on the parent port; it returns false for messages that aren't about workers.
 */
export function parentPortLauncher(
  parentPort: CoreParentPort,
  spawnTimeoutMs = 30_000,
): { launcher: WorkerLauncher; handle: (data: unknown, ports: readonly LinePort[]) => boolean } {
  let nextId = 0;
  const pending = new Map<number, Pending>();
  const live = new Map<number, Live>();

  const launcher: WorkerLauncher = ({ entry, env }) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('The browser engine did not start in time.'));
      }, spawnTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      const message: SpawnWorkerMessage = { type: 'spawnWorker', id, entry, env };
      parentPort.postMessage(message);
    });

  const handle = (data: unknown, ports: readonly LinePort[]): boolean => {
    const parsed = WorkerReply.safeParse(data);
    if (!parsed.success) return false;
    const reply = parsed.data;
    if (reply.type === 'workerExited') {
      const worker = live.get(reply.id);
      if (worker !== undefined) {
        worker.exitCode = reply.code;
        for (const listener of worker.exitListeners.splice(0)) listener(reply.code);
        live.delete(reply.id);
      }
      return true;
    }
    const waiter = pending.get(reply.id);
    if (waiter === undefined) return true;
    pending.delete(reply.id);
    clearTimeout(waiter.timer);
    if (reply.type === 'workerFailed') {
      waiter.reject(new Error(reply.message));
      return true;
    }
    const [port] = ports;
    if (port === undefined) {
      waiter.reject(new Error('The browser engine started without a connection.'));
      return true;
    }
    const worker: Live = { exitListeners: [] };
    live.set(reply.id, worker);
    const { input, write } = portStreams(port);
    waiter.resolve({
      pid: reply.pid,
      input,
      write,
      onExit: (listener) => {
        if (worker.exitCode === undefined) worker.exitListeners.push(listener);
        else listener(worker.exitCode);
      },
    });
    return true;
  };

  return { launcher, handle };
}
