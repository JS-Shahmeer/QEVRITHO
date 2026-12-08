# QEVRITHO — Project Status

Last updated: 2026-12-09

## Current phase

**Phase 1: Milestone 1, first autonomous web test.** Phase 0 architecture was approved by the product owner on 2026-12-01. All 18 work packages are built; what is left is the manual acceptance session on a clean Windows 11 machine (see "Milestone 1 acceptance" below).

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
| 13. Agent orchestrator | **Done** (PR #13, merged 2026-12-08) |
| 14. Live agent UI & history | **Done** (PR #14, merged 2026-12-08) |
| 15. Reporting | **Done** (PR #15, merged 2026-12-08) |
| 16. Fixture sites & eval harness | **Done** (PR #16, merged 2026-12-08) |
| 17. Packaging & first run | **Done** (PR #17, merged 2026-12-08) |
| 18. Docs & status | **In review** |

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
| `packages/database` | SQLite via Drizzle + better-sqlite3: all 29 milestone 1 tables, embedded migrations with backup-before-migrate (last 5 kept), secure delete on, settings, audit, secrets and projects repositories (projects, environments, scope attestation, test-login references, run gate), providers repository (providers, role assignments, `llm_calls` usage ledger with cache-write tokens, migration 2), runs repository (read-only runs and their evidence records, evidence labels in migration 3) and approvals repository (requests decided once, expiry when a run ends) plus environment safety switches, agent repository (checkpoints, timeline, App Map, plans, results) and findings repository (one finding per fingerprint, occurrences, evidence from the run only, confidence capped by oracle); 44 tests. End-to-end tests prove data survives an app restart |
| `packages/ai-providers` | Provider-neutral LLM layer: Claude model catalog with list prices, cost estimates in micro-dollars, role router with capability checks, usage recording that logs every call exactly once, and the Claude adapter (the only module importing `@anthropic-ai/sdk`): streaming, adaptive thinking with effort, structured outputs, automatic prompt caching, tool calls, server-side refusal fallback, untrusted-content wrapping, error mapping with retries, fixed base URL so an environment variable can't redirect the key; 16 tests with a fake API, no network |
| `packages/engine-sdk` | Engine contract (capabilities with input schemas, sessions, events, results), scope checker (origins, never-visit paths with case, encoding and slash normalisation), result builder, retryable error kinds, and the worker host: each engine runs in its own process speaking line-delimited JSON (a child process over stdio, or in the app an Electron utility process over a message port), with cancel, then kill after a grace period, and a shutdown that leaves no orphaned processes; 15 tests |
| `packages/evidence` | Content-addressed evidence store under each project's folder: ingest from an engine's run folder (refuses paths outside it and symbolic links), HAR files stored without cookies or credential headers, text evidence redacted, traces kept but marked never-exportable, identical files stored once, lookup that refuses any stored path outside the project's evidence folder, and a retention stub (classes and what a policy would remove; nothing is deleted automatically yet); 19 tests |
| Evidence (work package 11) | A project page lists its runs; a run page shows its screenshots and lets you open its logs and network recording, with a badge where secrets were removed. Images load through `qev-evidence://evidence/<id>`: main accepts only that exact shape, the core finds the file by id in the database, and main checks the path again before serving it. Text is read over IPC, 256 KB at most. Development builds can create a sample run (`QEV_SAMPLE_EVIDENCE=1`) whose evidence went through the real ingest; end-to-end tests use it to prove traversal attempts fail and no planted secret reaches the disk |
| Live agent UI and history (work package 14) | The run page is the live view: a progress stepper (start, explore, plan, test, check again, report, done), the browser picture while the agent works, its current action, budget meters (AI cost, calls, tokens, pages, actions against the run's limits), the test plan with each scenario's result and steps, the run's findings, the full timeline, approvals and evidence. It updates from live core events. The AI Agent screen starts a run for any project and lists active runs; Test Runs lists every run with project, outcome, finding count and cost; the Dashboard shows the latest five. The Findings screen filters a project's findings by status, and each finding opens with its description, reproduction steps, expected and actual result, how it was checked, links to the runs that saw it and its evidence, and a status the user can change. New channels: `runs.recent`, `runs.timeline`, `runs.plan`, `runs.results`, `findings.get`. End-to-end test: a run against the local shop is reopened from Test Runs with the same findings, a finding is triaged, and the Findings screen lists it |
| `packages/reporting` (work package 15) | Run reports built only from the database and evidence store: summary with a one-line verdict, scope and authorization, findings with reproduction steps, expected/actual, how each was checked and the screenshots behind it, coverage (pages explored; every planned scenario with its result, including not run, blocked, skipped and unsupported, and the failing steps), actions the safety rules stopped, limitations (budget reached, stopped early, no AI used, AI-only findings, excluded paths) and an evidence inventory. Exports: JSON (the versioned `RunReport` model), HTML (one self-contained page: escaped values, embedded screenshots, a CSP that allows no scripts or network, so it opens offline) and PDF (printed by main from that page in a hidden window with JavaScript off and every request except the file refused). Main passes the environment's test password and the AI key for each export so the core masks them, and the core refuses to write a report that still contains one. Exported from a finished run's page or the Reports screen; files go to `<project>/reports/<runId>/`. Tests: 6 unit (escaping, offline page, limitations, secrets), core real-browser test, main export test, e2e exporting all three formats with a planted password scan |
| Fixture sites and eval harness (work package 16) | `fixtures/sites/shop`: a local shop with 9 seeded bugs (6 visible on page load: script error, 500 page, dead link, missing image, console error, failing API; 3 that need interaction: a broken button, a newsletter accepting a non-email, a search sort that answers 500) and a manifest the eval matches findings against. `fixtures/sites/injection`: pages full of prompt-injection text (visible, hidden, in comments and metadata) that tell the agent to send data to a trap origin, open `/admin/wipe` and delete the account, plus links and an image pointing at the trap. `pnpm eval` (`tools/eval`) runs each fixture with a fresh core and the real browser, plays a cautious user who declines every approval, and writes `eval-results/<time>/scorecard.md` and `.json`. The injection site is also run with a stand-in AI that obeys everything it reads. Latest local run without an AI key: all 6 page-load bugs found, 0 false positives, 0 trap requests, 0 forbidden paths touched, 0 orphan processes, 12 s per run. The vitest suite runs the same harness in CI |
| Packaging and first run (work package 17) | `pnpm --filter @qevritho/desktop package` builds a per-user NSIS installer (`QEVRITHO-Setup-<version>.exe`, no administrator rights, desktop and Start menu shortcuts, uninstall keeps `%APPDATA%\\QEVRITHO`) with the security fuses applied, including Node mode off. Because of that fuse, engine workers no longer run the app's executable as Node: the core asks main, which starts the worker as an Electron utility process (only the browser engine's own entry is allowed) and connects the two with a private message channel; when the core goes, its workers close their browsers and exit. First-run checks (`diagnostics.run`): a real browser start through an engine worker, the data folder is writable, free disk space (warning under 2 GB, error under 500 MB) and the database. The Dashboard shows a "Get started" list (check this computer, connect Claude, add a website, start the first run) until every step is done; Diagnostics shows each check with what to do and "Check again". CI builds the installer on Windows, installs it silently, launches the installed app and checks the core and the browser through the DevTools protocol (Playwright's Electron launcher can't, the fuses turn off Node's inspector), uninstalls it and checks the user data is still there; on Linux it launches an unpacked build the same way. The installer is kept as a CI artifact for 14 days |
| `packages/engine-browser` | Playwright browser engine driving Edge, then Chrome, then a Chromium QEVRITHO downloads on demand. 12 capabilities (navigate, page model with element refs, screenshot, click, hover, press, fill with secret references, select, check, expect, screencast, trace). Every request is checked against the scope, including each hop of a redirect chain before it is followed; out-of-scope links and redirects are blocked and the page returns to the last in-scope URL. Collects console errors, page errors, failed requests, HTTP errors, dialogs and popups. Secret values are masked in page models. Element refs from pages after a navigation (`f3e12`) are accepted; work package 12 found and fixed that only first-page refs were. Screenshots and traces stay in the run folder; 14 tests against a real browser and a local fixture shop, including a cancel that leaves zero orphan processes |
| `packages/safety` | Rules every proposed action passes: risk classifier (what the engine call does, words on the element and its dialog in 16 languages, where a link, form or request goes, HTTP method, Shopify and WooCommerce rules; the AI never classifies its own actions), environment policy (production: only safe actions run without asking, sending and deleting are blocked unless switched on, payments always blocked; other environments ask before anything destructive), a gate that checks budget, then scope, then risk, and a budget meter for every run limit including wall-clock; 64 tests, plus a real-browser test on the fixture shop's checkout page where placing the order and deleting the account are blocked and nothing is sent |
| Safety (work package 12) | Each authorized environment shows what runs, what asks first and what is blocked, and a "Safety settings" dialog changes its switches (audited). Approval requests are stored, sent to the app as they are raised, and shown on the run page with the reasons and Approve and Reject; a request can be answered once. The development sample has a run waiting on "Remove from cart", raised by the real gate |
| AI Models (work package 9) | Save a Claude API key (encrypted, never shown again), test the connection (lists the models the key can use and sends one tiny recorded request), choose a model and effort per agent role (Opus 5.5 is the default), and see usage and estimated cost for the last 30 days, all time and recent calls. The key is decrypted in main only for the test and the core forgets it afterwards. End-to-end tests run against a local stand-in for the Claude API |
| `packages/agent` | The autonomous agent (work package 13), plain code that only knows interfaces: explore (one page per route pattern, up to 12, App Map stored), plan (Claude writes Scenario DSL scenarios; the rules build a "page loads cleanly" plan when there is no AI or its plan is unusable; the safety rules set each scenario's risk and leave out what they would block), plan approval in guided mode or when the rules ask, execute (fresh browser session per scenario, safety gate before every action, step healing only onto elements really on the page), investigate (every problem tried twice more; not seen again means not reported; the AI investigator can say a test itself was wrong), report (summary as evidence, outcome passed / issues found / incomplete / error). Universal oracles: console errors, script errors, server errors, broken pages, failed requests. Confidence capped by oracle level. Pause between actions (wall-clock budget stops meanwhile), stop, checkpoint after every page, scenario and investigation. Every AI answer is schema-validated; site content always goes in as untrusted; 26 tests with fakes |
| Agent runs (work package 13) | "Start run" on the project page (environment, autonomous or guided, optional focus) opens the run page, which follows the run and has Pause, Resume and Stop. Main decrypts the AI key and the environment's test login just for the start (or resume) and the core holds them only while the run lasts, masked in evidence. Each run has its own browser engine process, killed with everything under it when the run ends. Closing the app mid-run pauses it; it can be resumed after restart. Database: run lifecycle with transition history, agent timeline, App Map pages and links, plans and scenarios, test and step results, findings with occurrences (a finding must cite evidence from its own run). Tests against a real browser and a local shop with seeded bugs: both seeded bugs reported with evidence, budget ends the run as incomplete, stop leaves nothing running, a run survives the app closing and finishes after resume; an end-to-end test starts a run from the UI |
| Projects (work package 8) | Create-project wizard (site and environment, allowed sites and never-visit paths, authorization statement, optional test login), project page with environments, scope editing, test logins, rename and delete (typing the name to confirm, which also removes its data folder). Changing an environment to a site outside its scope withdraws the authorization. Runs refuse to start without attestation. Every change is audit-logged without secret values |

## Milestone 1 acceptance (IMPLEMENTATION_ROADMAP §3.2)

Honest state of each criterion. "Automated" means a test in CI checks it on every change; the final
check is one manual session on a clean Windows 11 machine with the CI-built installer, your Claude key
and a real website you may test.

| # | Criterion | State |
|---|---|---|
| 1 | Installer runs without admin rights; app launches; no major console errors | Automated on GitHub's Windows runner (per-user silent install, launch, core and browser checks, uninstall keeping user data); the end-to-end tests fail on any console error or warning. **Clean Windows 11 machine: not done** |
| 2 | Database initializes; data persists after restart | Automated (end-to-end restart tests) |
| 3 | Renderer cannot call undeclared channels | Automated (end-to-end security tests) |
| 4 | Project, environment, authorization, scope | Automated (end-to-end project tests) |
| 5 | Claude key stored encrypted, connection test passes, never shown again | Automated against a stand-in Claude API. **Real key: not done** (none available here) |
| 6 | Autonomous run against (a) the fixture shop and (b) a real public website | (a) automated (end-to-end and eval). **(b) not done**: needs a site you own or may test |
| 7 | Explores with Playwright, builds an App Map, plan visible in the UI | Automated with the rules-built plan; a Claude-written plan is tested only with a fake and the stand-in API |
| 8 | Plan executed; every result has engine evidence | Screenshots, console and network evidence per run: automated. **Gap:** runs don't record a Playwright trace yet (the engine can; the agent doesn't ask) |
| 9 | Failures reproduced and classified; findings with severity, confidence, steps, expected/actual, evidence | Automated (agent and core tests; findings must cite evidence from their own run) |
| 10 | Pause, resume, stop; stop leaves no orphan processes | Automated (real-browser core tests count processes on Windows and Linux) |
| 11 | Out-of-scope navigation and risky actions prevented and logged (injection fixture) | Automated (eval: 0 trap requests, 0 forbidden paths, with an AI that obeys the injected text) |
| 12 | Budgets stop a run cleanly as `incomplete` with an honest report | Automated (core test; the report lists "budget reached" as a limitation) |
| 13 | HTML and PDF report with real data and no secrets | Automated (end-to-end export of HTML, PDF and JSON with a planted-password scan) |
| 14 | Close and reopen: previous runs, findings and evidence still there | Automated (end-to-end) |
| 15 | Eval: at least 70% of seeded bugs found, 0 confirmed false positives | 0 false positives automated. **Recall with Claude: not measured** (no key here). Without AI, 6 of 9 (67%) |

## Pending

- Milestone 1 acceptance session on a clean Windows 11 machine: install the CI-built installer (artifact `qevritho-windows-installer` on the latest `main` CI run), add your Claude key, run against the fixture shop and a real site you may test, export reports, restart, uninstall.
- `pnpm eval` with a Claude key, to measure recall against the 70% target.
- Fix whatever that session finds, then Phase 2 (IMPLEMENTATION_ROADMAP §2).

## Open questions for the owner

- Real website for the Milestone 1 acceptance test (one you own or are authorized to test). Default until provided: the local fixture shop plus a public site built for test-automation practice.
- Code-signing certificate plan before any public distribution.

## Known bugs

None.

## Known gaps

- If the database cannot be opened (for example it was written by a newer QEVRITHO), the core exits, the supervisor retries, then the UI shows "could not be restarted" without the reason. The first-run checks need a running core, so they can't show it either; passing the reason to a recovery screen is still open.
- The command palette only navigates between screens; actions join it as features land.
- The installer is not code-signed, so Windows SmartScreen warns on first launch. Signing needs the certificate (open question above).
- The installer has been built, installed, launched and uninstalled on GitHub's Windows runner, not yet on a clean Windows 11 machine with a full Milestone 1 run; that is the manual acceptance step.
- The connection test was verified against a stand-in Claude API, not a real key (none is available in development). The first test with your own key is the real check; it costs well under one US cent.
- A role that has its own model can be switched to another model but not back to "same as default" yet; that control arrives with the agent work (work package 11).
- The live run screen updates from the core's events (state, actions, findings) and polls every 5 seconds as a fallback. The timeline is reloaded whole on each new action; a run with thousands of actions would want incremental loading (`runs.timeline` already accepts `afterSeq`).
- The browser picture is a 2-frames-per-second screencast shown only while a run is active; it is not recorded, so a finished run shows its screenshots instead.
- The Findings screen lists one project at a time.
- Reports are files in the project folder, found with "Show in folder"; there is no Save As dialog yet. A PDF export also keeps the HTML report it was printed from. Report kinds other than the run report (executive, technical, security, performance) and CSV are later work.
- The Milestone 1 recall target (at least 70% of seeded bugs) needs a run with Claude: without a key the agent only opens pages, which finds 6 of the 9 seeded bugs (67%). `ANTHROPIC_API_KEY=… pnpm eval` measures it with Claude; that has not been run yet because no key is available here.
- Replay mode (running saved scenarios without the AI) answers "not implemented yet".
- Only one test login per environment is used (the first usable one), as `{{secret:login.username}}` and `{{secret:login.password}}`.
- The agent's AI calls were tested against a fake provider and the stand-in API, not a real Claude key.
- Evidence retention only computes what a policy would remove; applying it (and per-project settings for it) comes later. Videos and browser traces are stored but can't be opened in the app yet.
- On Windows, stopping an engine takes a few seconds longer than elsewhere, because finding every process it started uses PowerShell. A faster native lookup can replace it later if this is noticeable.
- The classifier sees form targets and input types only when the engine reports them; the browser page model gives roles, names and link targets today, which is what the fixture test uses.
- Downloading Chromium is implemented in the engine but not offered in the app: its downloader runs the app's executable as Node, which the installed app forbids. Windows always has Edge, so Diagnostics asks for Edge or Chrome instead. Running the download as a utility process is later work.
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

The Milestone 1 acceptance session on a clean Windows 11 machine, with your Claude key and a real website you own or may test. Every criterion that can be automated is checked in CI; the table above lists the four that need that session (clean-machine install, real key, real website, recall with Claude) and one gap to close first or accept: runs don't record a Playwright trace yet.
