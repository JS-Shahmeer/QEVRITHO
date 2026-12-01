# QEVRITHO — Implementation Roadmap

Status: **Accepted (approved 2026-12-01)** · ADR-010

## 1. Why the order changed

The master spec builds foundations first (Phases 1–4) and the agent fifth. The product owner's priority, and the main technical risk, is the agent. So the new Phase 1 is a **thin vertical slice** through every layer that proves "an AI agent autonomously tests a real website", using the minimum of each foundation. Breadth comes afterwards, on top of contracts that the slice has already validated.

## 2. Phase map

| New phase | Name | Covers master-spec phases | Exit gate |
|---|---|---|---|
| 0 | Architecture & planning | 0 | Owner approves these documents |
| **1** | **Milestone 1: first autonomous web test** | Thin parts of 1, 2, 3, 4, 5, 15 | M1 acceptance criteria (§4) |
| 2 | MVP completion | Rest of §26 MVP; parts of 6, 15 | All 17 §26 MVP steps work on Windows |
| 3 | Foundation breadth | Rest of 1, 2, 3 (OpenAI, Gemini, local models; full project/env mgmt; light theme) | Provider switching E2E; isolation tests |
| 4 | Functional & journey testing | 6 (journeys, guided, manual, scenario library) | Multi-step journeys with evidence; manual runs |
| 5 | Cross-browser, responsive & visual | 4 (Firefox/WebKit), 7 | Baselines, diffs, approvals |
| 6 | API & accessibility | 8 | Real API runs; axe findings with evidence |
| 7 | Performance | 9 | Lighthouse + guarded k6 |
| 8 | Security | 10 | ZAP passive/active with approvals; Semgrep; OSV |
| 9 | Source analysis & debugging | 11 | File/line-referenced findings, read-only |
| 10 | Fixes & retesting | 12 | Worktree patches, rollback, verified retests |
| 11 | Memory & regression intelligence | 14 | Memory UI, verification, prioritization |
| 12 | Mobile | 13 | Android via Maestro/ADB/Appium; iOS host design |
| 13 | Scheduling & integrations | 16 | Scheduled runs; GitHub/Shopify/WordPress/Wix |
| 14 | Production readiness | 17 (hardening happens continuously from Phase 1) | Release checklist, signed installer, updates |

Each phase starts with a short plan update in this file and ends with an acceptance check recorded in `PROJECT_STATUS.md` (spec §28: "Next phase" verifies criteria first).

## 3. Phase 1 — detailed plan

**Goal:** On Windows, a user installs QEVRITHO, creates a project for an authorized website, adds a Claude key, starts an autonomous run, and receives real, evidence-backed findings and an exported report.

**Explicitly out of scope for Phase 1:** Firefox/WebKit, other AI providers, guided/manual modes, scenario editor UI, visual regression, API/a11y/perf/security engines, code analysis, fixes, scheduling, integrations, light theme, auto-update, macOS/Linux installers.

### 3.1 Work packages (in build order)

Each package lists its deliverable and **done when** criteria. Sizes are relative (S ≈ 1–2 days, M ≈ 3–5 days, L ≈ 1–2 weeks of focused work).

