import { MessageChannelMain, utilityProcess } from 'electron';
import type { CoreProcessHandle } from './core-supervisor.js';
import { portEndpoint } from './port-endpoint.js';

/**
 * Spawns the core service as an Electron `utilityProcess` and hands it one end of a private
 * MessageChannel. Electron kills utility processes when the app exits, so a crash of main cannot leave
 * an orphaned core behind.
 */
export function spawnElectronCore(
  entryPath: string,
  env: Record<string, string>,
): CoreProcessHandle {
  const child = utilityProcess.fork(entryPath, [], {
    serviceName: 'QEVRITHO Core',
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage({ type: 'init' }, [port2]);
  port1.start();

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
