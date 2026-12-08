import { createLogger } from '@qevritho/shared';
import { EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { TestEngine } from './contract.js';
import { ResultBuilder } from './results.js';
import { localHost, WorkerHost } from './worker-host.js';
import {
  portStreams,
  type LinePort,
  type PortMessage,
  type WorkerProcess,
} from './worker-process.js';
import { portIo, runEngineWorker } from './worker-runtime.js';

/** One end of an in-memory stand-in for Electron's MessageChannelMain. */
class FakePort extends EventEmitter implements LinePort {
  other: FakePort | undefined;
  closed = false;
  postMessage(message: unknown): void {
    const target = this.other;
    if (this.closed || target === undefined) return;
    setImmediate(() => target.emit('message', { data: message }));
  }
  start(): void {
    // Messages are delivered as soon as they are posted.
  }
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
    this.other?.close();
  }
}

function portPair(): [FakePort, FakePort] {
  const a = new FakePort();
  const b = new FakePort();
  a.other = b;
  b.other = a;
  return [a, b];
}

const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});

const engine: TestEngine = {
  manifest: {
    id: 'demo',
    version: '1.0.0',
    displayName: 'Demo',
    capabilities: [],
    requirements: { binaries: [], network: 'none', hosts: ['local'] },
    licence: { spdx: 'MIT', distribution: 'bundled' },
  },
  capabilities: [
    {
      name: 'demo.echo',
      version: 1,
      safety: 'passive',
      description: 'Echo',
      input: z.object({ text: z.string() }),
    },
  ],
  detect: (host: { kind: string }) =>
    Promise.resolve({ engineId: 'demo', host: host.kind, status: 'ok', binaries: [] }),
  openSession: () =>
    Promise.resolve({
      execute: (request: { input: unknown }) =>
        Promise.resolve(new ResultBuilder().ok(request.input as Record<string, unknown>)),
      close: () => Promise.resolve(),
    }),
} as unknown as TestEngine;

describe('portStreams', () => {
  it('passes text through, ignores anything else and ends when the port closes', () => {
    const [mine, theirs] = portPair();
    const { input, write } = portStreams(mine);
    const seen: string[] = [];
    let ended = false;
    input.on('data', (chunk) => seen.push(String(chunk)));
    input.on('end', () => {
      ended = true;
    });
    mine.emit('message', { data: 'one\n' } satisfies PortMessage);
    mine.emit('message', { data: { not: 'text' } } satisfies PortMessage);
    expect(seen).toEqual(['one\n']);
    theirs.close();
    expect(ended).toBe(true);
    expect(write('late\n')).toBe(false);
  });
});

describe('portIo', () => {
  it('exits with 1 when main sends no port', () => {
    const parent = new EventEmitter();
    const codes: number[] = [];
    portIo(parent, (code) => codes.push(code));
    parent.emit('message', { data: { type: 'init' }, ports: [] });
    expect(codes).toEqual([1]);
  });
});

describe('WorkerHost over a message port', () => {
  it('detects, opens a session and acts through a launcher', async () => {
    const exits: ((code: number | null) => void)[] = [];
    const [corePort, workerPort] = portPair();
    const host = await WorkerHost.launch({
      entry: '/app/engine/worker.js',
      logger,
      resolveSecret: () => Promise.reject(new Error('none')),
      launcher: ({ entry }) => {
        expect(entry).toBe('/app/engine/worker.js');
        const parent = new EventEmitter();
        runEngineWorker(
          engine,
          portIo(parent, (code) => {
            for (const listener of exits) listener(code);
          }),
        );
        parent.emit('message', { data: { type: 'init' }, ports: [workerPort] });
        const { input, write } = portStreams(corePort);
        const worker: WorkerProcess = {
          pid: undefined,
          input,
          write,
          onExit: (listener) => exits.push(listener),
        };
        return Promise.resolve(worker);
      },
    });
    await expect(host.detect(localHost('/tools'))).resolves.toMatchObject({ status: 'ok' });
    const session = await host.openSession({
      runId: 'run-1',
      artifactsDir: '/tmp/never-written',
      scope: { allowedOrigins: ['https://shop.example.com'], excludedPaths: [] },
    });
    await expect(host.act(session, 'demo.echo', { text: 'hi' })).resolves.toMatchObject({
      status: 'ok',
      data: { text: 'hi' },
    });
    // The core going away (its port closing) makes the worker close its sessions and exit.
    corePort.close();
    await expect.poll(() => host.exited).toBe(true);
  });
});
