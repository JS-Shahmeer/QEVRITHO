import type { LLMEvent, LLMProvider, ProviderHealth } from '@qevritho/contracts';
import { createLogger, createRpcClient, type MessageEndpoint } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { startCore, type CoreService } from './core.js';

const KEY = 'sk-ant-api03-CORE-TEST-KEY-0000-zzzz';
const ports: MessagePort[] = [];
const cores: CoreService[] = [];
const logLines: string[] = [];
const logger = createLogger({
  name: 'test',
  level: 'debug',
  destination: new Writable({
    write: (chunk: Buffer, _e, cb) => {
      logLines.push(chunk.toString());
      cb();
    },
  }),
});

function endpoint(port: MessagePort): MessageEndpoint {
  ports.push(port);
  return {
    postMessage: (m) => {
      port.postMessage(m);
    },
    onMessage: (l) => {
      port.on('message', l);
      return () => port.off('message', l);
    },
  };
}

afterEach(async () => {
  for (const core of cores.splice(0)) await core.shutdown();
  for (const p of ports.splice(0)) p.close();
  logLines.length = 0;
});

interface FakeBehaviour {
  health?: ProviderHealth;
  events?: LLMEvent[];
}

function setup(behaviour: FakeBehaviour = {}) {
  const seenKeys: string[] = [];
  const fake = (): LLMProvider => ({
    kind: 'anthropic',
    listModels: () => Promise.resolve([]),
    test: () =>
      Promise.resolve(
        behaviour.health ?? {
          ok: true,
          latencyMs: 120,
          models: [
            {
              id: 'claude-opus-5-5',
              displayName: 'Claude Opus 5.5',
              contextWindow: 1_000_000,
              maxOutputTokens: 128_000,
              supports: { tools: true, vision: true, structuredOutput: true, promptCaching: true },
            },
          ],
        },
      ),
    async *generate() {
      await Promise.resolve();
      yield* (
        behaviour.events ?? [
          { type: 'text_delta', text: 'OK' },
          {
            type: 'done',
            stopReason: 'end',
            usage: { inputTokens: 30, outputTokens: 12, cacheReadTokens: 0, cacheWriteTokens: 0 },
          },
        ]
      );
    },
  });
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
    createProvider: (_kind, apiKey) => {
      seenKeys.push(apiKey);
      return fake();
    },
  });
  cores.push(core);
  const client = createRpcClient(endpoint(port1));
  const storeKey = async (name = 'anthropic') =>
    (
      (await client.request('vault.store', {
        name,
        scope: 'global',
        kind: 'ai_api_key',
        ciphertext: Buffer.from('os-encrypted').toString('base64'),
        hint: '…zzzz',
      })) as { id: string }
    ).id;
  const configure = async (secretId?: string) =>
    (await client.request('providers.configure', {
      kind: 'anthropic',
      displayName: 'Claude',
      ...(secretId === undefined ? {} : { secretId }),
    })) as { id: string; hasSecret: boolean };
  return { core, client, storeKey, configure, seenKeys };
}

describe('core provider channels', () => {
  it('configures Claude with a vault key and assigns the recommended default model', async () => {
    const { client, storeKey, configure } = setup();
    const provider = await configure(await storeKey());
    expect(provider.hasSecret).toBe(true);
    await expect(client.request('providers.assignments', {})).resolves.toEqual([
      { role: 'default', providerId: provider.id, modelId: 'claude-opus-5-5' },
    ]);
    const models = (await client.request('providers.models', { providerId: provider.id })) as {
      id: string;
    }[];
    expect(models[0]?.id).toBe('claude-opus-5-5');
  });

  it('revokes the old key when a new one replaces it', async () => {
    const { client, storeKey, configure, core } = setup();
    const first = await storeKey('anthropic');
    const provider = await configure(first);
    await configure(await storeKey('anthropic-2'));
    await expect(client.request('vault.ciphertext', { secretId: first })).rejects.toMatchObject({
      kind: 'not_found',
    });
    await expect(
      client.request('providers.secretOf', { providerId: provider.id }),
    ).resolves.toEqual({ secretId: expect.any(String) as string, kind: 'anthropic' });
    const actions = core.database.sqlite.prepare('select action from audit_log').all();
    expect(actions).toContainEqual({ action: 'provider.configured' });
  });

  it('runs the connection test with the key and records the probe call', async () => {
    const { client, storeKey, configure, seenKeys, core } = setup();
    const provider = await configure(await storeKey());
    const health = (await client.request('providers.runTest', {
      providerId: provider.id,
      apiKey: KEY,
    })) as ProviderHealth;
    expect(health).toMatchObject({ ok: true, latencyMs: 120 });
    expect(seenKeys).toEqual([KEY]);

    const usage = (await client.request('providers.usage', {})) as {
      allTime: { calls: number; costUsdMicros: number };
      recent: { purpose: string; modelId: string }[];
    };
    // 30 input tokens at $4/MTok + 12 output tokens at $20/MTok = 120 + 240 micro-dollars.
    expect(usage.allTime).toMatchObject({ calls: 1, costUsdMicros: 360 });
    expect(usage.recent[0]).toMatchObject({
      purpose: 'connection test',
      modelId: 'claude-opus-5-5',
    });

    // The key appears nowhere on disk or in logs.
    const dump = JSON.stringify(
      ['llm_calls', 'audit_log', 'ai_providers'].map((t) =>
        core.database.sqlite.prepare(`select * from ${t}`).all(),
      ),
    );
    expect(dump).not.toContain(KEY);
    expect(logLines.join('')).not.toContain(KEY);
  });

  it('reports a rejected key, and a failing probe call, as a failed test', async () => {
    const bad = setup({
      health: { ok: false, errorKind: 'authentication', message: 'The API key was not accepted.' },
    });
    const p1 = await bad.configure(await bad.storeKey());
    await expect(
      bad.client.request('providers.runTest', { providerId: p1.id, apiKey: KEY }),
    ).resolves.toMatchObject({ ok: false, errorKind: 'authentication' });

    const billing = setup({
      events: [{ type: 'error', kind: 'permission', message: 'Billing problem', retryable: false }],
    });
    const p2 = await billing.configure(await billing.storeKey());
    await expect(
      billing.client.request('providers.runTest', { providerId: p2.id, apiKey: KEY }),
    ).resolves.toEqual({ ok: false, errorKind: 'permission', message: 'Billing problem' });
    const usage = (await billing.client.request('providers.usage', {})) as {
      recent: { status: string; errorKind: string }[];
    };
    expect(usage.recent[0]).toMatchObject({ status: 'error', errorKind: 'permission' });
  });

  it('stores a model and effort per role', async () => {
    const { client, configure } = setup();
    const provider = await configure();
    await expect(
      client.request('providers.assignModel', {
        role: 'planner',
        providerId: provider.id,
        modelId: 'claude-haiku-5-5',
        effort: 'low',
      }),
    ).resolves.toEqual({ ok: true });
    await expect(client.request('providers.assignments', {})).resolves.toContainEqual({
      role: 'planner',
      providerId: provider.id,
      modelId: 'claude-haiku-5-5',
      effort: 'low',
    });
  });
});