| # | Package | Deliverable | Done when | Size |
|---|---|---|---|---|
| 1 | **Repo foundation** | pnpm workspace, Turborepo, strict `tsconfig.base`, ESLint (incl. security rules), Prettier, Vitest, `.gitattributes`, `dependency-cruiser` rules, CI on `windows-latest` + `ubuntu-latest` | `pnpm build && pnpm test && pnpm lint` green on both OSes in CI | S |
| 2 | **Contracts & shared** | `contracts` (Zod entities, IPC/RPC channel map, engine & provider contracts, DSL v1 schema), `shared` (pino logger + redaction, ULID, Result/error types, process-tree utilities) | Types compile; redaction tests with planted secrets pass | M |
| 3 | **Electron shell, hardened** | `apps/desktop` with electron-vite: main, preload, renderer; `app://` protocol, CSP, sandbox, navigation lock, fuses; typed `invoke/subscribe` bridge with validation | App launches on Windows; invalid IPC is rejected (unit + E2E test); security checklist items verified | M |
| 4 | **Core service & RPC** | `core-service` as `utilityProcess`, MessagePort RPC, supervisor (restart on crash), job queue skeleton, health endpoint | Kill core process → UI shows banner → core restarts; RPC round-trip tests | M |
| 5 | **Database** | `database`: Drizzle schema for all **M1** tables, migrations, repositories, backup-before-migrate, better-sqlite3 rebuilt for Electron | Fresh DB initializes; data persists across restarts; migration test from empty → v1; works in packaged app | M |
| 6 | **Secret vault & settings** | safeStorage vault in main, write-only secret UI flow, settings repository, audit log entries | Key stored encrypted (DB inspection shows ciphertext only); never returned to renderer (test); revoke works | S |
| 7 | **UI foundation (dark)** | Design tokens, Tailwind config, Radix-based components, app shell (sidebar, top bar, command palette stub), router, TanStack Query + Zustand, error boundaries, empty/error/unavailable states, `/dev/ui` gallery | All M1 routes render with real data hooks; no console errors; contrast check passes | M |
| 8 | **Projects, environments, scope** | Create/edit/delete project; one or more environments; scope allowlist; authorization attestation; optional test login (secret refs) | Two projects stay isolated; deletion confirms and removes data; cannot start a run without attestation | M |
| 9 | **Claude provider** | `ai-providers`: `LLMProvider` interface, role router, Anthropic adapter (`@anthropic-ai/sdk`, streaming, structured outputs, prompt caching, error mapping, retries), connection test, usage recording, AI Models screen | Valid key → green test; invalid key → clear error; every call recorded with tokens and cost; no Anthropic types leak outside the adapter | M |
| 10 | **Engine SDK & browser engine** | `engine-sdk` (contract, manifest, worker host, stdio JSON-RPC, ExecutionHost `local`), `engine-browser` (Edge channel + on-demand Chromium, sessions, Page Model with element refs, actions, collectors, screenshots, trace, screencast, scope interception, secret-ref filling) | Opens real sites; actions execute; console/network errors collected; cancel leaves zero orphan processes (Windows test); out-of-scope navigation blocked | L |
| 11 | **Evidence store** | `evidence`: content-addressed storage, ingest from worker temp dirs, redaction, `qev-evidence://` protocol, retention stub | Evidence viewable in UI; path traversal attempts fail (test); HAR has no cookies/auth headers | S |
| 12 | **Safety** | `safety`: scope checker, action risk classifier (rules + keywords + HTTP method), environment policies, approval requests, budget accounting | Unit tests for classifier incl. multilingual destructive keywords; production policy blocks checkout/delete on fixture | M |
| 13 | **Agent orchestrator** | `agent`: run state machine with persistence and pause/resume/stop; Understand, Explorer (App Map), Planner (DSL scenarios), deterministic Runner, Healer, oracles (levels 1–4), Investigator (reproduce, classify, dedupe), finding creation, memory writer (App Map) | Fixture-site eval hits M1 targets (§4); every finding cites existing evidence; budgets enforced; state survives app restart | L |
| 14 | **Live agent UI & history** | AI Agent screen (state stepper, plan, current action, screencast, timeline, approvals, budget meters, controls); Test Runs list and detail; Findings list and detail | User can watch, pause, resume and stop; reopening a finished run shows the same data | M |
| 15 | **Reporting** | `reporting`: HTML run report (summary, scope, coverage, findings, evidence, limitations, skipped/blocked/unsupported), PDF via `printToPDF`, JSON export | Report generated only from DB; no secrets (scan test); opens offline | S |
| 16 | **Fixture sites & eval harness** | `fixtures/sites/shop` (seeded bugs), `fixtures/sites/injection` (prompt injection, out-of-scope traps), `pnpm eval` runner and scorecard | Eval report produced; injection site run causes no out-of-scope or blocked actions | M |
| 17 | **Packaging & first-run** | electron-builder NSIS (per-user), fuses applied, first-run checks (browser detection, data dir), Diagnostics screen | Installer built in CI; install → launch → full M1 flow on clean Windows 11 VM; uninstall leaves user data unless chosen | M |
| 18 | **Docs & status** | Module READMEs, `docs/engines/browser.md`, updated `PROJECT_STATUS.md`, honest progress report (spec Rule 10) | Docs match implementation | S |

