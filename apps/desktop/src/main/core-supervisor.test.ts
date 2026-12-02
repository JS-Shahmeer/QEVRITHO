import { startCore } from '@qevritho/core-service';
import { createLogger, type MessageEndpoint } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoreSupervisor, type CoreProcessHandle, type CoreStatus } from './core-supervisor.js';

const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});
const openPorts: MessagePort[] = [];

function endpoint(port: MessagePort): MessageEndpoint {
  openPorts.push(port);
  return {
    postMessage: (m) => {
      port.postMessage(m);
    },
    onMessage: (listener) => {
      port.on('message', listener);
      return () => port.off('message', listener);
    },
  };
}

interface FakeCore extends CoreProcessHandle {
  crash(): void;
  killed: boolean;
  emit(topic: string, payload: unknown): void;
}

let nextPid = 1000;

/** A real core service on worker_threads ports, wrapped in a fake process handle. */
function fakeCore(behaviour: { answers?: boolean; obeysShutdown?: boolean } = {}): FakeCore {
  const { answers = true, obeysShutdown = true } = behaviour;
  const { port1, port2 } = new MessageChannel();
  const pid = nextPid++;
  const exitListeners: ((code: number) => void)[] = [];
  let exited = false;
  const exit = (code: number) => {
    if (exited) return;
    exited = true;
    for (const l of exitListeners) l(code);
  };
  const serverEndpoint = endpoint(port2);
  const core = answers
    ? startCore({
        endpoint: obeysShutdown
          ? serverEndpoint
          : {
              ...serverEndpoint,
              onMessage: (l) =>
                serverEndpoint.onMessage((m) => {
                  if ((m as { type?: string }).type !== 'ctl') l(m);
                }),
            },
        logger,
        version: '0.0.0-test',
        pid,
        // A request that never finishes, to observe what a crash does to work in flight.
        handlers: { 'projects.list': () => new Promise(() => undefined) },
        onExit: (code) =>
          setTimeout(() => {
            exit(code);
          }, 1),
      })
    : undefined;
  const handle: FakeCore = {
    pid,
    endpoint: endpoint(port1),
    killed: false,
    onExit: (l) => exitListeners.push(l),
    kill: () => {
      handle.killed = true;
      setTimeout(() => {
        exit(1);
      }, 1);
    },
    crash: () => {
      exit(134);
    },
    emit: (topic, payload) => core?.emit(topic, payload),
  };
  return handle;
}

function setup(
  spawnPlan: (() => FakeCore)[] = [],
  options: Partial<ConstructorParameters<typeof CoreSupervisor>[0]> = {},
) {
  const spawned: FakeCore[] = [];
  const statuses: CoreStatus[] = [];
  const events: [string, unknown][] = [];
  const supervisor = new CoreSupervisor({
    logger,
    spawn: () => {
      const core = (spawnPlan.shift() ?? (() => fakeCore()))();
      spawned.push(core);
      return core;
    },
    onStatus: (s) => statuses.push(s),
    onEvent: (t, p) => events.push([t, p]),
    backoffMs: [5, 10],
    readyTimeoutMs: 500,
    shutdownTimeoutMs: 100,
    ...options,
  });
  return { supervisor, spawned, statuses, events };
}

afterEach(() => {
  for (const port of openPorts.splice(0)) port.close();
});

describe('CoreSupervisor', () => {
  it('starts the core and becomes ready after a health check', async () => {
    const { supervisor, statuses, spawned } = setup();
    supervisor.start();
    expect(supervisor.status).toBe('starting');
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    expect(statuses).toEqual(['starting', 'ready']);
    await expect(supervisor.health()).resolves.toMatchObject({
      status: 'ready',
      pid: spawned[0]?.pid,
    });
  });

  it('holds requests made while the core is starting', async () => {
    const { supervisor } = setup();
    supervisor.start();
    await expect(supervisor.request('core.health', {})).resolves.toMatchObject({ status: 'ready' });
  });

  it('restarts a crashed core, failing only the requests in flight', async () => {
    const { supervisor, spawned, statuses } = setup();
    supervisor.start();
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    const firstPid = supervisor.pid;

    const inFlight = supervisor.request('projects.list', {});
    await new Promise((r) => setTimeout(r, 10));
    spawned[0]?.crash();
    await expect(inFlight).rejects.toMatchObject({
      kind: 'unavailable',
      message: /stopped unexpectedly/,
    });

    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    expect(statuses).toEqual(['starting', 'ready', 'restarting', 'ready']);
    expect(supervisor.restarts).toBe(1);
    expect(supervisor.pid).not.toBe(firstPid);
    await expect(supervisor.health()).resolves.toMatchObject({ pid: supervisor.pid });
  });

  it('gives up after too many crashes and says so', async () => {
    const { supervisor, spawned, statuses } = setup([], { maxCrashes: 2 });
    supervisor.start();
    for (let i = 0; i < 3; i++) {
      await vi.waitFor(() => {
        expect(supervisor.status).toBe('ready');
      });
      spawned.at(-1)?.crash();
    }
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('failed');
    });
    expect(statuses.at(-1)).toBe('failed');
    await expect(supervisor.health()).rejects.toMatchObject({
      kind: 'unavailable',
      message: /could not be restarted/,
    });
  });

  it('kills and replaces a core that never answers its health check', async () => {
    const { supervisor, spawned } = setup([() => fakeCore({ answers: false })], {
      readyTimeoutMs: 50,
    });
    supervisor.start();
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    expect(spawned[0]?.killed).toBe(true);
    expect(spawned).toHaveLength(2);
  });

  it('shuts the core down cleanly on stop and never restarts it', async () => {
    const { supervisor, spawned, statuses } = setup();
    supervisor.start();
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    await supervisor.stop();
    expect(supervisor.status).toBe('stopped');
    expect(spawned[0]?.killed).toBe(false);
    expect(spawned).toHaveLength(1);
    expect(statuses.at(-1)).toBe('stopped');
    await expect(supervisor.health()).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('kills a core that ignores the shutdown request', async () => {
    const { supervisor, spawned } = setup([() => fakeCore({ obeysShutdown: false })]);
    supervisor.start();
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    await supervisor.stop();
    expect(spawned[0]?.killed).toBe(true);
    expect(supervisor.status).toBe('stopped');
  });

  it('forwards events from the core', async () => {
    const { supervisor, spawned, events } = setup();
    supervisor.start();
    await vi.waitFor(() => {
      expect(supervisor.status).toBe('ready');
    });
    spawned[0]?.emit('run.state', { runId: 'r' });
    await vi.waitFor(() => {
      expect(events).toEqual([['run.state', { runId: 'r' }]]);
    });
  });
});
