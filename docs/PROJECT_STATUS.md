# QEVRITHO — Project Status

Last updated: 2026-12-01

## Current phase

**Phase 1: Milestone 1, first autonomous web test.** Phase 0 architecture was approved by the product owner on 2026-12-01.

| Work package | Status |
|---|---|
| 1. Repo foundation | **Done** (PR #1, merged 2026-12-01) |
| 2. Contracts & shared | **Done** (PR #2, merged 2026-12-01) |
| 3. Hardened Electron shell | **Done** (PR #3, merged 2026-12-01) |
| 4. Core service & RPC | **In progress** (code and tests complete on the working branch; pull request not opened yet, paused by the owner) |
| 5–18 | Not started |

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
| `apps/desktop` | Hardened Electron 45 shell: `app://` protocol with traversal guard, strict CSP, sandboxed preload exposing only `invoke`/`subscribe`, validated single-channel IPC gateway, navigation/permission/window guards, Electron fuses for packaged builds. Only `app.info` and `core.health` are wired; other channels answer "not implemented yet". Core supervisor restarts a crashed core with backoff and gives up after repeated crashes; UI shows a crash/recovery banner. 35 unit tests + 15 end-to-end tests that launch the real app |
| `packages/core-service` | Core service for the `utilityProcess`: re-validates every request and response, `core.health`, job queue skeleton with cancellation and graceful shutdown; 15 tests |

## Pending

- Phase 1 work packages 4–18 ([IMPLEMENTATION_ROADMAP §3](IMPLEMENTATION_ROADMAP.md)).

## Open questions for the owner

- Real website for the Milestone 1 acceptance test (one you own or are authorized to test). Default until provided: the local fixture shop plus a public site built for test-automation practice.
- Code-signing certificate plan before any public distribution.

## Known bugs

None.

## Known gaps

- The renderer bundle (about 570 kB) is production React but not minified, which electron-vite does by default. Loading is local, so this is acceptable for now; bundle budgets come with the UI foundation (work package 7).

## Technical limitations (documented in advance)

- iOS testing requires macOS + Xcode; from Windows it will need a remote macOS host (later phase).
- Copyleft tools (k6, MobSF, Semgrep CE) will be external executables only; legal review needed before commercial release.
- Linux without a keyring cannot strongly encrypt secrets.
- Sites with aggressive bot protection may block automated testing; QEVRITHO will report this instead of bypassing it.
- TypeScript is pinned to 6.0.x because `typescript-eslint` does not yet support TypeScript 7.

## Important decisions

See [DECISIONS.md](DECISIONS.md). Highlights: vertical-slice-first roadmap; four-tier process model; Drizzle + SQLite; secrets via OS encryption with secret references never sent to the LLM; engine plugin contract with capability manifests; Claude first behind a provider-neutral interface; deterministic Scenario DSL; dark-first design system.

## Next recommended task

Open the pull request for work package 4 (core service), merge it when CI is green, then work package 5: database (Drizzle + better-sqlite3).
