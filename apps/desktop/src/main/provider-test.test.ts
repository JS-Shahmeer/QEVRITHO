import type { LLMProvider } from '@qevritho/contracts';
import { startCore, type CoreService } from '@qevritho/core-service';
import { createLogger, createRpcClient, Redactor, type MessageEndpoint } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { testProvider } from './provider-test.js';
import { SecretVault, type SecretCipher } from './secret-vault.js';

const KEY = 'sk-ant-api03-MAIN-TEST-KEY-1234-wxyz';
const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});
const ports: MessagePort[] = [];
const cores: CoreService[] = [];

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
});

const cipher: SecretCipher = {
  isAvailable: () => Promise.resolve(true),
  isStrong: () => true,
  encrypt: (p) => Promise.resolve(Buffer.from(`OS1${Buffer.from(p).toString('hex')}`)),
  decrypt: (c) => Promise.resolve(Buffer.from(c.toString().slice(3), 'hex').toString()),
};

function setup() {
  const keysSeen: string[] = [];
  const provider: LLMProvider = {
    kind: 'anthropic',
    listModels: () => Promise.resolve([]),
    test: () => Promise.resolve({ ok: true, latencyMs: 5, models: [] }),
    async *generate() {
      await Promise.resolve();
      yield {
        type: 'done',
        stopReason: 'end',
        usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 },
      };
    },
  };
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
    createProvider: (_kind, apiKey) => {
      keysSeen.push(apiKey);
      return provider;
    },
  });
  cores.push(core);
  const client = createRpcClient(endpoint(port1));
  const redactor = new Redactor();
  return { client, vault: new SecretVault(cipher, client, redactor), redactor, keysSeen };
}

describe('testProvider', () => {
  it('decrypts the saved key for the test only, then releases it', async () => {
    const { client, vault, redactor, keysSeen } = setup();
    const ref = await vault.set({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      value: KEY,
    });
    const provider = (await client.request('providers.configure', {
      kind: 'anthropic',
      displayName: 'Claude',
      secretId: ref.id,
    })) as { id: string };

    await expect(testProvider(client, vault, provider.id)).resolves.toMatchObject({ ok: true });
    expect(keysSeen).toEqual([KEY]);
    // Released: the redactor no longer holds the value.
    expect(redactor.knownSecretCount).toBe(0);
  });

  it('explains a missing key without calling the provider', async () => {
    const { client, vault, keysSeen } = setup();
    const provider = (await client.request('providers.configure', {
      kind: 'anthropic',
      displayName: 'Claude',
    })) as { id: string };
    await expect(testProvider(client, vault, provider.id)).resolves.toMatchObject({
      ok: false,
      errorKind: 'authentication',
    });
    expect(keysSeen).toEqual([]);
  });
});
