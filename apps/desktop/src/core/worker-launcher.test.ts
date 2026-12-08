import type { LinePort, PortMessage } from '@qevritho/core-service';
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { workerEnv } from '../main/worker-protocol.js';
import { parentPortLauncher } from './worker-launcher.js';

class FakePort extends EventEmitter implements LinePort {
  sent: unknown[] = [];
  postMessage(message: unknown): void {
    this.sent.push(message);
  }
  start(): void {
    // Delivered synchronously in these tests.
  }
  close(): void {
    this.emit('close');
  }
}

function setup(timeoutMs = 1_000) {
  const posted: unknown[] = [];
  const { launcher, handle } = parentPortLauncher(
    { postMessage: (m) => posted.push(m) },
    timeoutMs,
  );
  return { posted, launcher, handle };
}

describe('parentPortLauncher', () => {
  it('asks main for a worker and talks to it over the port main sends back', async () => {
    const { posted, launcher, handle } = setup();
    const starting = launcher({ entry: '/app/worker.js', env: { QEV_X: '1' } });
    expect(posted).toEqual([
      { type: 'spawnWorker', id: 0, entry: '/app/worker.js', env: { QEV_X: '1' } },
    ]);
    const port = new FakePort();
    expect(handle({ type: 'workerSpawned', id: 0, pid: 4242 }, [port])).toBe(true);
    const worker = await starting;
    expect(worker.pid).toBe(4242);

    const lines: string[] = [];
    worker.input.on('data', (chunk) => lines.push(String(chunk)));
    port.emit('message', { data: '{"t":"evt"}\n' } satisfies PortMessage);
    expect(lines).toEqual(['{"t":"evt"}\n']);
    worker.write('hello\n');
    expect(port.sent).toEqual(['hello\n']);

    const codes: (number | null)[] = [];
    worker.onExit((code) => codes.push(code));
    handle({ type: 'workerExited', id: 0, code: 0 }, []);
    worker.onExit((code) => codes.push(code));
    expect(codes).toEqual([0, 0]);
  });

  it('rejects when main refuses or the worker never starts', async () => {
    const { launcher, handle } = setup(50);
    const refused = launcher({ entry: '/elsewhere.js', env: {} });
    handle({ type: 'workerFailed', id: 0, message: 'That engine is not part of QEVRITHO.' }, []);
    await expect(refused).rejects.toThrow('not part of QEVRITHO');
    await expect(launcher({ entry: '/app/worker.js', env: {} })).rejects.toThrow('in time');
  });

  it('ignores messages that are not about workers', () => {
    const { handle } = setup();
    expect(handle({ type: 'init' }, [])).toBe(false);
    expect(handle('text', [])).toBe(false);
  });
});

describe('workerEnv', () => {
  it('passes only QEVRITHO variables from the core', () => {
    expect(workerEnv({ QEV_LOG_LEVEL: 'debug', NODE_OPTIONS: '--require x', PATH: '/x' })).toEqual({
      QEV_LOG_LEVEL: 'debug',
    });
  });
});
