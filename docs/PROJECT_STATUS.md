# QEVRITHO — Project Status

Last updated: 2026-12-04

## Current phase

**Phase 1: Milestone 1, first autonomous web test.** Phase 0 architecture was approved by the product owner on 2026-12-01.

| Work package | Status |
|---|---|
| 1. Repo foundation | **Done** (PR #1, merged 2026-12-01) |
| 2. Contracts & shared | **Done** (PR #2, merged 2026-12-01) |
| 3. Hardened Electron shell | **Done** (PR #3, merged 2026-12-01) |
| 4. Core service & RPC | **Done** (PR #4, merged 2026-12-02) |
| 5. Database | **Done** (PR #5, merged 2026-12-02) |
| 6. Secret vault | **Done** (PR #6, merged 2026-12-03) |
| 7. UI foundation (dark) | **Done** (PR #7, merged 2026-12-03) |
| 8. Projects, environments, scope | **In review** (pull request open) |
| 9–18 | Not started |

## Completed

| Item | Notes |
|---|---|
| Phase 0: specification review | 17 weaknesses identified with recommendations ([DECISIONS](DECISIONS.md) Part 1) |
| Phase 0: architecture decisions | ADR-001 … ADR-017 accepted |
| Phase 0: architecture documents | PRODUCT_SPECIFICATION, SYSTEM_ARCHITECTURE, AI_AGENT_ARCHITECTURE, TESTING_ENGINE_ARCHITECTURE, DATABASE_SCHEMA, SECURITY_ARCHITECTURE, DESIGN_SYSTEM, IMPLEMENTATION_ROADMAP |

## Completed modules

| Module | Notes |
|---|---|
| `tools/repo-checks` | Package conventions, Windows path-length guard, forbidden secret files; 9 unit tests |
| `packages/contracts` | Entities, run lifecycle and budgets, findings and evidence, Scenario DSL v1, AI provider and engine contracts, IPC channel allowlist; 44 unit tests |
| `packages/shared` | Redactor, redacting logger, error and Result types, ULIDs, cross-platform process-tree kill, typed RPC client/server over message ports; 35 tests incl. planted-secret and real process-tree tests |
| `apps/desktop` | Hardened Electron 45 shell: `app://` protocol with traversal guard, strict CSP, sandboxed preload exposing only `invoke`/`subscribe`, validated single-channel IPC gateway, navigation/permission/window guards, Electron fuses for packaged builds. Wired: `app.info`, `core.health`, `secrets.*`, and projects, environments, scope and test logins (forwarded to the core); secret vault in main encrypts with Electron safeStorage (DPAPI on Windows) and only ciphertext reaches the core; other channels answer "not implemented yet". Core supervisor restarts a crashed core with backoff and gives up after repeated crashes. **UI foundation:** dark design tokens mapped into Tailwind 4, locally bundled Inter and JetBrains Mono, Radix-based components, app shell (collapsible sidebar with the 9 Milestone 1 screens, top bar with core status, Ctrl+K command palette), hash router with per-screen error boundaries, TanStack Query for bridge data and Zustand for UI state, explicit empty/loading/error/unavailable/not-implemented states, `/dev/ui` component gallery in development builds only. Every screen reads its real channel and says which work package delivers what isn't built. 96 unit tests (incl. 55 token contrast checks) + 26 end-to-end tests that launch the real app |
| `packages/core-service` | Core service for the `utilityProcess`: re-validates every request and response, `core.health` (incl. database version), opens the database at start-up, job queue skeleton with cancellation and graceful shutdown, project/scope handlers with audit; 22 tests |
| `packages/database` | SQLite via Drizzle + better-sqlite3: all 29 milestone 1 tables, embedded migrations with backup-before-migrate (last 5 kept), secure delete on, settings, audit, secrets and projects repositories (projects, environments, scope attestation, test-login references, run gate); 25 tests. End-to-end tests prove data survives an app restart |
| Projects (work package 8) | Create-project wizard (site and environment, allowed sites and never-visit paths, authorization statement, optional test login), project page with environments, scope editing, test logins, rename and delete (typing the name to confirm, which also removes its data folder). Changing an environment to a site outside its scope withdraws the authorization. Runs refuse to start without attestation. Every change is audit-logged without secret values |

## Pending

- Phase 1 work packages 9–18 ([IMPLEMENTATION_ROADMAP §3](IMPLEMENTATION_ROADMAP.md)).

## Open questions for the owner

- Real website for the Milestone 1 acceptance test (one you own or are authorized to test). Default until provided: the local fixture shop plus a public site built for test-automation practice.
- Code-signing certificate plan before any public distribution.

## Known bugs

None.

## Known gaps

- If the database cannot be opened (for example it was written by a newer QEVRITHO), the core exits, the supervisor retries, then the UI shows "could not be restarted" without the reason. Passing the reason to a recovery screen is moved to first-run checks (work package 17), because the core status event doesn't carry it yet.
- The command palette only navigates between screens; actions join it as features land.
- `runs.start` only enforces the authorization gate so far; starting a run answers "not implemented yet" until work package 13.
- Scope policy switches (allow state-changing, sensitive or destructive actions) exist in the data model but have no UI yet; they stay off (the safe default) until the safety work package (12).
- Packaged-app check of the native SQLite binary happens with the installer (work package 17); the ASAR unpack rule is already in place.
- The renderer bundle is minified (about 460 kB of JavaScript). No size budget is enforced in CI yet.

## Technical limitations (documented in advance)

- iOS testing requires macOS + Xcode; from Windows it will need a remote macOS host (later phase).
- Copyleft tools (k6, MobSF, Semgrep CE) will be external executables only; legal review needed before commercial release.
- Linux without a keyring cannot strongly encrypt secrets.
- Sites with aggressive bot protection may block automated testing; QEVRITHO will report this instead of bypassing it.
- TypeScript is pinned to 6.0.x because `typescript-eslint` does not yet support TypeScript 7.

## Important decisions

See [DECISIONS.md](DECISIONS.md). Highlights: vertical-slice-first roadmap; four-tier process model; Drizzle + SQLite; secrets via OS encryption with secret references never sent to the LLM; engine plugin contract with capability manifests; Claude first behind a provider-neutral interface; deterministic Scenario DSL; dark-first design system.

## Next recommended task

Work package 9: Claude provider (adapter, connection test, usage recording, AI Models screen).
