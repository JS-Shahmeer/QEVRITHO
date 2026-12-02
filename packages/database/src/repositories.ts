import { defaultRedactor, newId, type Redactor } from '@qevritho/shared';
import { desc, eq } from 'drizzle-orm';
import type { Db } from './database.js';
import { appSettings, auditLog } from './schema.js';

/** Key/value application settings, stored as JSON. */
export class SettingsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  get(key: string): unknown {
    const row = this.db.select().from(appSettings).where(eq(appSettings.key, key)).get();
    return row === undefined ? undefined : (JSON.parse(row.valueJson) as unknown);
  }

  set(key: string, value: unknown): void {
    const valueJson = JSON.stringify(value);
    const updatedAt = this.now();
    this.db
      .insert(appSettings)
      .values({ key, valueJson, updatedAt })
      .onConflictDoUpdate({ target: appSettings.key, set: { valueJson, updatedAt } })
      .run();
  }

  /** Sets `key` only if it is absent; returns the stored value either way. */
  getOrInit<T>(key: string, init: () => T): T {
    return this.db.transaction(() => {
      const existing = this.get(key);
      if (existing !== undefined) return existing as T;
      const value = init();
      this.set(key, value);
      return value;
    });
  }

  delete(key: string): void {
    this.db.delete(appSettings).where(eq(appSettings.key, key)).run();
  }
}

export type AuditActor = 'user' | 'agent' | 'system';

export interface AuditEntryInput {
  actor: AuditActor;
  /** Dotted verb, e.g. `secret.created`, `scope.attested`, `run.started`. */
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
}

/** Append-only audit log. Details always pass through the redactor first (never secret values). */
export class AuditRepository {
  constructor(
    private readonly db: Db,
    private readonly redactor: Redactor = defaultRedactor,
    private readonly now: () => number = Date.now,
  ) {}

  append(entry: AuditEntryInput): string {
    const id = newId();
    this.db
      .insert(auditLog)
      .values({
        id,
        at: this.now(),
        actor: entry.actor,
        action: entry.action,
        targetType: entry.targetType ?? null,
        targetId: entry.targetId ?? null,
        detailsJson: JSON.stringify(this.redactor.redact(entry.details ?? {})),
      })
      .run();
    return id;
  }

  recent(limit = 50) {
    return this.db
      .select()
      .from(auditLog)
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(limit)
      .all();
  }
}
