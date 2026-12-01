# QEVRITHO — Testing Engine Architecture

Status: **Accepted (approved 2026-12-01)** · Related: [DECISIONS](DECISIONS.md) (ADR-006, 015) · [AI agent](AI_AGENT_ARCHITECTURE.md)

## 1. Goal

Add new testing engines (ZAP, k6, Lighthouse, axe-core, Semgrep, OSV-Scanner, Maestro, Appium, MobSF…) **without touching the orchestrator, the UI shell or the database core**. An engine is a package that implements one contract and declares what it can do in a manifest.

## 2. Concepts

| Concept | Meaning |
|---|---|
| **Engine** | A package (`packages/engine-*`) that wraps one tool family, e.g. `engine-browser` (Playwright). |
| **Manifest** | Static description: id, version, capabilities, requirements, safety classes, action schemas. |
| **Capability** | A named, versioned thing an engine can do, e.g. `browser.navigate@1`, `browser.pageModel@1`, `a11y.scan@1`, `perf.lighthouse@1`. The agent plans against capabilities, not engines. |
| **Session** | A live, stateful execution context (a browser context, a ZAP scan, a device connection). Always explicitly closed. |
| **Action** | One validated operation inside a session; returns a structured `EngineResult`. |
| **ExecutionHost** | Where the worker runs: `local` (M1), later `remote-macos`, `ci`, `device-farm`. |
| **Worker** | The child process hosting an engine session (ADR-002). |
| **Platform Profile** | Knowledge layer for Shopify/WordPress/Wix/etc.: detection rules, known journeys, risky actions, safe test data. Not an engine. |

## 3. The contract

```ts
// packages/engine-sdk/src/contract.ts (sketch)
export interface EngineManifest {
  id: string;                          // 'browser'
  version: string;                     // semver of the adapter
  displayName: string;
  capabilities: CapabilityDecl[];      // see below
  requirements: {
    os?: Array<'win32' | 'darwin' | 'linux'>;
    binaries?: BinaryRequirement[];    // e.g. { name: 'msedge', optional: true }
    network?: 'none' | 'target' | 'internet';
  };
  licence: { spdx: string; distribution: 'bundled' | 'download' | 'user-installed' };
}

export interface CapabilityDecl {
  name: string;                        // 'browser.click'
  version: number;
  input: ZodSchema;                    // validated before execution
  output: ZodSchema;
  safety: 'passive' | 'interactive' | 'active' | 'destructive';
  description: string;                 // used to build the agent's tool descriptions
}

export interface TestEngine {
  manifest: EngineManifest;
  detect(host: ExecutionHost): Promise<DetectionReport>;      // installed? version? healthy?
  install?(host: ExecutionHost, opts: InstallOptions): Promise<DetectionReport>;
  openSession(cfg: SessionConfig, ctx: EngineContext): Promise<EngineSession>;
}

export interface EngineSession {
  id: string;
  execute(action: { capability: string; input: unknown }, signal: AbortSignal): Promise<EngineResult>;
  close(): Promise<void>;
}

export interface EngineContext {
  runId: string;
  artifactsDir: string;               // run-scoped temp dir for evidence files
  resolveSecret(ref: string): Promise<string>;   // via core → main; value never logged
  emit(event: EngineEvent): void;     // console, network, screencast frames, progress
  scope: ScopePolicy;                 // engines enforce scope too (defence in depth)
}
```

### Structured results (spec Rule 5)

```ts
export type EngineResult =
  | { status: 'ok';        data: unknown; evidence: EvidenceDraft[]; timings: Timings }
  | { status: 'assertion_failed'; data: unknown; evidence: EvidenceDraft[]; message: string }
  | { status: 'error'; kind: EngineErrorKind; message: string; evidence: EvidenceDraft[]; retryable: boolean };

export type EngineErrorKind =
  | 'engine_failure'      // the tool crashed / bug in adapter
  | 'network_failure'     // DNS, TLS, connection refused
  | 'configuration_error' // missing binary, bad settings
  | 'authentication_error'
  | 'timeout'
  | 'cancelled'           // user stop / abort signal
  | 'unsupported'         // capability not available on this host/OS
  | 'out_of_scope'        // blocked by scope policy
  | 'target_not_found';   // element/route could not be resolved
```

The distinction between `assertion_failed` (the *application* misbehaved) and `error` (the *test infrastructure* misbehaved) is what keeps reports honest.

## 4. Registry and tool catalog

```mermaid
flowchart LR
  E1["engine-browser<br/>manifest"] --> REG["Engine registry<br/>(core-service)"]
  E2["engine-a11y (later)"] --> REG
  E3["engine-zap (later)"] --> REG
  REG --> DET["Dependency manager<br/>detect / install / health"]
  REG --> CAT["Agent tool catalog<br/>(capabilities that are installed,<br/>allowed by policy, supported on host)"]
  CAT --> AG["Agent"]
  DET --> DIAG["Diagnostics page"]
```

