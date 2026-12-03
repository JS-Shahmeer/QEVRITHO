import { startCore, type CoreService } from '@qevritho/core-service';
import { createLogger, createRpcClient, Redactor, type MessageEndpoint } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { MessageChannel, type MessagePort } from 'node:worker_threads';
import { afterEach, describe, expect, it } from 'vitest';
import { hintFor, SecretVault, type SecretCipher } from './secret-vault.js';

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

/** Reversible stand-in for OS encryption (XOR + marker), so tests can prove plaintext never lands in the DB. */
function fakeCipher(options: { available?: boolean; strong?: boolean } = {}): SecretCipher {
  const mask = (b: Buffer) => Buffer.from(b.map((x) => x ^ 0x5a));
  return {
    isAvailable: () => Promise.resolve(options.available ?? true),
    isStrong: () => options.strong ?? true,
    encrypt: (p) => Promise.resolve(Buffer.concat([Buffer.from('OS1'), mask(Buffer.from(p))])),
    decrypt: (c) => Promise.resolve(mask(c.subarray(3)).toString()),
  };
}

function setup(cipher = fakeCipher(), redactor = new Redactor()) {
  const { port1, port2 } = new MessageChannel();
  const core = startCore({
    endpoint: endpoint(port2),
    logger,
    version: 't',
    onExit: () => undefined,
  });
  cores.push(core);
  const client = createRpcClient(endpoint(port1));
  return { vault: new SecretVault(cipher, client, redactor), core, redactor, client };
}

afterEach(async () => {
  for (const core of cores.splice(0)) await core.shutdown();
  for (const p of ports.splice(0)) p.close();
});

const KEY = 'sk-ant-api03-THIS-IS-A-TEST-KEY-a9F2';

describe('SecretVault', () => {
  it('stores only ciphertext: the plaintext appears nowhere in the database', async () => {
    const { vault, core } = setup();
    const ref = await vault.set({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      value: KEY,
    });
    expect(ref).toMatchObject({ name: 'anthropic', hint: '…a9F2' });
    expect(JSON.stringify(ref)).not.toContain(KEY);

    const dump = JSON.stringify(
      ['secrets', 'audit_log', 'app_settings'].map((t) =>
        core.database.sqlite.prepare(`select * from ${t}`).all(),
      ),
      (_k, v: unknown) => (v instanceof Uint8Array ? Buffer.from(v).toString('latin1') : v),
    );
    expect(dump).not.toContain(KEY);
    expect(dump).not.toContain('THIS-IS-A-TEST-KEY');
  });

  it('lists metadata only, with the vault status', async () => {
    const { vault } = setup(fakeCipher({ strong: false }));
    await vault.set({ name: 'anthropic', scope: 'global', kind: 'ai_api_key', value: KEY });
    const listed = await vault.list();
    expect(listed.vault).toEqual({ available: true, strong: false });
    expect(listed.secrets).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(KEY);
  });

  it('reveals a value just in time for main, masked in logs until released', async () => {
    const redactor = new Redactor();
    const { vault } = setup(fakeCipher(), redactor);
    const ref = await vault.set({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      value: KEY,
    });
    const secret = await vault.reveal(ref.id);
    expect(secret.value).toBe(KEY);
    expect(redactor.redactString(`calling with ${KEY}`)).not.toContain(KEY);
    secret.release();
  });

  it('revoke makes the secret unusable', async () => {
    const { vault } = setup();
    const ref = await vault.set({
      name: 'pw',
      scope: 'global',
      kind: 'target_password',
      value: 'hunter2hunter2',
    });
    await vault.revoke(ref.id);
    await expect(vault.reveal(ref.id)).rejects.toMatchObject({ kind: 'not_found' });
    expect((await vault.list()).secrets).toHaveLength(0);
  });

  it('refuses to save when the OS cannot encrypt', async () => {
    const { vault } = setup(fakeCipher({ available: false }));
    await expect(
      vault.set({ name: 'k', scope: 'global', kind: 'token', value: 'abc' }),
    ).rejects.toMatchObject({ kind: 'unavailable' });
  });
});

describe('hintFor', () => {
  it('shows the last 4 characters only for long keys and tokens', () => {
    expect(hintFor('ai_api_key', KEY)).toBe('…a9F2');
    expect(hintFor('token', 'short-token')).toBe('••••');
    expect(hintFor('target_password', 'a-very-long-password-1234')).toBe('••••');
    expect(hintFor('target_username', 'qa-user@example.com')).toBe('••••');
  });
});

describe('SecretVault test logins', () => {
  const createEnvironment = async (client: ReturnType<typeof setup>['client']) =>
    (
      (await client.request('projects.create', {
        name: 'Shop',
        environment: { name: 'Staging', kind: 'staging', baseUrl: 'https://shop.example.com' },
      })) as { environment: { id: string } }
    ).environment;

  it('stores the username and password as encrypted environment secrets and links them', async () => {
    const { vault, core, client } = setup();
    const environment = await createEnvironment(client);
    const credential = await vault.setTestLogin({
      environmentId: environment.id,
      label: 'Admin',
      username: 'qa-admin@example.com',
      password: 'Pa55-word-PLAINTEXT',
    });
    expect(credential).toMatchObject({ label: 'Admin', usable: true });
    const dump = JSON.stringify(core.database.sqlite.prepare('select * from secrets').all());
    expect(dump).not.toContain('Pa55-word-PLAINTEXT');
    expect(dump).not.toContain('qa-admin@example.com');
    const row = core.database.sqlite
      .prepare('select password_secret_id as id from environment_credentials')
      .get() as { id: string };
    const revealed = await vault.reveal(row.id);
    expect(revealed.value).toBe('Pa55-word-PLAINTEXT');
    revealed.release();
  });

  it('leaves nothing behind when the environment does not exist', async () => {
    const { vault, core } = setup();
    await expect(
      vault.setTestLogin({
        environmentId: '01J00000000000000000000099',
        label: 'Admin',
        username: 'u',
        password: 'p',
      }),
    ).rejects.toMatchObject({ kind: 'not_found' });
    expect(
      core.database.sqlite.prepare('select * from secrets where revoked_at is null').all(),
    ).toEqual([]);
  });
});
