import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogger, createRpcClient, QevError, type MessageEndpoint } from '@qevritho/shared';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startCore, type CoreHandlers } from './core.js';

const openPorts: MessagePort[] = [];
const silent = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});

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

function setup(handlers?: CoreHandlers) {
  const { port1, port2 } = new MessageChannel();
  const onExit = vi.fn();
  let clock = 1_000;
  const core = startCore({
    endpoint: endpoint(port2),
    logger: silent,
    version: '1.2.3',
    pid: 4242,
    now: () => clock,
    onExit,
    ...(handlers === undefined ? {} : { handlers }),
  });
  const events: [string, unknown][] = [];
  const client = createRpcClient(endpoint(port1), { onEvent: (t, p) => events.push([t, p]) });
  return { core, client, onExit, events, tick: (ms: number) => (clock += ms) };
}

afterEach(() => {
  for (const port of openPorts.splice(0)) port.close();
});

describe('core service', () => {
  it('answers core.health with a valid snapshot', async () => {
    const { client, tick } = setup();
    tick(250);
    await expect(client.request('core.health', {})).resolves.toEqual({
      status: 'ready',
      pid: 4242,
      version: '1.2.3',
      startedAt: 1_000,
      uptimeMs: 250,
      jobs: { queued: 0, running: 0 },
      database: { schemaVersion: 1, firstStartedAt: 1_000 },
    });
  });

  it('re-validates the channel and payload (defence in depth)', async () => {
    const { client } = setup();
    await expect(client.request('fs.readFile', {})).rejects.toMatchObject({
      kind: 'validation',
      message: 'Request rejected: unknown channel.',
    });
    await expect(client.request('core.health', { extra: true })).rejects.toMatchObject({
      kind: 'validation',
      message: 'Request rejected: invalid payload.',
    });
  });

  it('reports known-but-unimplemented channels as unavailable', async () => {
    const { client } = setup();
    await expect(client.request('projects.list', {})).rejects.toMatchObject({
      kind: 'unavailable',
    });
  });

  it('rejects a handler response that breaks the contract', async () => {
    const { client } = setup({ 'projects.list': () => Promise.resolve([{ nope: true }] as never) });
    await expect(client.request('projects.list', {})).rejects.toMatchObject({
      kind: 'internal',
      message: 'The service returned an invalid response.',
    });
  });

  it('passes expected errors through with their kind', async () => {
    const { client } = setup({
      'projects.list': () => Promise.reject(new QevError('conflict', 'Busy.')),
    });
    await expect(client.request('projects.list', {})).rejects.toMatchObject({
      kind: 'conflict',
      message: 'Busy.',
    });
  });

  it('forwards emitted events to the client', async () => {
    const { core, events } = setup();
    core.emit('core.status', { status: 'ready' });
    await vi.waitFor(() => {
      expect(events).toEqual([['core.status', { status: 'ready' }]]);
    });
  });

  it('shuts down on the control message: cancels jobs, then exits with code 0 once', async () => {
    const { core, client, onExit } = setup();
    const id = core.queue.enqueue({
      kind: 'long',
      run: (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new Error('aborted'));
          });
        }),
    });
    client.control('shutdown');
    client.control('shutdown');
    await vi.waitFor(() => {
      expect(onExit).toHaveBeenCalledWith(0);
    });
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(core.queue.get(id)?.status).toBe('cancelled');
  });
});

describe('core service storage', () => {
  it('creates the database in the data folder and keeps it across restarts', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'qev-core-'));
    try {
      const start = (at: number) => {
        const { port1, port2 } = new MessageChannel();
        const core = startCore({
          endpoint: endpoint(port2),
          logger: silent,
          version: 't',
          onExit: () => undefined,
          dataDir,
          now: () => at,
        });
        return { core, client: createRpcClient(endpoint(port1)) };
      };
      const first = start(111);
      await expect(first.client.request('core.health', {})).resolves.toMatchObject({
        database: { schemaVersion: 1, firstStartedAt: 111 },
      });
      await first.core.shutdown();
      expect(existsSync(join(dataDir, 'qevritho.db'))).toBe(true);

      const second = start(222);
      await expect(second.client.request('core.health', {})).resolves.toMatchObject({
        database: { firstStartedAt: 111 },
      });
      await second.core.shutdown();
    } finally {
      rmSync(dataDir, { recursive: true, force: true });
    }
  });
});

describe('core vault channels', () => {
  it('stores, lists, hands back ciphertext to main, and revokes, with an audit trail', async () => {
    const { client, core } = setup();
    const ciphertext = Buffer.from('opaque-os-encrypted-bytes').toString('base64');
    const ref = (await client.request('vault.store', {
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext,
      hint: '…a9F2',
    })) as { id: string };
    await expect(client.request('vault.list', {})).resolves.toMatchObject([
      { id: ref.id, name: 'anthropic', hint: '…a9F2' },
    ]);
    await expect(client.request('vault.ciphertext', { secretId: ref.id })).resolves.toEqual({
      ciphertext,
      kind: 'ai_api_key',
    });
    await expect(client.request('vault.revoke', { secretId: ref.id })).resolves.toEqual({
      revoked: true,
    });
    await expect(client.request('vault.ciphertext', { secretId: ref.id })).rejects.toMatchObject({
      kind: 'not_found',
    });

    const audit = core.database.sqlite
      .prepare('select action, details_json from audit_log order by at')
      .all() as { action: string; details_json: string }[];
    expect(audit.map((a) => a.action)).toEqual(['secret.created', 'secret.revoked']);
    expect(JSON.stringify(audit)).not.toContain(ciphertext);
  });

  it('rejects a plaintext value sent to the vault', async () => {
    const { client } = setup();
    await expect(
      client.request('vault.store', {
        name: 'k',
        scope: 'global',
        kind: 'token',
        ciphertext: 'AAAA',
        hint: '••••',
        value: 'plain',
      }),
    ).rejects.toMatchObject({ kind: 'validation' });
  });
});