- `core-service` registers engines at start-up (one line per engine in M1; a signed plugin directory can come later).
- The **tool catalog** exposes only capabilities that are (a) installed and healthy, (b) supported on the current host/OS and (c) allowed by the environment's safety policy. Unsupported capabilities are visible to the planner as *unavailable*, so plans and reports can say "not tested: requires X".
- The **dependency manager** runs `detect()` for each engine, shows results on the Diagnostics page with remediation steps, and offers `install()` where the licence allows download.

**Adding a new engine** = create `packages/engine-xyz`, implement `TestEngine`, add its result tables/evidence kinds if genuinely new (a migration), register it. No changes to agent, IPC or UI shell; the UI gets generic engine status/evidence views, and engine-specific views are added as feature modules.

## 5. Browser engine (Milestone 1)

**Tool:** Playwright (Apache-2.0). **Browsers:** Microsoft Edge via `channel: 'msedge'` on Windows (always installed, zero download); bundled Playwright Chromium downloaded on demand to `%LOCALAPPDATA%\QEVRITHO\tools` for reproducibility. Firefox and WebKit come in the cross-browser phase.

M1 capabilities:

| Capability | Safety | Notes |
|---|---|---|
| `browser.navigate` | interactive | scope-checked, records status/redirects |
| `browser.pageModel` | passive | ARIA snapshot with element refs, outline, forms, errors since last action |
| `browser.screenshot` | passive | viewport or full page |
| `browser.click` / `hover` / `press` | interactive | by element ref or semantic target |
| `browser.fill` / `select` / `check` | interactive | values may be `{{secret:*}}` refs, resolved in-worker |
| `browser.submit` | active | classified by safety before execution |
| `browser.expect` | passive | assertion primitives used by the DSL |
| `browser.screencast` | passive | low-fps JPEG frames to the UI (the target never renders inside Electron) |
| `browser.trace` | passive | Playwright trace zip per scenario |
| `browser.login` | active | recorded login flow with secret refs; stores session state per environment, encrypted |

Session hygiene: a fresh **browser context** per scenario (isolated cookies/storage), no user profile, downloads go to a quarantined run folder, `file://` and other schemes blocked, permission prompts denied by default, viewport configurable (default 1366×768).

Continuous collectors (attached to every page): console messages, page errors, request failures, responses ≥ 400, timings. These feed the universal oracles.

## 6. Roadmap of engines

| Phase | Engine | Tool(s) | Distribution | Licence note |
|---|---|---|---|---|
| M1 | browser | Playwright + Edge/Chromium | npm + on-demand browser download | Apache-2.0 |
| Cross-browser | browser (Firefox, WebKit) | Playwright | on-demand download | Apache-2.0 |
| Visual | visual | Playwright screenshots + `pixelmatch`/`odiff` | npm | ISC / MIT |
| Accessibility | a11y | axe-core (injected into Playwright page) | npm | **MPL-2.0** (file-level copyleft; keep unmodified) |
| API | api | Built-in HTTP layer (undici) + schema validation | npm | MIT |
| Performance | perf-web | Lighthouse | npm / on-demand | Apache-2.0 |
| Performance | load | k6 | user-installed / downloaded binary | **AGPL-3.0**: run as external process only |
| Security | dast | OWASP ZAP (needs Java) | user-installed / guided download | Apache-2.0 |
| Security | sast | Semgrep CE | user-installed | **LGPL-2.1**; registry rules have separate licence |
| Security | deps | OSV-Scanner | downloaded binary | Apache-2.0 |
| Mobile | android | Maestro, ADB, Appium | user-installed SDKs | Apache-2.0 |
| Mobile security | mobsf | MobSF (Docker/Python) | user-installed | **GPL-3.0**: external service only |
| Code | code | tree-sitter, framework detectors, Semgrep | npm / external | various |

Licence notes are engineering flags, not legal advice; a legal review is required before commercial release.

## 7. Engine acceptance checklist

Every engine must, before it is enabled in a release:

1. Implement `detect()` with accurate, actionable remediation messages.
2. Return only structured `EngineResult`s and map every tool failure to an `EngineErrorKind`.
3. Respect `AbortSignal` and leave **no orphan processes** (verified by a test that counts processes after cancel on Windows).
4. Enforce scope and never act outside the run's artifacts directory.
5. Redact secrets from its outputs (shared redaction utility + tests with planted secrets).
6. Ship unit tests plus an integration test against a local fixture.
7. Document capabilities, requirements, limitations and licence in `docs/engines/<id>.md`.
