import type { SecretRef, SecretSummary } from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { Db } from './database.js';
import { secrets } from './schema.js';

export type SecretScope = 'global' | 'project' | 'environment';
export type SecretKind = 'ai_api_key' | 'target_password' | 'target_username' | 'token' | 'other';

export interface StoreSecretInput {
  name: string;
  scope: SecretScope;
  scopeId?: string | undefined;
  kind: SecretKind;
  /** OS-encrypted bytes. This repository never sees or stores plaintext. */
  ciphertext: Buffer;
  hint: string;
}

/**
 * Secret rows (SECURITY_ARCHITECTURE §4.2). Stores ciphertext produced by main's vault; one active
 * secret per (scope, owner, name). Storing an existing name rotates it in place, keeping its id so
 * references stay valid. Revoking wipes the ciphertext immediately.
 */
export class SecretsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  store(input: StoreSecretInput): SecretRef & { rotated: boolean } {
    const owner = ownerColumns(input.scope, input.scopeId);
    const at = this.now();
    return this.db.transaction((tx) => {
      const sameKey = and(
        eq(secrets.scope, input.scope),
        owner.projectId === null
          ? isNull(secrets.projectId)
          : eq(secrets.projectId, owner.projectId),
        owner.environmentId === null
          ? isNull(secrets.environmentId)
          : eq(secrets.environmentId, owner.environmentId),
        eq(secrets.name, input.name),
      );
      const active = tx
        .select({ id: secrets.id, createdAt: secrets.createdAt })
        .from(secrets)
        .where(and(sameKey, isNull(secrets.revokedAt)))
        .get();
      if (active !== undefined) {
        tx.update(secrets)
          .set({
            ciphertext: input.ciphertext,
            fingerprint: input.hint,
            kind: input.kind,
            rotatedAt: at,
          })
          .where(eq(secrets.id, active.id))
          .run();
        return {
          id: active.id,
          name: input.name,
          hint: input.hint,
          createdAt: active.createdAt,
          rotated: true,
        };
      }
      // A revoked row with the same name would block the unique index; it holds no secret any more.
      tx.delete(secrets)
        .where(and(sameKey, isNotNull(secrets.revokedAt)))
        .run();
      const id = newId();
      try {
        tx.insert(secrets)
          .values({
            id,
            name: input.name,
            scope: input.scope,
            ...owner,
            kind: input.kind,
            ciphertext: input.ciphertext,
            fingerprint: input.hint,
            createdAt: at,
          })
          .run();
      } catch (error) {
        if (error instanceof Error && error.message.includes('FOREIGN KEY')) {
          throw new QevError(
            'not_found',
            `The ${input.scope} this secret belongs to does not exist.`,
          );
        }
        throw error;
      }
      return { id, name: input.name, hint: input.hint, createdAt: at, rotated: false };
    });
  }

  list(): SecretSummary[] {
    return this.db
      .select()
      .from(secrets)
      .where(isNull(secrets.revokedAt))
      .orderBy(asc(secrets.name), asc(secrets.createdAt))
      .all()
      .map((row) => {
        const scopeId = row.projectId ?? row.environmentId;
        return {
          id: row.id,
          name: row.name,
          hint: row.fingerprint,
          createdAt: row.createdAt,
          scope: row.scope,
          kind: row.kind,
          ...(scopeId === null ? {} : { scopeId }),
          ...(row.rotatedAt === null ? {} : { rotatedAt: row.rotatedAt }),
          ...(row.lastUsedAt === null ? {} : { lastUsedAt: row.lastUsedAt }),
        };
      });
  }

  /** For main's vault only (just-in-time decryption). Records the use. */
  getCiphertext(secretId: string): { ciphertext: Buffer; kind: SecretKind; name: string } {
    const row = this.db
      .select({ ciphertext: secrets.ciphertext, kind: secrets.kind, name: secrets.name })
      .from(secrets)
      .where(and(eq(secrets.id, secretId), isNull(secrets.revokedAt)))
      .get();
    if (row === undefined)
      throw new QevError('not_found', 'That secret does not exist or was revoked.');
    this.db.update(secrets).set({ lastUsedAt: this.now() }).where(eq(secrets.id, secretId)).run();
    return row;
  }

  /** Wipes the ciphertext and marks the secret revoked. */
  revoke(secretId: string): { name: string } {
    const row = this.db
      .select({ name: secrets.name })
      .from(secrets)
      .where(and(eq(secrets.id, secretId), isNull(secrets.revokedAt)))
      .get();
    if (row === undefined)
      throw new QevError('not_found', 'That secret does not exist or was already revoked.');
    this.db
      .update(secrets)
      .set({ ciphertext: Buffer.alloc(0), revokedAt: this.now() })
      .where(eq(secrets.id, secretId))
      .run();
    return row;
  }
}

function ownerColumns(
  scope: SecretScope,
  scopeId: string | undefined,
): { projectId: string | null; environmentId: string | null } {
  if (scope === 'global') {
    if (scopeId !== undefined)
      throw new QevError(
        'validation',
        'A global secret cannot belong to a project or environment.',
      );
    return { projectId: null, environmentId: null };
  }
  if (scopeId === undefined)
    throw new QevError('validation', `A ${scope} secret needs the ${scope} it belongs to.`);
  return scope === 'project'
    ? { projectId: scopeId, environmentId: null }
    : { projectId: null, environmentId: scopeId };
}
