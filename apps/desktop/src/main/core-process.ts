import { MessageChannelMain, utilityProcess, type UtilityProcess } from 'electron';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import type { CoreProcessHandle } from './core-supervisor.js';
import { portEndpoint } from './port-endpoint.js';
import { SpawnWorkerMessage, workerEnv } from './worker-protocol.js';

/** How long a worker gets to close its browsers after its core has gone. */
const WORKER_EXIT_GRACE_MS = 5_000;

/** A path in a form two processes agree on (symlinks resolved where the file exists). */
export function canonicalPath(path: string): string {
  try {
    return realpathSync(resolve(path));
  } catch {
    return resolve(path);
  }
}

/**
 * Spawns the core service as an Electron `utilityProcess` and hands it one end of a private
 * MessageChannel. Electron kills utility processes when the app exits, so a crash of main cannot leave
 * an orphaned core behind.
 *
 * The core also asks for engine workers here (the packaged app can't run its executable as Node).
 * Main starts one only from an entry in `workerEntries`, as another utility process, and connects
 * it straight to the core. When the core exits, its workers are stopped with it.
 */
export function spawnElectronCore(
  entryPath: string,
  env: Record<string, string>,
  workerEntries: readonly string[] = [],
): CoreProcessHandle {
  const child = utilityProcess.fork(entryPath, [], {
    serviceName: 'QEVRITHO Core',
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage({ type: 'init' }, [port2]);
  port1.start();

  const allowed = new Set(workerEntries.map(canonicalPath));
  const workers = new Set<UtilityProcess>();
  let coreAlive = true;
  const tellCore = (message: unknown, ports: MessageChannelMain['port1'][] = []) => {
    if (coreAlive) child.postMessage(message, ports);
  };
  child.once('exit', () => {
    coreAlive = false;
    // A worker's connection closes with its core, which makes it close its browsers and exit.
    // Whatever is still running after that goes (spec Rule 6: no orphans).
    const left = [...workers];
    workers.clear();
    if (left.length > 0) {
      setTimeout(() => {
        for (const worker of left) worker.kill();
      }, WORKER_EXIT_GRACE_MS).unref();
    }
  });

  child.on('message', (data: unknown) => {
    const parsed = SpawnWorkerMessage.safeParse(data);
    if (!parsed.success) return;
    const { id, entry } = parsed.data;
    if (!allowed.has(canonicalPath(entry))) {
      tellCore({ type: 'workerFailed', id, message: 'That engine is not part of QEVRITHO.' });
      return;
    }
    const worker = utilityProcess.fork(entry, [], {
      serviceName: 'QEVRITHO Engine',
      stdio: 'inherit',
      env: { ...process.env, ...env, ...workerEnv(parsed.data.env) },
    });
    workers.add(worker);
    let spawned = false;
    worker.once('spawn', () => {
      spawned = true;
      const pid = worker.pid;
      if (pid === undefined) return;
      const channel = new MessageChannelMain();
      worker.postMessage({ type: 'init' }, [channel.port1]);
      tellCore({ type: 'workerSpawned', id, pid }, [channel.port2]);
    });
    worker.once('exit', (code) => {
      workers.delete(worker);
      tellCore(
        spawned
          ? { type: 'workerExited', id, code }
          : { type: 'workerFailed', id, message: 'The browser engine could not be started.' },
      );
    });
  });

  return {
    get pid() {
      return child.pid;
    },
    endpoint: portEndpoint(port1),
    onExit: (listener) => {
      child.once('exit', (code) => {
        port1.close();
        listener(code);
      });
    },
    kill: () => {
      child.kill();
    },
  };
}
