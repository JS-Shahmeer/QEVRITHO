# QEVRITHO — Architecture Decisions & Specification Review

Status: **Accepted: approved by the product owner on 2026-12-01**
Date: 2026-12-01
Source specification: [`docs/reference/QEVRITHO_MASTER_SPEC.md`](reference/QEVRITHO_MASTER_SPEC.md)

This document has two parts:

1. **Specification review**: weaknesses and gaps in the master specification, with a recommended fix for each.
2. **Architecture Decision Records (ADRs)**: every significant technical decision, its alternatives and its trade-offs.

All ADRs below were **accepted** on 2026-12-01. Changes to an ADR now require a new ADR that supersedes it.

---

## Part 1 — Specification review

The specification is strong on product intent, honesty rules ("no fake features") and safety. Its weaknesses are mostly about **sequencing** and about **things it assumes the AI will "just do"** without saying how. Ranked by impact:

| # | Weakness | Why it matters | Recommendation | ADR |
|---|---|---|---|---|
| W1 | **The core technology is proven last.** The autonomous agent is Phase 5, after four phases of shell, project management, providers and browser plumbing. | Months of investment before learning whether the agent works. Risk sits in the agent, not the shell. | Build a **thin vertical slice first**: minimal shell + Claude + Playwright/Chromium + agent + evidence + basic report. Widen afterwards. | ADR-010 |
| W2 | **No agent evaluation strategy.** Nothing defines how we know the agent is *good* (bugs found, false positives, cost). | Without measurement every prompt change is guesswork, and "AI found 40 bugs" can't be trusted. | Ship a **fixture website with seeded bugs** and an **eval harness** that scores detection rate, false-positive rate, cost and time per run. Treat it as a release gate. | ADR-014 |
| W3 | **The "oracle problem" is unsolved.** The spec says "do not invent expected business behavior" *and* "test autonomously". Without expectations, how does the agent decide something is a bug? | This is the #1 source of false positives in AI testing tools. | Define an **oracle hierarchy**: universal oracles (5xx, crashes, console errors, broken links…) → heuristic oracles → user-stated requirements → AI judgement. AI-only judgements are capped at "suspected" confidence. | ADR-009 |
| W4 | **No replay determinism.** If every run is a fresh LLM exploration, regressions cost tokens each time and results vary run to run. | Regression testing (Module 14) and history comparison become unreliable and expensive. | The agent's output is a **versioned, deterministic Scenario DSL** that replays without the LLM. The LLM is used for discovery, planning, healing and investigation, not for every rerun. | ADR-009 |
| W5 | **Process model is unspecified.** Running Playwright, scanners and the agent in Electron's main process would freeze the UI and make crashes fatal. | Responsiveness, crash isolation, clean cancellation (Rule 6). | Four process tiers: renderer → main (thin gateway) → **core service** (utility process) → **engine workers** (child processes). | ADR-002 |
| W6 | **Target-site credentials could leak into the LLM.** Login workflows require passwords, but the spec only addresses storage, not prompt flow. | Sending a client's password to an AI provider is a serious breach. | **Secret references** (`{{secret:env.login.password}}`) are resolved only inside the engine worker at execution time. The LLM never sees secret values. | ADR-005 |
| W7 | **Prompt injection from the site under test.** Mentioned once ("treat as untrusted") but no mechanism. | A malicious page can instruct the agent to leave scope, submit payments or exfiltrate data. | Policy is enforced **outside the model**: scope allowlist, action risk classifier and approval gates run in code; untrusted content is delimited; the model cannot grant itself permissions. | ADR-008, SECURITY_ARCHITECTURE |
| W8 | **Too many packages up front.** 24 packages are listed, which risks empty scaffolding (the spec itself warns against this). | Slows Phase 1 and creates churn. | Start with **11 packages** for Milestone 1 and add more only when a phase needs them. | ADR-001 |
| W9 | **No AI cost/budget controls.** Usage *tracking* is specified, but not *limits*. | An autonomous loop can spend real money unattended. | Per-run budgets (steps, tokens, money, wall-clock), enforced by the orchestrator, plus a global monthly cap. | ADR-008 |
| W10 | **Third-party licensing is not considered.** k6 is AGPL-3.0, MobSF is GPL-3.0, Semgrep CE is LGPL-2.1 and its registry rules have their own licence, axe-core is MPL-2.0. | Bundling copyleft tools into a commercial installer can create licence obligations. | Treat these tools as **external, user-installed (or on-demand downloaded) executables** called over CLI/HTTP, never linked or bundled. Legal review before commercial release. | ADR-015 |
| W11 | **Run states mix lifecycle and outcome, and lack "paused".** Users must be able to pause, but there is no `paused` state; `failed` conflates "the run crashed" with "the site has bugs". | Misleading reports ("run failed" when it found bugs). | Separate **run state** (lifecycle, includes `paused`, `reporting`) from **run outcome** (`passed`, `issues_found`, `incomplete`, `error`). | DATABASE_SCHEMA |
| W12 | **Remote execution is only mentioned for iOS.** | Bolting on remote execution later forces an engine refactor. | Introduce an **ExecutionHost** abstraction now (`local` only in M1) so remote macOS, CI or device farms fit later without restructuring engines. | ADR-006 |
| W13 | **Level 3 autonomous fixes could edit the user's working tree.** | One bad patch can destroy uncommitted work. | Fixes are only ever written to a **separate git worktree/branch** (or a full snapshot copy for non-git folders). Never applied to the user's working tree without explicit approval. | ADR-016 |
| W14 | **Platform "integrations" (Shopify/WordPress/Wix) are framed like engines.** | They are mostly *knowledge* about a platform, not new execution tools. | Model them as **Platform Profiles** (heuristics, known journeys, safe-test rules) plus optional API integrations, layered on the web engine. | ADR-006 |
| W15 | **The tested website could run inside the Electron app.** "Live view" of the agent invites embedding the target site in a webview. | A hostile site in a privileged Electron context is a desktop compromise risk. | Target sites **only** run in Playwright-controlled browsers in engine workers. The UI shows a **screencast** (images), never the live page. | ADR-002 |
| W16 | **PDF reporting implies another heavy dependency.** | Extra size and licence surface. | Render reports as HTML and produce PDF with Electron's built-in `printToPDF`. | ADR-013 |
| W17 | **Evidence storage growth is not addressed.** Videos and traces are large. | Disk exhaustion; slow SQLite if blobs are stored inline. | Evidence files on disk (content-addressed), metadata in SQLite, with **retention policies** per project. | ADR-004 |

