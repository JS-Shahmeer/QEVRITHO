import { QevError, type QevLogger } from '@qevritho/shared';
import BetterSqlite3 from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { MIGRATIONS, type EmbeddedMigration } from './migrations.generated.js';
import * as schema from './schema.js';

export type Db = BetterSQLite3Database<typeof schema>;

export interface OpenDatabaseOptions {
  /** Database file path, or `:memory:` (tests). */
  path: string;
  logger?: QevLogger;
  /** Where pre-migration backups go. Default: `<dir of path>/backups`. */
  backupsDir?: string;
  /** Backups kept per database file. Default 5 (DATABASE_SCHEMA §4). */
  keepBackups?: number;
  /** Override for tests. */
  migrations?: readonly EmbeddedMigration[];
  now?: () => number;
}

export interface DatabaseHandle {
  readonly db: Db;
  readonly sqlite: BetterSqlite3.Database;
  /** Highest migration applied (SQLite `user_version`). */
  readonly schemaVersion: number;
  /** Path of the backup taken before migrating, if one was needed. */
  readonly backupPath: string | undefined;
  close(): void;
}

/**
 * Opens (or creates) the QEVRITHO database: WAL, foreign keys on, then applies pending migrations.
 * Each migration runs in its own transaction, so a failure leaves the database at the last good
 * version. An existing database is backed up with `VACUUM INTO` before the first pending migration.
 */
export function openDatabase(options: OpenDatabaseOptions): DatabaseHandle {
  const { path, logger, keepBackups = 5, migrations = MIGRATIONS, now = Date.now } = options;
  const inMemory = path === ':memory:';
  if (!inMemory) mkdirSync(dirname(path), { recursive: true });

  const sqlite = new BetterSqlite3(path);
  try {
    if (!inMemory) sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.pragma('busy_timeout = 5000');
    sqlite.pragma('synchronous = NORMAL');
    // Overwrite deleted content (e.g. a deleted project's secret ciphertext) instead of leaving it
    // in free pages.
    sqlite.pragma('secure_delete = ON');

    const latest = migrations.at(-1)?.version ?? 0;
    const current = sqlite.pragma('user_version', { simple: true }) as number;
    if (current > latest) {
      throw new QevError(
        'conflict',
        `This data was created by a newer version of QEVRITHO (database version ${String(current)}, this app supports ${String(latest)}). Update QEVRITHO to open it.`,
      );
    }

    const pending = migrations.filter((m) => m.version > current);
    let backupPath: string | undefined;
    if (pending.length > 0 && current > 0 && !inMemory) {
      backupPath = backup(
        sqlite,
        path,
        options.backupsDir ?? join(dirname(path), 'backups'),
        current,
        now(),
      );
      pruneBackups(dirname(backupPath), basename(path), keepBackups);
      logger?.info({ backupPath, from: current }, 'database: backed up before migrating');
    }

    for (const migration of pending) {
      const apply = sqlite.transaction(() => {
        for (const statement of splitStatements(migration.sql)) sqlite.exec(statement);
        sqlite.pragma(`user_version = ${String(migration.version)}`);
      });
      try {
        apply();
      } catch (error) {
        throw new QevError(
          'internal',
          `Database migration ${migration.tag} failed; the database was left unchanged.`,
          {
            cause: error,
          },
        );
      }
      logger?.info(
        { version: migration.version, tag: migration.tag },
        'database: migration applied',
      );
    }

    const violations = sqlite.pragma('foreign_key_check') as unknown[];
    if (violations.length > 0) {
      throw new QevError('internal', 'The database failed its integrity check.', {
        details: { foreignKeyViolations: violations.length },
      });
    }

    const db = drizzle(sqlite, { schema });
    return {
      db,
      sqlite,
      schemaVersion: Math.max(current, latest),
      backupPath,
      close: () => {
        if (sqlite.open) sqlite.close();
      },
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

/** drizzle-kit separates statements with this marker. */
function splitStatements(sql: string): string[] {
  return sql
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function backup(
  sqlite: BetterSqlite3.Database,
  dbPath: string,
  dir: string,
  version: number,
  at: number,
): string {
  mkdirSync(dir, { recursive: true });
  const stamp = new Date(at).toISOString().replace(/[:.]/g, '-');
  const target = join(dir, `${basename(dbPath)}.v${String(version)}.${stamp}.bak`);
  sqlite.prepare('VACUUM INTO ?').run(target);
  return target;
}

function pruneBackups(dir: string, dbName: string, keep: number): void {
  const prefix = `${dbName}.v`;
  const backups = readdirSync(dir)
    .filter((name) => name.startsWith(prefix) && name.endsWith('.bak'))
    .sort((a, b) => stampOf(a).localeCompare(stampOf(b)));
  for (const name of backups.slice(0, Math.max(0, backups.length - keep))) {
    rmSync(join(dir, name), { force: true });
  }
}

/** Sort backups by timestamp, not by version text (v10 vs v9). */
function stampOf(name: string): string {
  return name.split('.').at(-2) ?? name;
}
