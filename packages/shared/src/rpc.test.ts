import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { QevError } from './errors.js';
import { createRpcClient, serveRpc, type MessageEndpoint } from './rpc.js';

const openPorts: MessagePort[] = [];

function endpoint(port: MessagePort): MessageEndpoint {
  openPorts.push(port);
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    onMessage: (listener) => {
      port.on('message', listener);
      return () => port.off('message', listener);
    },
  };
}

function pair() {
  const { port1, port2 } = new MessageChannel();
  return { client: endpoint(port1), server: endpoint(port2), raw: port1 };
}

afterEach(() => {
  for (const port of openPorts.splice(0)) port.close();
});

describe('RPC over a message port', () => {
  it('round-trips a request and returns the handler result', async () => {
    const { client, server } = pair();
    serveRpc(server, { handle: (channel, payload) => Promise.resolve({ channel, payload }) });
    const rpc = createRpcClient(client);
    await expect(rpc.request('core.health', { a: 1 })).resolves.toEqual({
      channel: 'core.health',
      payload: { a: 1 },
    });
    expect(rpc.pending).toBe(0);
  });

  it('matches concurrent responses to the right requests', async () => {
    const { client, server } = pair();
    serveRpc(server, {
      handle: async (_channel, payload) => {
        const { n } = payload as { n: number };
        await new Promise((r) => setTimeout(r, (5 - n) * 5));
        return n * 10;
      },
    });
    const rpc = createRpcClient(client);
    const results = await Promise.all([1, 2, 3, 4].map((n) => rpc.request('x', { n })));
    expect(results).toEqual([10, 20, 30, 40]);
  });

  it('turns a handler QevError into a rejected QevError with the same kind', async () => {
    const { client, server } = pair();
    serveRpc(server, {
      handle: () => Promise.reject(new QevError('not_found', 'No such project.')),
    });
    const rpc = createRpcClient(client);
    await expect(rpc.request('projects.get', {})).rejects.toMatchObject({
      kind: 'not_found',
      message: 'No such project.',
    });
  });

  it('hides unexpected handler errors behind a generic internal error', async () => {
    const { client, server } = pair();
    serveRpc(server, {
      handle: () =>
        Promise.reject(
          new Error(
            'db path C:\\Users\\me\\secret.db, key sk-ant-api03-abcdefghijklmnopqrstuvwxyz',
          ),
        ),
    });
    const rpc = createRpcClient(client);
    const error = (await rpc.request('x', {}).catch((e: unknown) => e)) as QevError;
    expect(error).toBeInstanceOf(QevError);
    expect(error.kind).toBe('internal');
    expect(error.message).not.toContain('secret.db');
    expect(error.message).not.toContain('sk-ant');
  });

  it('times out a request that is never answered', async () => {
    const { client } = pair();
    const rpc = createRpcClient(client);
    await expect(rpc.request('x', {}, { timeoutMs: 20 })).rejects.toMatchObject({
      kind: 'timeout',
    });
    expect(rpc.pending).toBe(0);
  });

  it('rejects pending requests when disposed, and refuses new ones', async () => {
    const { client } = pair();
    const rpc = createRpcClient(client);
    const inFlight = rpc.request('x', {});
    rpc.dispose(new QevError('unavailable', 'Core restarted.'));
    await expect(inFlight).rejects.toMatchObject({
      kind: 'unavailable',
      message: 'Core restarted.',
    });
    await expect(rpc.request('x', {})).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('delivers server events and control messages', async () => {
    const { client, server } = pair();
    const onControl = vi.fn();
    const srv = serveRpc(server, { handle: () => Promise.resolve(null), onControl });
    const events: [string, unknown][] = [];
    const rpc = createRpcClient(client, {
      onEvent: (topic, payload) => events.push([topic, payload]),
    });
    srv.emit('run.state', { runId: 'x' });
    rpc.control('shutdown');
    await vi.waitFor(() => {
      expect(events).toEqual([['run.state', { runId: 'x' }]]);
      expect(onControl).toHaveBeenCalledWith('shutdown');
    });
  });

  it('ignores malformed messages on both sides', async () => {
    const { client, server, raw } = pair();
    const handle = vi.fn(() => Promise.resolve(1));
    serveRpc(server, { handle });
    const rpc = createRpcClient(client);
    raw.postMessage({ type: 'req', id: 'nope', channel: 'x' });
    raw.postMessage({ type: 'ctl', action: 'rm -rf' });
    raw.postMessage('garbage');
    await expect(rpc.request('ok', {})).resolves.toBe(1);
    expect(handle).toHaveBeenCalledTimes(1);
  });
});