Smaller notes: the stack list includes both Appium and Maestro (keep both, but Maestro first for Android because it is simpler to drive); "Zustand + TanStack Query" overlap, so we use TanStack Query for core-service data and Zustand only for UI state; the spec's run states remain valid, just extended (W11).

---

## Part 2 — Architecture Decision Records

### ADR-001 — Monorepo with pnpm workspaces, minimal package set

**Decision.** pnpm workspaces + Turborepo task runner. Strict TypeScript everywhere. `node-linker=hoisted` in `.npmrc` for electron-builder compatibility on Windows. Initial packages (Milestone 1):

`contracts`, `shared`, `database`, `ai-providers`, `engine-sdk`, `engine-browser`, `evidence`, `safety`, `agent`, `reporting`, `core-service` + `apps/desktop`.

**Alternatives.** npm workspaces (simpler, slower, weaker isolation); Nx (powerful, heavier than we need).
**Trade-off.** pnpm adds one tool to install; we gain fast installs and strict dependency boundaries. Turborepo caching makes CI cheap.
**Enforcement.** `dependency-cruiser` rules in CI forbid upward and circular imports (see the module map in SYSTEM_ARCHITECTURE).

### ADR-002 — Four-tier process model

**Decision.**

| Tier | Electron primitive | Responsibilities | Never does |
|---|---|---|---|
| Renderer | `BrowserWindow` (sandboxed, contextIsolation, no Node) | UI only | Filesystem, network, secrets |
| Main | Electron main process | Windows, menus, IPC gateway with validation, secret vault (safeStorage), custom protocols, spawning core | Business logic, engines, AI calls |
| Core service | `utilityProcess` | DB owner (single writer), job queue, agent orchestrator, AI provider calls, engine registry, evidence store | Rendering, holding decrypted secrets longer than a call |
| Engine workers | child processes (one per engine session) | Playwright/browsers, external CLIs (later: ZAP, k6, Semgrep…) | Talking to the DB or AI directly |

**Why.** UI never blocks; an engine crash kills a worker, not the app; cancellation = kill a process tree; the DB has exactly one writer.
**Trade-off.** More plumbing (typed RPC over `MessagePort` and stdio). Worth it: the spec's Rule 6 (no orphans, no hangs) is otherwise unachievable.

