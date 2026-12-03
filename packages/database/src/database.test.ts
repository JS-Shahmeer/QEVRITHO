import { QevError } from '@qevritho/shared';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { SQLiteTable } from 'drizzle-orm/sqlite-core';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase, type DatabaseHandle } from './database.js';
import { MIGRATIONS } from './migrations.generated.js';
import { AuditRepository, SettingsRepository } from './repositories.js';
import * as schema from './schema.js';

const dirs: string[] = [];
const handles: DatabaseHandle[] = [];

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'qev-db-'));
  dirs.push(dir);
  return dir;
}

function open(options: Parameters<typeof openDatabase>[0]): DatabaseHandle {
  const handle = openDatabase(options);
  handles.push(handle);
  return handle;
}

afterEach(() => {
  for (const h of handles.splice(0)) h.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const tables = (Object.values(schema) as unknown[]).filter((v): v is SQLiteTable =>
  is(v, SQLiteTable),
);

const ulid = (n: number) => `01J${String(n).padStart(23, '0')}`;

describe('embedded migrations', () => {
  it('match the SQL files drizzle-kit generated', () => {
    const journal = JSON.parse(
      readFileSync(join(import.meta.dirname, '..', 'drizzle', 'meta', '_journal.json'), 'utf8'),
    ) as {
      entries: { tag: string }[];
    };
    expect(MIGRATIONS.map((m) => m.tag)).toEqual(journal.entries.map((e) => e.tag));
    for (const migration of MIGRATIONS) {
      const sql = readFileSync(
        join(import.meta.dirname, '..', 'drizzle', `${migration.tag}.sql`),
        'utf8',
      );
      expect(migration.sql, `${migration.tag} is stale: run pnpm db:generate`).toBe(
        sql.replace(/\r\n/g, '\n'),
      );
    }
  });
});

// These tests use real files (WAL, fsync, VACUUM INTO backups). Windows CI disks vary a lot: the
// backup test took 0.5 s on one run and 11 s on another, so the 5 s default timeout is too tight.
describe('openDatabase', { timeout: 30_000 }, () => {
  it('creates every milestone 1 table with the columns the schema declares', () => {
    const { sqlite, schemaVersion } = open({ path: ':memory:' });
    expect(schemaVersion).toBe(MIGRATIONS.length);
    const actual = (
      sqlite
        .prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'")
        .all() as { name: string }[]
    )
      .map((r) => r.name)
      .sort();
    expect(actual).toEqual(tables.map((t) => getTableName(t)).sort());
    expect(actual).toHaveLength(29);
    for (const table of tables) {
      const columns = (
        sqlite.prepare(`pragma table_info(${getTableName(table)})`).all() as { name: string }[]
      )
        .map((c) => c.name)
        .sort();
      const declared = Object.values(getTableColumns(table))
        .map((c) => c.name)
        .sort();
      expect(columns, getTableName(table)).toEqual(declared);
    }
  });

  it('turns on WAL, foreign keys and secure delete for a file database', () => {
    const { sqlite } = open({ path: join(tempDir(), 'qevritho.db') });
    expect(sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(sqlite.pragma('secure_delete', { simple: true })).toBe(1);
  });

  it('keeps data across restarts without re-running migrations or backing up', () => {
    const path = join(tempDir(), 'qevritho.db');
    const first = open({ path });
    new SettingsRepository(first.db).set('first_started_at', 1234);
    first.close();

    const second = open({ path });
    expect(second.backupPath).toBeUndefined();
    expect(new SettingsRepository(second.db).get('first_started_at')).toBe(1234);
  });

  it('backs up an existing database before a new migration, keeping the last 5', () => {
    const dir = tempDir();
    const path = join(dir, 'qevritho.db');
    open({ path }).close();
    let clock = Date.UTC(2026, 0, 1);
    const extra = (v: number) => ({
      version: v,
      tag: `000${String(v)}_extra`,
      sql: `CREATE TABLE extra_${String(v)} (id text);`,
    });
    let migrations = [...MIGRATIONS];
    for (let v = MIGRATIONS.length + 1; v <= MIGRATIONS.length + 7; v++) {
      migrations = [...migrations, extra(v)];
      clock += 60_000;
      const handle = open({ path, migrations, now: () => clock });
      expect(handle.backupPath).toBeDefined();
      expect(existsSync(handle.backupPath ?? '')).toBe(true);
      expect(handle.schemaVersion).toBe(v);
      handle.close();
    }
    const backups = readdirSync(join(dir, 'backups'));
    expect(backups).toHaveLength(5);
    expect(backups.some((b) => b.includes(`.v${String(MIGRATIONS.length + 6)}.`))).toBe(true);
    expect(backups.some((b) => b.includes(`.v${String(MIGRATIONS.length)}.`))).toBe(false);
  });

  it('rolls back a failing migration and leaves the version unchanged', () => {
    const path = join(tempDir(), 'qevritho.db');
    open({ path }).close();
    const broken = [
      ...MIGRATIONS,
      {
        version: MIGRATIONS.length + 1,
        tag: 'broken',
        sql: 'CREATE TABLE half_done (id text);--> statement-breakpoint\nTHIS IS NOT SQL;',
      },
    ];
    expect(() => openDatabase({ path, migrations: broken })).toThrow(/migration broken failed/);
    const again = open({ path });
    expect(again.schemaVersion).toBe(MIGRATIONS.length);
    expect(
      again.sqlite.prepare("select count(*) n from sqlite_master where name = 'half_done'").get(),
    ).toEqual({ n: 0 });
  });

  it('refuses a database written by a newer version of the app', () => {
    const path = join(tempDir(), 'qevritho.db');
    const handle = open({ path });
    handle.sqlite.pragma('user_version = 999');
    handle.close();
    let error: unknown;
    try {
      openDatabase({ path });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(QevError);
    expect((error as QevError).kind).toBe('conflict');
    expect((error as QevError).message).toMatch(/newer version/);
  });

  it('enforces foreign keys and cascades project deletion', () => {
    const { db, sqlite } = open({ path: ':memory:' });
    const now = 1;
    db.insert(schema.projects)
      .values({
        id: ulid(1),
        name: 'Shop',
        projectType: 'website',
        dataDir: 'p1',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    db.insert(schema.environments)
      .values({
        id: ulid(2),
        projectId: ulid(1),
        name: 'staging',
        kind: 'staging',
        baseUrl: 'https://staging.example',
        createdAt: now,
        updatedAt: now,
      })
      .run();
    expect(() =>
      db
        .insert(schema.environments)
        .values({
          id: ulid(3),
          projectId: ulid(99),
          name: 'x',
          kind: 'custom',
          baseUrl: 'https://x.example',
          createdAt: now,
          updatedAt: now,
        })
        .run(),
    ).toThrow(/FOREIGN KEY/);
    sqlite.prepare('delete from projects where id = ?').run(ulid(1));
    expect(db.select().from(schema.environments).all()).toHaveLength(0);
  });
});

describe('repositories', () => {
  it('settings: set, overwrite, getOrInit and delete', () => {
    const { db } = open({ path: ':memory:' });
    const settings = new SettingsRepository(db, () => 5);
    expect(settings.get('theme')).toBeUndefined();
    settings.set('theme', 'dark');
    settings.set('theme', { mode: 'light' });
    expect(settings.get('theme')).toEqual({ mode: 'light' });
    expect(settings.getOrInit('first', () => 1)).toBe(1);
    expect(settings.getOrInit('first', () => 2)).toBe(1);
    settings.delete('theme');
    expect(settings.get('theme')).toBeUndefined();
  });

  it('audit log redacts secret values before storing them', () => {
    const { db } = open({ path: ':memory:' });
    const audit = new AuditRepository(db);
    audit.append({
      actor: 'user',
      action: 'secret.created',
      targetType: 'secret',
      targetId: ulid(7),
      details: {
        apiKey: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123',
        note: 'Bearer abc.def.ghi',
      },
    });
    const [entry] = audit.recent();
    expect(entry?.action).toBe('secret.created');
    expect(entry?.detailsJson).not.toContain('sk-ant-api03');
    expect(entry?.detailsJson).not.toContain('abc.def.ghi');
  });
});
