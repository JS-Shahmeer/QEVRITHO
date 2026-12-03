import { ProjectCreateInput } from '@qevritho/contracts';
import { QevError } from '@qevritho/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './database.js';
import { ProjectsRepository } from './projects-repository.js';
import { SecretsRepository } from './secrets-repository.js';
import * as schema from './schema.js';

const handles: DatabaseHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.close();
});

function setup() {
  const handle = openDatabase({ path: ':memory:' });
  handles.push(handle);
  let clock = 1_000;
  const now = () => (clock += 10);
  return {
    handle,
    repo: new ProjectsRepository(handle.db, now),
    vault: new SecretsRepository(handle.db, now),
  };
}

const input = (name: string, baseUrl: string) =>
  ProjectCreateInput.parse({
    name,
    environment: { name: 'Staging', kind: 'staging', baseUrl },
  });

function kindOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof QevError ? error.kind : 'not-a-qev-error';
  }
  return undefined;
}

describe('ProjectsRepository', () => {
  it('creates a project with its first environment and lists it', () => {
    const { repo } = setup();
    const { project, environment } = repo.create(input('Shop', 'https://shop.example.com/'));
    expect(project).toMatchObject({
      name: 'Shop',
      projectType: 'website',
      platformProfile: 'generic',
    });
    expect(environment).toMatchObject({
      projectId: project.id,
      kind: 'staging',
      isProduction: false,
    });
    expect(repo.list()).toEqual([
      { ...project, environmentCount: 1, authorizedEnvironmentCount: 0 },
    ]);
  });

  it('keeps two projects isolated', () => {
    const { repo } = setup();
    const a = repo.create(input('A', 'https://a.example.com'));
    const b = repo.create(input('B', 'https://b.example.com'));
    repo.addEnvironment({
      projectId: b.project.id,
      name: 'Production',
      kind: 'production',
      baseUrl: 'https://b.example.com',
    });
    expect(repo.get(a.project.id).environments.map((e) => e.baseUrl)).toEqual([
      'https://a.example.com',
    ]);
    expect(repo.get(b.project.id).environments).toHaveLength(2);
    // An environment of B can't be run under A, even with a valid id.
    repo.attestScope({
      environmentId: b.environment.id,
      allowedOrigins: ['https://b.example.com'],
      excludedPaths: [],
      confirmAuthorized: true,
    });
    expect(kindOf(() => repo.requireRunnable(a.project.id, b.environment.id))).toBe('not_found');

    repo.delete(a.project.id, 'A');
    expect(repo.list().map((p) => p.name)).toEqual(['B']);
    expect(repo.get(b.project.id).environments[0]?.scope?.authorizationAttested).toBe(true);
  });

  it('requires the exact name to delete, then removes everything the project owns', () => {
    const { repo, vault, handle } = setup();
    const { project, environment } = repo.create(input('Shop', 'https://shop.example.com'));
    repo.attestScope({
      environmentId: environment.id,
      allowedOrigins: ['https://shop.example.com'],
      excludedPaths: ['/admin'],
      confirmAuthorized: true,
    });
    const user = vault.store({
      name: 'cred.u',
      scope: 'environment',
      scopeId: environment.id,
      kind: 'target_username',
      ciphertext: Buffer.from('enc'),
      hint: '••••',
    });
    const pass = vault.store({
      name: 'cred.p',
      scope: 'environment',
      scopeId: environment.id,
      kind: 'target_password',
      ciphertext: Buffer.from('enc'),
      hint: '••••',
    });
    repo.linkCredential({
      credentialId: '01J00000000000000000000001',
      environmentId: environment.id,
      label: 'Admin',
      usernameSecretId: user.id,
      passwordSecretId: pass.id,
    });

    expect(kindOf(() => repo.delete(project.id, 'shop'))).toBe('validation');
    expect(repo.delete(project.id, ' Shop ')).toEqual({
      dataDir: `projects/${project.id}`,
      name: 'Shop',
    });

    const db = handle.db;
    expect(db.select().from(schema.projects).all()).toEqual([]);
    expect(db.select().from(schema.environments).all()).toEqual([]);
    expect(db.select().from(schema.targetScopes).all()).toEqual([]);
    expect(db.select().from(schema.environmentCredentials).all()).toEqual([]);
    expect(db.select().from(schema.secrets).all()).toEqual([]);
  });

  it('cannot start a run until the scope is attested', () => {
    const { repo } = setup();
    const { project, environment } = repo.create(input('Shop', 'https://shop.example.com'));
    expect(kindOf(() => repo.requireRunnable(project.id, environment.id))).toBe(
      'permission_denied',
    );
    const scope = repo.attestScope({
      environmentId: environment.id,
      allowedOrigins: ['https://shop.example.com', 'https://cdn.example.com'],
      excludedPaths: ['/account/delete', '/'],
      confirmAuthorized: true,
    });
    expect(scope).toMatchObject({
      allowedOrigins: ['https://shop.example.com', 'https://cdn.example.com'],
      excludedPaths: ['/account/delete'],
      authorizationAttested: true,
      allowDestructive: false,
    });
    expect(repo.requireRunnable(project.id, environment.id)).toEqual(scope);
    expect(repo.list()[0]?.authorizedEnvironmentCount).toBe(1);
  });

  it("refuses a scope that doesn't cover the environment's own site", () => {
    const { repo } = setup();
    const { environment } = repo.create(input('Shop', 'https://shop.example.com'));
    expect(
      kindOf(() =>
        repo.attestScope({
          environmentId: environment.id,
          allowedOrigins: ['https://other.example.com'],
          excludedPaths: [],
          confirmAuthorized: true,
        }),
      ),
    ).toBe('validation');
  });

  it('withdraws the authorization when the environment moves to another site', () => {
    const { repo } = setup();
    const { project, environment } = repo.create(input('Shop', 'https://shop.example.com'));
    repo.attestScope({
      environmentId: environment.id,
      allowedOrigins: ['https://shop.example.com', 'https://www.example.com'],
      excludedPaths: [],
      confirmAuthorized: true,
    });
    // A path change on the same site, or a move to another allowed origin, keeps it.
    repo.updateEnvironment({
      environmentId: environment.id,
      baseUrl: 'https://shop.example.com/en',
    });
    repo.updateEnvironment({ environmentId: environment.id, baseUrl: 'https://www.example.com' });
    expect(repo.requireRunnable(project.id, environment.id).authorizationAttested).toBe(true);

    repo.updateEnvironment({ environmentId: environment.id, baseUrl: 'https://evil.example.net' });
    expect(kindOf(() => repo.requireRunnable(project.id, environment.id))).toBe(
      'permission_denied',
    );
  });

  it('manages environments: unique names, production flag, never deleting the last one', () => {
    const { repo } = setup();
    const { project, environment } = repo.create(input('Shop', 'https://shop.example.com'));
    const prod = repo.addEnvironment({
      projectId: project.id,
      name: 'Live',
      kind: 'production',
      baseUrl: 'https://shop.example.com',
    });
    expect(prod.isProduction).toBe(true);
    expect(
      kindOf(() =>
        repo.addEnvironment({
          projectId: project.id,
          name: 'Live',
          kind: 'staging',
          baseUrl: 'https://x.example.com',
        }),
      ),
    ).toBe('conflict');
    expect(repo.updateEnvironment({ environmentId: prod.id, kind: 'custom' }).isProduction).toBe(
      false,
    );
    expect(
      kindOf(() => {
        repo.deleteEnvironment(prod.id, 'live');
      }),
    ).toBe('validation');
    repo.deleteEnvironment(prod.id, 'Live');
    expect(
      kindOf(() => {
        repo.deleteEnvironment(environment.id, 'Staging');
      }),
    ).toBe('conflict');
  });

  it('replaces a test login with the same label and reports which secrets to revoke', () => {
    const { repo, vault } = setup();
    const { environment } = repo.create(input('Shop', 'https://shop.example.com'));
    const other = repo.create(input('Other', 'https://o.example.com')).environment;
    const store = (name: string, envId: string) =>
      vault.store({
        name,
        scope: 'environment',
        scopeId: envId,
        kind: 'target_password',
        ciphertext: Buffer.from('enc'),
        hint: '••••',
      }).id;
    const [u1, p1, u2, p2] = ['u1', 'p1', 'u2', 'p2'].map((n) => store(n, environment.id)) as [
      string,
      string,
      string,
      string,
    ];
    const first = repo.linkCredential({
      credentialId: '01J00000000000000000000001',
      environmentId: environment.id,
      label: 'Admin',
      usernameSecretId: u1,
      passwordSecretId: p1,
    });
    expect(first.credential).toMatchObject({ label: 'Admin', usable: true });
    const second = repo.linkCredential({
      credentialId: '01J00000000000000000000002',
      environmentId: environment.id,
      label: 'Admin',
      usernameSecretId: u2,
      passwordSecretId: p2,
    });
    expect(second.replacedSecretIds.sort()).toEqual([u1, p1].sort());
    expect(repo.listCredentials(environment.id).map((c) => c.id)).toEqual([
      '01J00000000000000000000002',
    ]);

    vault.revoke(p2);
    expect(repo.listCredentials(environment.id)[0]?.usable).toBe(false);
    expect(repo.deleteCredential('01J00000000000000000000002').sort()).toEqual([u2, p2].sort());

    // Secrets of another environment can't be borrowed.
    const foreign = store('f', other.id);
    expect(
      kindOf(() =>
        repo.linkCredential({
          credentialId: '01J00000000000000000000003',
          environmentId: environment.id,
          label: 'Borrowed',
          usernameSecretId: foreign,
          passwordSecretId: foreign,
        }),
      ),
    ).toBe('validation');
  });

  it('reports missing projects and environments as not found', () => {
    const { repo } = setup();
    const missing = '01J00000000000000000000099';
    expect(kindOf(() => repo.get(missing))).toBe('not_found');
    expect(kindOf(() => repo.getScope(missing))).toBe('not_found');
    expect(kindOf(() => repo.update({ projectId: missing, name: 'x' }))).toBe('not_found');
  });
});
