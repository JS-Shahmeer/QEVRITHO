# QEVRITHO — Project Status

Last updated: 2026-12-01

## Current phase

**Phase 1: Milestone 1, first autonomous web test.** Phase 0 architecture was approved by the product owner on 2026-12-01.

| Work package | Status |
|---|---|
| 1. Repo foundation | **In review** (pull request open) |
| 2–18 | Not started |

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

No application modules yet.

## Pending

- Phase 1 work packages 2–18 ([IMPLEMENTATION_ROADMAP §3](IMPLEMENTATION_ROADMAP.md)).
- Repository settings (owner action): set `main` as the default branch on GitHub.

## Open questions for the owner

- Real website for the Milestone 1 acceptance test (one you own or are authorized to test). Default until provided: the local fixture shop plus a public site built for test-automation practice.
- Code-signing certificate plan before any public distribution.

## Known bugs

None.

## Technical limitations (documented in advance)

- iOS testing requires macOS + Xcode; from Windows it will need a remote macOS host (later phase).
- Copyleft tools (k6, MobSF, Semgrep CE) will be external executables only; legal review needed before commercial release.
- Linux without a keyring cannot strongly encrypt secrets.
- Sites with aggressive bot protection may block automated testing; QEVRITHO will report this instead of bypassing it.
- TypeScript is pinned to 6.0.x because `typescript-eslint` does not yet support TypeScript 7.

## Important decisions

See [DECISIONS.md](DECISIONS.md). Highlights: vertical-slice-first roadmap; four-tier process model; Drizzle + SQLite; secrets via OS encryption with secret references never sent to the LLM; engine plugin contract with capability manifests; Claude first behind a provider-neutral interface; deterministic Scenario DSL; dark-first design system.

## Next recommended task

Phase 1, work package 2: `contracts` and `shared` packages.
