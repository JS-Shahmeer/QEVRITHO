import type { CoreChannel, CoreRequest, CoreResponse } from '@qevritho/contracts';
import { AuditRepository, SecretsRepository, type Db } from '@qevritho/database';

export type InternalHandlers = {
  [C in CoreChannel]: (request: CoreRequest<C>) => Promise<CoreResponse<C>>;
};

/**
 * Core side of the secret vault. Only ciphertext crosses into this process; every change is audited
 * with metadata only (name, kind, scope), never the value.
 */
export function createVaultHandlers(
  db: Db,
  now: () => number,
): Pick<InternalHandlers, 'vault.store' | 'vault.revoke' | 'vault.list' | 'vault.ciphertext'> {
  const repo = new SecretsRepository(db, now);
  const audit = new AuditRepository(db, undefined, now);

  return {
    'vault.store': (req) => {
      const { rotated, ...ref } = repo.store({
        name: req.name,
        scope: req.scope,
        scopeId: req.scopeId,
        kind: req.kind,
        ciphertext: Buffer.from(req.ciphertext, 'base64'),
        hint: req.hint,
      });
      audit.append({
        actor: 'user',
        action: rotated ? 'secret.rotated' : 'secret.created',
        targetType: 'secret',
        targetId: ref.id,
        details: { name: req.name, kind: req.kind, scope: req.scope },
      });
      return Promise.resolve(ref);
    },
    'vault.revoke': (req) => {
      const { name } = repo.revoke(req.secretId);
      audit.append({
        actor: 'user',
        action: 'secret.revoked',
        targetType: 'secret',
        targetId: req.secretId,
        details: { name },
      });
      return Promise.resolve({ revoked: true as const });
    },
    'vault.list': () => Promise.resolve(repo.list()),
    'vault.ciphertext': (req) => {
      const { ciphertext, kind } = repo.getCiphertext(req.secretId);
      return Promise.resolve({ ciphertext: ciphertext.toString('base64'), kind });
    },
  };
}
