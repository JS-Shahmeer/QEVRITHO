import { EventEmitter } from 'node:events';
import type { LineInput } from './channel.js';

/**
 * An engine worker as the core sees it, however it was started: a child process speaking over
 * stdio (plain Node, tests), or an Electron utility process speaking over a message port (the app;
 * the packaged app can't run its own executable as Node because the `runAsNode` fuse is off).
 */
export interface WorkerProcess {
  readonly pid: number | undefined;
  /** Protocol lines from the worker. */
  readonly input: LineInput;
  /** Sends protocol text to the worker. */
  write(text: string): boolean;
  /** Called once, when the worker process has exited. */
  onExit(listener: (code: number | null) => void): void;
}

export interface WorkerLaunch {
  /** Absolute path of the worker's JavaScript entry. */
  entry: string;
  env: Record<string, string>;
}

/** Starts a worker some other way than `child_process` (the desktop app asks main). */
export type WorkerLauncher = (launch: WorkerLaunch) => Promise<WorkerProcess>;

/** The shape shared by Electron's `MessagePortMain` and `process.parentPort` messages. */
export interface PortMessage {
  data: unknown;
  ports?: readonly LinePort[];
}

/** The part of Electron's `MessagePortMain` that a worker channel needs. */
export interface LinePort {
  on(event: 'message', listener: (message: PortMessage) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  postMessage(message: unknown): void;
  start(): void;
  close(): void;
}

/**
 * Protocol streams over a message port. Each message carries text; a non-string message is ignored
 * (never echoed). When the other end goes away the input ends, like stdin closing.
 */
export function portStreams(port: LinePort): {
  input: LineInput;
  write: (text: string) => boolean;
} {
  const input = new EventEmitter();
  let open = true;
  port.on('message', ({ data }) => {
    if (typeof data === 'string') input.emit('data', data);
  });
  port.on('close', () => {
    open = false;
    input.emit('end');
  });
  port.start();
  return {
    input,
    write: (text) => {
      if (!open) return false;
      port.postMessage(text);
      return true;
    },
  };
}
