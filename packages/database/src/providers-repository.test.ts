import { QevError } from '@qevritho/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './database.js';
import { ProvidersRepository, type LlmCallInput } from './providers-repository.js';
import { SecretsRepository } from './secrets-repository.js';

const handles: DatabaseHandle[] = [];
afterEach(() => {
  for (const h of handles.splice(0)) h.close();
});

const DAY = 86_400_000;

function setup() {
  const handle = openDatabase({ path: ':memory:' });
  handles.push(handle);
  const clock = { t: 100 * DAY };
  const now = () => clock.t;
  const vault = new SecretsRepository(handle.db, now);
  const key = (name: string, kind: 'ai_api_key' | 'token' = 'ai_api_key') =>
    vault.store({ name, scope: 'global', kind, ciphertext: Buffer.from('enc'), hint: '…abcd' }).id;
  return { repo: new ProvidersRepository(handle.db, now), vault, key, clock };
}

function kindOf(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (error) {
    return error instanceof QevError ? error.kind : 'not-a-qev-error';
  }
  return undefined;
}

const call = (over: Partial<LlmCallInput> = {}): LlmCallInput => ({
  providerId: 'p',
  modelId: 'claude-opus-5-5',
  role: 'default',
  purpose: 'connection test',
  inputTokens: 100,
  outputTokens: 10,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costEstimateUsdMicros: 600,
  latencyMs: 900.4,
  status: 'ok',
  ...over,
});

describe('ProvidersRepository', () => {
  it('configures one provider per kind, reporting the key it replaced', () => {
    const { repo, key } = setup();
    const first = key('anthropic');
    const { provider } = repo.configure({
      kind: 'anthropic',
      displayName: 'Claude',
      secretId: first,
    });
    expect(provider).toMatchObject({ kind: 'anthropic', hasSecret: true, enabled: true });
    expect(provider.dataPolicy).toEqual({
      allowScreenshots: true,
      allowPageText: true,
      allowSourceCode: false,
    });

    const second = key('anthropic-2');
    const update = repo.configure({ kind: 'anthropic', displayName: 'Claude', secretId: second });
    expect(update.provider.id).toBe(provider.id);
    expect(update.replacedSecretId).toBe(first);
    expect(repo.list()).toHaveLength(1);
    expect(repo.secretOf(provider.id)).toEqual({ secretId: second, kind: 'anthropic' });

    // Renaming alone keeps the key.
    expect(repo.configure({ kind: 'anthropic', displayName: 'Anthropic' }).replacedSecretId).toBe(
      undefined,
    );
  });

  it('only accepts live global AI API keys, and notices a revoked key', () => {
    const { repo, key, vault } = setup();
    expect(
      kindOf(() =>
        repo.configure({ kind: 'anthropic', displayName: 'C', secretId: key('t', 'token') }),
      ),
    ).toBe('validation');
    const id = key('anthropic');
    const { provider } = repo.configure({ kind: 'anthropic', displayName: 'C', secretId: id });
    vault.revoke(id);
    expect(repo.get(provider.id)).toMatchObject({ hasSecret: false, enabled: false });
    expect(repo.secretOf(provider.id).secretId).toBeNull();
    expect(kindOf(() => repo.secretOf('01J00000000000000000000099'))).toBe('not_found');
  });

  it('stores role assignments and sets a default only once', () => {
    const { repo } = setup();
    const { provider } = repo.configure({ kind: 'anthropic', displayName: 'C' });
    expect(repo.assignDefaultIfMissing(provider.id, 'claude-opus-5-5')).toBe(true);
    expect(repo.assignDefaultIfMissing(provider.id, 'claude-haiku-5-5')).toBe(false);
    repo.assign({
      role: 'reporter',
      providerId: provider.id,
      modelId: 'claude-haiku-5-5',
      effort: 'low',
    });
    repo.assign({ role: 'reporter', providerId: provider.id, modelId: 'claude-sonnet-5-5' });
    expect(repo.assignments()).toEqual([
      { role: 'default', providerId: provider.id, modelId: 'claude-opus-5-5' },
      { role: 'reporter', providerId: provider.id, modelId: 'claude-sonnet-5-5' },
    ]);
    expect(
      kindOf(() => {
        repo.assign({ role: 'planner', providerId: '01J00000000000000000000099', modelId: 'x' });
      }),
    ).toBe('not_found');
  });

  it('totals usage overall, for the last 30 days and per model', () => {
    const { repo, clock } = setup();
    expect(repo.usage().allTime).toEqual({
      calls: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      costUsdMicros: 0,
    });
    clock.t -= 40 * DAY;
    repo.recordCall(call({ costEstimateUsdMicros: 1_000_000 }));
    clock.t += 40 * DAY;
    repo.recordCall(call({ cacheReadTokens: 50, cacheWriteTokens: 5 }));
    repo.recordCall(
      call({
        modelId: 'claude-haiku-5-5',
        status: 'error',
        errorKind: 'rate_limited',
        costEstimateUsdMicros: undefined,
      }),
    );
    const usage = repo.usage();
    expect(usage.allTime).toMatchObject({ calls: 3, costUsdMicros: 1_000_600 });
    expect(usage.last30Days).toMatchObject({
      calls: 2,
      inputTokens: 200,
      cacheReadTokens: 50,
      cacheWriteTokens: 5,
      costUsdMicros: 600,
    });
    expect(usage.byModel.map((m) => [m.modelId, m.calls])).toEqual([
      ['claude-opus-5-5', 2],
      ['claude-haiku-5-5', 1],
    ]);
    expect(usage.recent[0]).toMatchObject({
      modelId: 'claude-haiku-5-5',
      status: 'error',
      errorKind: 'rate_limited',
      latencyMs: 900,
    });
  });
});
