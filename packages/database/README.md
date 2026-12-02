# @qevritho/database

Local SQLite storage for QEVRITHO ([DATABASE_SCHEMA](../../docs/DATABASE_SCHEMA.md), ADR-003). Only the
core service process opens the database (single writer).

| Module                    | Contents                                                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `schema`                  | Drizzle definitions for all 29 milestone 1 tables, with foreign keys, cascades and the indexes from the schema document        |
| `database`                | `openDatabase`: WAL, foreign keys on, embedded migrations (one transaction each), `VACUUM INTO` backup first, keeps the last 5 |
| `repositories`            | `SettingsRepository` (JSON key/value), `AuditRepository` (append-only, details redacted). More arrive with their work packages |
| `migrations.generated.ts` | SQL migrations embedded as data, so the packaged app needs no migrations folder on disk                                        |

## Changing the schema

1. Edit `src/schema.ts`.
2. Run `pnpm --filter @qevritho/database db:generate`. drizzle-kit writes a new SQL file in `drizzle/`
   and the script re-embeds it.
3. Commit both. A unit test fails if the embedded copy is stale, and another fails if a table or
   column in the schema is missing from the migrated database.

## Native driver

`better-sqlite3` 13 ships N-API prebuilds for Windows, macOS and Linux, so the same binary loads in
Node (tests) and in Electron (the core process) with no rebuild step. The packaged app unpacks `*.node`
files from the ASAR (`apps/desktop/electron-builder.yml`).

## Deviations from the schema document

- `secrets` uniqueness: SQLite treats NULLs as distinct in unique indexes, so the index only dedupes
  project and environment secrets. The secrets repository (work package 6) enforces unique global names.
- `llm_calls.cost_estimate_usd_micros` stores cost as an integer number of millionths of a dollar to
  avoid floating-point rounding.
