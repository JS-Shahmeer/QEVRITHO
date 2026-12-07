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
| 8. Projects, environments, scope | **Done** (PR #8, merged 2026-12-03) |
| 9. Claude provider | **Done** (PR #9, merged 2026-12-04) |
| 10. Engine SDK & browser engine | **Done** (PR #10, merged 2026-12-04) |
| 11. Evidence store | **Done** (PR #11, merged 2026-12-04) |
| 12. Safety | **Done** (PR #12, merged 2026-12-04) |
| 13–18 | Not started |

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
| `packages/shared` | Redactor, redacting logger, error and Result types, ULIDs, cross-platform process-tree kill and descendant listing, typed RPC client/server over message ports; 35 tests incl. planted-secret and real process-tree tests |
| `apps/desktop` | Hardened Electron 45 shell: `app://` and `qev-evidence://` protocols with traversal guards, strict CSP, sandboxed preload exposing only `invoke`/`subscribe`, validated single-channel IPC gateway, navigation/permission/window guards, Electron fuses for packaged builds. Wired: `app.info`, `core.health`, `secrets.*`, and projects, environments, scope and test logins (forwarded to the core); secret vault in main encrypts with Electron safeStorage (DPAPI on Windows) and only ciphertext reaches the core; other channels answer "not implemented yet". Core supervisor restarts a crashed core with backoff and gives up after repeated crashes. **UI foundation:** dark design tokens mapped into Tailwind 4, locally bundled Inter and JetBrains Mono, Radix-based components, app shell (collapsible sidebar with the 9 Milestone 1 screens, top bar with core status, Ctrl+K command palette), hash router with per-screen error boundaries, TanStack Query for bridge data and Zustand for UI state, explicit empty/loading/error/unavailable/not-implemented states, `/dev/ui` component gallery in development builds only. Every screen reads its real channel and says which work package delivers what isn't built. 96 unit tests (incl. 55 token contrast checks) + 26 end-to-end tests that launch the real app |
| `packages/core-service` | Core service for the `utilityProcess`: re-validates every request and response, `core.health` (incl. database version), opens the database at start-up, job queue skeleton with cancellation and graceful shutdown, project/scope handlers, AI provider handlers (configuration, role assignments, usage, connection test) with audit, run and evidence handlers (list runs, list and read evidence, locate an evidence file for main, ingest service for the orchestrator), and the safety service (a gate per environment from its scope, production flag, switches and platform; approval requests with audit and a live event); 34 tests |
| `packages/database` | SQLite via Drizzle + better-sqlite3: all 29 milestone 1 tables, embedded migrations with backup-before-migrate (last 5 kept), secure delete on, settings, audit, secrets and projects repositories (projects, environments, scope attestation, test-login references, run gate), providers repository (providers, role assignments, `llm_calls` usage ledger with cache-write tokens, migration 2), runs repository (read-only runs and their evidence records, evidence labels in migration 3) and approvals repository (requests decided once, expiry when a run ends) plus environment safety switches; 37 tests. End-to-end tests prove data survives an app restart |
| `packages/ai-providers` | Provider-neutral LLM layer: Claude model catalog with list prices, cost estimates in micro-dollars, role router with capability checks, usage recording that logs every call exactly once, and the Claude adapter (the only module importing `@anthropic-ai/sdk`): streaming, adaptive thinking with effort, structured outputs, automatic prompt caching, tool calls, server-side refusal fallback, untrusted-content wrapping, error mapping with retries, fixed base URL so an environment variable can't redirect the key; 16 tests with a fake API, no network |
| `packages/engine-sdk` | Engine contract (capabilities with input schemas, sessions, events, results), scope checker (origins, never-visit paths with case, encoding and slash normalisation), result builder, retryable error kinds, and the worker host: each engine runs in its own child process speaking line-delimited JSON over stdio, with cancel, then kill after a grace period, and a shutdown that leaves no orphaned processes; 12 tests |
| `packages/evidence` | Content-addressed evidence store under each project's folder: ingest from an engine's run folder (refuses paths outside it and symbolic links), HAR files stored without cookies or credential headers, text evidence redacted, traces kept but marked never-exportable, identical files stored once, lookup that refuses any stored path outside the project's evidence folder, and a retention stub (classes and what a policy would remove; nothing is deleted automatically yet); 19 tests |
| Evidence (work package 11) | A project page lists its runs; a run page shows its screenshots and lets you open its logs and network recording, with a badge where secrets were removed. Images load through `qev-evidence://evidence/<id>`: main accepts only that exact shape, the core finds the file by id in the database, and main checks the path again before serving it. Text is read over IPC, 256 KB at most. Development builds can create a sample run (`QEV_SAMPLE_EVIDENCE=1`) whose evidence went through the real ingest; end-to-end tests use it to prove traversal attempts fail and no planted secret reaches the disk |
| `packages/engine-browser` | Playwright browser engine driving Edge, then Chrome, then a Chromium QEVRITHO downloads on demand. 12 capabilities (navigate, page model with element refs, screenshot, click, hover, press, fill with secret references, select, check, expect, screencast, trace). Every request is checked against the scope, including each hop of a redirect chain before it is followed; out-of-scope links and redirects are blocked and the page returns to the last in-scope URL. Collects console errors, page errors, failed requests, HTTP errors, dialogs and popups. Secret values are masked in page models. Element refs from pages after a navigation (`f3e12`) are accepted; work package 12 found and fixed that only first-page refs were. Screenshots and traces stay in the run folder; 14 tests against a real browser and a local fixture shop, including a cancel that leaves zero orphan processes |
| `packages/safety` | Rules every proposed action passes: risk classifier (what the engine call does, words on the element and its dialog in 16 languages, where a link, form or request goes, HTTP method, Shopify and WooCommerce rules; the AI never classifies its own actions), environment policy (production: only safe actions run without asking, sending and deleting are blocked unless switched on, payments always blocked; other environments ask before anything destructive), a gate that checks budget, then scope, then risk, and a budget meter for every run limit including wall-clock; 64 tests, plus a real-browser test on the fixture shop's checkout page where placing the order and deleting the account are blocked and nothing is sent |
| Safety (work package 12) | Each authorized environment shows what runs, what asks first and what is blocked, and a "Safety settings" dialog changes its switches (audited). Approval requests are stored, sent to the app as they are raised, and shown on the run page with the reasons and Approve and Reject; a request can be answered once. The development sample has a run waiting on "Remove from cart", raised by the real gate |
| AI Models (work package 9) | Save a Claude API key (encrypted, never shown again), test the connection (lists the models the key can use and sends one tiny recorded request), choose a model and effort per agent role (Opus 5.5 is the default), and see usage and estimated cost for the last 30 days, all time and recent calls. The key is decrypted in main only for the test and the core forgets it afterwards. End-to-end tests run against a local stand-in for the Claude API |
| Projects (work package 8) | Create-project wizard (site and environment, allowed sites and never-visit paths, authorization statement, optional test login), project page with environments, scope editing, test logins, rename and delete (typing the name to confirm, which also removes its data folder). Changing an environment to a site outside its scope withdraws the authorization. Runs refuse to start without attestation. Every change is audit-logged without secret values |

## Pending

- Phase 1 work packages 13–18 ([IMPLEMENTATION_ROADMAP §3](IMPLEMENTATION_ROADMAP.md)).

## Open questions for the owner

- Real website for the Milestone 1 acceptance test (one you own or are authorized to test). Default until provided: the local fixture shop plus a public site built for test-automation practice.
- Code-signing certificate plan before any public distribution.

## Known bugs

None.

## Known gaps

- If the database cannot be opened (for example it was written by a newer QEVRITHO), the core exits, the supervisor retries, then the UI shows "could not be restarted" without the reason. Passing the reason to a recovery screen is moved to first-run checks (work package 17), because the core status event doesn't carry it yet.
- The command palette only navigates between screens; actions join it as features land.
- `runs.start` only enforces the authorization gate so far; starting a run answers "not implemented yet" until work package 13.
- Packaged-app check of the native SQLite binary happens with the installer (work package 17); the ASAR unpack rule is already in place.
- The connection test was verified against a stand-in Claude API, not a real key (none is available in development). The first test with your own key is the real check; it costs well under one US cent.
- A role that has its own model can be switched to another model but not back to "same as default" yet; that control arrives with the agent work (work package 11).
- Runs can be listed and opened but not started yet; until the agent exists (work package 13) the only run you will see is the development-only sample.
- Evidence retention only computes what a policy would remove; applying it (and per-project settings for it) comes later. Videos and browser traces are stored but can't be opened in the app yet.
- The browser engine is built and tested but not yet used by the app: runs use the engine from work package 13; detection appears in Diagnostics with work package 17.
- On Windows, stopping an engine takes a few seconds longer than elsewhere, because finding every process it started uses PowerShell. A faster native lookup can replace it later if this is noticeable.
- Nothing calls the safety gate during a run yet, because runs start with work package 13; answering an approval is recorded but a run only continues once the orchestrator exists. Pending requests can be expired by the orchestrator when a run ends.
- The classifier sees form targets and input types only when the engine reports them; the browser page model gives roles, names and link targets today, which is what the fixture test uses.
- Downloading Chromium is implemented but not exercised in CI (CI machines already have Edge or Chrome).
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

Work package 13: agent orchestrator (explore, plan, run with the safety gate before every action, investigate, report), waiting for the owner's go-ahead. It needs a real website you own or may test for the Milestone 1 acceptance run; until then the fixture shop and a public practice site are used.