### ADR-003 — SQLite via Drizzle ORM + better-sqlite3

**Decision.** Drizzle ORM, `better-sqlite3` driver, `drizzle-kit` migrations committed to the repo and run on start-up inside the core service. WAL mode, foreign keys ON.
**Alternatives.** Prisma: excellent DX but historically ships a separate query engine and is heavier inside Electron packaging; schema is not TypeScript. Node's built-in `node:sqlite`: no native rebuild, but still maturing.
**Trade-off.** `better-sqlite3` is a native module that must be rebuilt for Electron's ABI (`@electron/rebuild`, prebuilt Windows binaries exist). CI on `windows-latest` catches breakage. Drizzle is TypeScript-native and lightweight, and its schema *is* our typed contract.
**IDs** are ULIDs (sortable, offline-generated). **Timestamps** are UTC epoch milliseconds.

### ADR-004 — Evidence on disk, metadata in DB

**Decision.** Evidence files are stored content-addressed (`sha256`) under `<dataDir>/projects/<projectId>/evidence/`. SQLite stores metadata, links and redaction status. A custom `qev-evidence://<evidenceId>` protocol serves files to the renderer after an ID→path lookup (no path traversal possible). Per-project retention policies (e.g. keep videos 30 days, keep screenshots for findings forever).

### ADR-005 — Secrets: OS-backed encryption + secret references

**Decision.** Use Electron `safeStorage` (DPAPI on Windows, Keychain on macOS, libsecret on Linux) to encrypt secrets; ciphertext is stored in the `secrets` table. Only the main process can decrypt. Secrets are **write-only** from the UI (entered once, never displayed again, only replaced or revoked).
Target-site credentials are referenced in scenarios as `{{secret:<name>}}`. The engine worker requests the value from main via core *at the moment of typing it*, and the value is masked in every log, trace, screenshot overlay and LLM message.
**Rejected.** `keytar` (archived/unmaintained).
**Linux caveat.** If no keyring is available, safeStorage falls back to weak obfuscation; we detect this and warn the user (documented limitation).

### ADR-006 — Pluggable engine contract with capability manifests and ExecutionHosts

**Decision.** Every testing engine implements one `TestEngine` contract (see TESTING_ENGINE_ARCHITECTURE) and ships a **manifest**: capabilities, OS/binary requirements, network needs, safety class (passive / active / destructive) and action schemas (Zod). The agent's tool catalog is generated from registered manifests, so **adding an engine requires no orchestrator changes**. Engines run on an `ExecutionHost` (`local` in M1; `remote-macos`, `ci` later).
Platform knowledge (Shopify, WordPress, Wix…) is modelled as **Platform Profiles**, not engines.

### ADR-007 — Provider-independent AI layer; Claude first

**Decision.** `ai-providers` exposes one internal `LLMProvider` interface with a normalized message, tool and streaming-event model, plus a **capability descriptor** per model (tool calling, vision, structured output, prompt caching, context window, cost). Providers are adapters. The agent requests a **role** (`explorer`, `planner`, `executor-healer`, `investigator`, `reporter`), and a router maps role → provider + model from user settings. Roles declare required capabilities; models that lack them are not selectable for that role.
**M1 provider:** Anthropic via the official `@anthropic-ai/sdk` (Messages API with client-side tools; we host the loop locally, which local-first requires). Default model `claude-opus-5-5` for every role; the user can assign other Claude models per role. OpenAI, Gemini and local runtimes (Ollama / LM Studio via an OpenAI-compatible adapter) follow in a later phase with no change to the agent.
**Claude-specific notes the adapter must handle** (current API): adaptive thinking with `output_config.effort` instead of token budgets; forced `tool_choice` (`any`/`tool`) is rejected on current models, so we use `auto` + `strict: true` tools or structured outputs; no assistant prefill; handle `stop_reason: "refusal"`; prompt caching of the stable system prompt + tool definitions; streaming for long calls.

### ADR-008 — Agent = deterministic state machine + bounded LLM steps

**Decision.** The agent is not a free-running chat loop with tools. It is a **state machine** (UNDERSTAND → EXPLORE → PLAN → EXECUTE/OBSERVE → INVESTIGATE → REPORT → REMEMBER) where each state makes small, schema-validated LLM calls. Policy (scope, risk, approvals, budgets) is enforced in code between the model's *proposal* and the engine's *execution*. Every finding must cite evidence IDs produced by an engine; the reporter can only render facts stored in the DB. Details in AI_AGENT_ARCHITECTURE.

