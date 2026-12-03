import { QevError } from '@qevritho/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './database.js';
import { SecretsRepository } from './secrets-repository.js';
import * as schema from './schema.js';

const handles: DatabaseHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.close();
});

function setup() {
  const handle = openDatabase({ path: ':memory:' });
  handles.push(handle);
  let clock = 100;
  const repo = new SecretsRepository(handle.db, () => (clock += 10));
  return { repo, handle };
}

const cipher = (s: string) => Buffer.from(`enc:${s}`);

describe('SecretsRepository', () => {
  it('stores ciphertext and lists metadata without it', () => {
    const { repo } = setup();
    const ref = repo.store({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext: cipher('k1'),
      hint: '…k1k1',
    });
    expect(ref).toMatchObject({ name: 'anthropic', hint: '…k1k1', rotated: false });
    const [summary] = repo.list();
    expect(summary).toEqual({
      id: ref.id,
      name: 'anthropic',
      hint: '…k1k1',
      createdAt: ref.createdAt,
      scope: 'global',
      kind: 'ai_api_key',
    });
    expect(JSON.stringify(repo.list())).not.toContain('enc:');
  });

  it('rotates an existing name in place, keeping the id (also for global secrets)', () => {
    const { repo } = setup();
    const first = repo.store({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext: cipher('old'),
      hint: '…old1',
    });
    const second = repo.store({
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext: cipher('new'),
      hint: '…new1',
    });
    expect(second).toMatchObject({ id: first.id, rotated: true, hint: '…new1' });
    expect(repo.list()).toHaveLength(1);
    expect(repo.list()[0]?.rotatedAt).toBeDefined();
    expect(repo.getCiphertext(first.id).ciphertext.toString()).toBe('enc:new');
  });

  it('revoke wipes the ciphertext; the name can then be reused', () => {
    const { repo, handle } = setup();
    const ref = repo.store({
      name: 'token',
      scope: 'global',
      kind: 'token',
      ciphertext: cipher('t'),
      hint: '••••',
    });
    repo.revoke(ref.id);
    expect(repo.list()).toHaveLength(0);
    expect(() => repo.getCiphertext(ref.id)).toThrow(QevError);
    expect(() => repo.revoke(ref.id)).toThrow(/already revoked/);
    const row = handle.sqlite
      .prepare('select ciphertext, revoked_at from secrets where id = ?')
      .get(ref.id) as { ciphertext: Buffer; revoked_at: number };
    expect(row.ciphertext.length).toBe(0);
    expect(row.revoked_at).toBeGreaterThan(0);
    const again = repo.store({
      name: 'token',
      scope: 'global',
      kind: 'token',
      ciphertext: cipher('t2'),
      hint: '••••',
    });
    expect(again.id).not.toBe(ref.id);
  });

  it('scopes secrets to a project and checks the project exists', () => {
    const { repo, handle } = setup();
    const projectId = '01J00000000000000000000001';
    expect(() =>
      repo.store({
        name: 'pw',
        scope: 'project',
        scopeId: projectId,
        kind: 'target_password',
        ciphertext: cipher('p'),
        hint: '••••',
      }),
    ).toThrow(/does not exist/);
    handle.db
      .insert(schema.projects)
      .values({
        id: projectId,
        name: 'Shop',
        projectType: 'website',
        dataDir: 'p',
        createdAt: 1,
        updatedAt: 1,
      })
      .run();
    const ref = repo.store({
      name: 'pw',
      scope: 'project',
      scopeId: projectId,
      kind: 'target_password',
      ciphertext: cipher('p'),
      hint: '••••',
    });
    repo.revoke(ref.id);
    // The revoked row would otherwise block the unique index for project secrets.
    expect(() =>
      repo.store({
        name: 'pw',
        scope: 'project',
        scopeId: projectId,
        kind: 'target_password',
        ciphertext: cipher('p2'),
        hint: '••••',
      }),
    ).not.toThrow();
    expect(repo.list()[0]).toMatchObject({ scope: 'project', scopeId: projectId });
  });

  it('validates scope ownership', () => {
    const { repo } = setup();
    expect(() =>
      repo.store({
        name: 'x',
        scope: 'global',
        scopeId: '01J00000000000000000000001',
        kind: 'other',
        ciphertext: cipher('x'),
        hint: '••••',
      }),
    ).toThrow(/global secret/);
    expect(() =>
      repo.store({
        name: 'x',
        scope: 'environment',
        kind: 'other',
        ciphertext: cipher('x'),
        hint: '••••',
      }),
    ).toThrow(/needs the environment/);
  });

  it('records when a secret was last used', () => {
    const { repo } = setup();
    const ref = repo.store({
      name: 'k',
      scope: 'global',
      kind: 'token',
      ciphertext: cipher('k'),
      hint: '••••',
    });
    expect(repo.list()[0]?.lastUsedAt).toBeUndefined();
    repo.getCiphertext(ref.id);
    expect(repo.list()[0]?.lastUsedAt).toBeGreaterThan(0);
  });
});