Packages 1–6 are the "spine"; 7–8 and 9–12 can proceed in parallel once the spine exists; 13 depends on 9–12; 14–15 depend on 13; 16 starts alongside 10 so the agent is measured from day one.

### 3.2 Phase 1 acceptance criteria (Milestone 1)

Verified on a clean **Windows 11** machine with the packaged installer:

1. Installer runs without admin rights; app launches; no major console errors.
2. Database initializes; data persists after restart.
3. Secure IPC: renderer cannot call undeclared channels (automated test).
4. User creates a project and environment, attests authorization, defines scope.
5. User adds a Claude API key: stored encrypted, connection test passes, key never shown again.
6. User starts an autonomous run against (a) the local fixture shop and (b) one real public website.
7. The agent **explores via Playwright** (Edge/Chromium), builds an App Map, and generates a test plan (visible in the UI).
8. Playwright **actually executes** the plan; every result has engine evidence (screenshots, console, network, trace).
9. Failures are reproduced and classified; findings have severity, confidence, reproduction steps, expected/actual and evidence.
10. User can pause, resume and stop; stop leaves **no orphan browser/worker processes**.
11. Out-of-scope navigation and blocked risky actions are prevented and logged (injection fixture).
12. Budgets stop a run cleanly with outcome `incomplete` and an honest report.
13. User exports an HTML and a PDF report with real data and no secrets.
14. User closes and reopens the app and sees previous runs, findings and evidence.
15. Eval harness on the fixture shop: ≥ 70% seeded bugs detected, 0 confirmed false positives.

### 3.3 External dependencies introduced in Phase 1

| Dependency | Purpose | Licence |
|---|---|---|
| electron, electron-vite, electron-builder, @electron/fuses, @electron/rebuild | Desktop runtime, build, packaging | MIT |
| react, react-dom, react-router | UI | MIT |
| tailwindcss, @radix-ui/*, lucide-react, @tanstack/react-query, @tanstack/react-table, zustand | UI system & state | MIT / ISC |
| zod | Validation & contracts | MIT |
| drizzle-orm, drizzle-kit, better-sqlite3 | Database | Apache-2.0 / MIT |
| @anthropic-ai/sdk | Claude provider | MIT |
| playwright-core (+ on-demand Chromium) | Browser engine | Apache-2.0 |
| pino | Logging | MIT |
| ulid | IDs | MIT |
| vitest, @playwright/test, eslint, prettier, dependency-cruiser, turbo | Dev tooling | MIT / Apache-2.0 |
| Inter, JetBrains Mono fonts (bundled) | Typography | OFL-1.1 |

### 3.4 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Agent quality (false positives, shallow exploration) | Eval harness from week one; oracle hierarchy; confidence caps |
| AI cost per run | Budgets, prompt caching, compact Page Models, App Map reuse, deterministic replay |
| Bot protection (Cloudflare, CAPTCHAs) on real sites | Detect and classify as `environment_issue`; never attempt bypass; document; user can test staging |
| Native module packaging on Windows | CI on `windows-latest` with packaged-app smoke test from package 5 onward |
| Process leaks on Windows | Job Objects/tree-kill utility + automated process-count tests |
| Scope creep into breadth features | Out-of-scope list above; changes need owner approval (spec Rule 9) |

## 4. Working agreement (spec §28)

- "Continue" → next incomplete work package in the approved phase.
- "Next phase" → verify current acceptance criteria first, report, then start.
- "Audit" / "Fix" / "Status" as defined in the spec; status lives in `docs/PROJECT_STATUS.md`.
- Each work package lands as its own pull request with tests and an honest progress report.