### ADR-009 — Scenario DSL and oracle hierarchy

**Decision.** Test scenarios are stored as a versioned JSON DSL (validated by Zod): steps such as `navigate`, `click`, `fill`, `select`, `expect`, with **semantic targets** (role + accessible name + fallbacks) rather than brittle CSS. Scenarios replay deterministically without an LLM. When a target can't be resolved, a bounded "heal" step may ask the LLM, and the healed locator is recorded.
Oracles, in decreasing confidence: (1) universal: HTTP 5xx, uncaught exceptions, console errors, crashes, broken links/images, timeouts; (2) heuristic: e.g. a form that accepts obviously invalid input, an empty search with no feedback; (3) user-stated requirements; (4) AI judgement (max confidence "suspected" unless corroborated by a higher oracle).

### ADR-010 — Re-sequence the roadmap around a vertical slice

**Decision.** Phase 1 becomes **"Milestone 1 — First autonomous web test"**, a thin end-to-end slice through the minimal parts of the spec's Phases 1–5 and 15. Phase 2 completes the spec's §26 MVP. Later phases widen breadth. The full mapping is in IMPLEMENTATION_ROADMAP.

### ADR-011 — UI: dark-first design system

**Decision.** React + Tailwind + Radix primitives + Lucide icons, with design tokens as CSS variables. Dark theme is the default and is designed first; light theme follows using the same tokens. See `docs/DESIGN_SYSTEM.md`. TanStack Query for core-service data, Zustand for UI-only state, React Router (hash/memory router suitable for `app://`).

### ADR-012 — Logging and diagnostics

**Decision.** `pino` structured JSON logs in main, core and workers, with central **redaction paths** (keys, tokens, cookies, `authorization` headers, secret-ref values). Rotating files in `<dataDir>/logs`. Each log line carries `runId`/`projectId` correlation IDs. No telemetry leaves the machine by default.

### ADR-013 — Reports from HTML templates; PDF via printToPDF

**Decision.** Reports are generated from DB data into a self-contained HTML file (inline CSS, evidence thumbnails embedded or linked) and exported to PDF with Electron's `webContents.printToPDF` in an offscreen window. JSON and CSV exports come directly from the DB. The LLM may write the narrative summary, but only from structured run data, and every claim links to a finding/evidence ID.

### ADR-014 — Quality strategy for QEVRITHO itself

**Decision.** Vitest (unit/integration), Playwright's Electron support for app E2E, and an **agent eval harness**: `fixtures/sites/` contains small local web apps with *seeded, documented bugs*. A nightly/manual eval run reports detection rate, false-positive rate, tokens, cost and duration per agent version. CI runs on `windows-latest` (primary) and `ubuntu-latest`.

### ADR-015 — Third-party engines are external, detected, never silently bundled

**Decision.** A **dependency manager** detects tools (version, path, health) and offers guided install/download into `<dataDir>/tools/`. Browsers: on Windows, Playwright can drive the always-present **Microsoft Edge** (`channel: 'msedge'`), so M1 works with zero browser download; bundled Playwright Chromium is downloaded on demand for reproducibility. Copyleft tools (k6, MobSF, Semgrep CE) are run as separate executables/containers and never linked into our code. Licence review before commercial release.

### ADR-016 — Code changes only in isolated worktrees (future phases)

**Decision.** For source analysis/fix phases, QEVRITHO opens repositories read-only by default. Generated patches are applied in a dedicated `git worktree` on a `qevritho/fix-<id>` branch (or a snapshot copy for non-git folders), retested there, and only merged into the user's working tree after explicit approval. Every change is recorded in `applied_changes` with a rollback path.

### ADR-017 — Packaging and distribution

**Decision.** electron-builder **NSIS** installer for Windows (per-user install, no admin needed), `@electron/fuses` hardening (disable `RunAsNode`, `NODE_OPTIONS`, CLI inspect; enable ASAR integrity, only load app from ASAR). Code-signing certificate required before public distribution (unsigned builds trigger SmartScreen warnings). Auto-update via `electron-updater` in a later phase.

**Implementation note (work package 17).** With `RunAsNode` off, the app's executable can't be started as Node, so engine workers are Electron utility processes that main starts for the core (only the browser engine's worker entry is allowed) and connects to it with a `MessageChannelMain`. Plain Node (tests, `pnpm eval`) still uses child processes over stdio; both speak the same protocol.
