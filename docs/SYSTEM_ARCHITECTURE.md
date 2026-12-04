# QEVRITHO — System Architecture

Status: **Accepted (approved 2026-12-01)** · Related: [DECISIONS](DECISIONS.md) · [AI agent](AI_AGENT_ARCHITECTURE.md) · [Engines](TESTING_ENGINE_ARCHITECTURE.md) · [Database](DATABASE_SCHEMA.md) · [Security](SECURITY_ARCHITECTURE.md)

## 1. Guiding principles

1. **AI is the brain, engines are the hands.** The LLM proposes; deterministic code validates, authorizes and executes; engines produce evidence.
2. **Nothing is claimed without evidence.** Every result, finding and report line traces back to an engine execution record.
3. **Local-first.** All data, execution, evidence and reports live on the user's machine. Network is used only for the target site, the chosen AI provider and optional downloads, and the UI says which.
4. **Extend by addition.** New engines, providers, platform profiles and report formats are added as new modules that implement existing contracts, not by editing the core.
5. **Isolation by process.** Untrusted or heavy work runs in separate processes that can be killed cleanly.

## 2. Process model

```mermaid
flowchart LR
  subgraph Desktop["QEVRITHO desktop app"]
    R["Renderer<br/>React UI<br/>(sandboxed, no Node)"]
    P["Preload<br/>typed contextBridge API"]
    M["Main process<br/>window mgmt · IPC gateway<br/>secret vault · protocols"]
    C["Core service<br/>(utilityProcess)<br/>DB · jobs · agent · AI calls<br/>engine registry · evidence"]
  end
  subgraph Workers["Engine workers (child processes)"]
    W1["Browser worker<br/>Playwright → Edge/Chromium"]
    W2["Future: ZAP, k6, Semgrep,<br/>Lighthouse, Maestro…"]
  end
  DB[("SQLite<br/>qevritho.db")]
  FS[("Evidence & reports<br/>on disk")]
  AI(["AI provider API<br/>(Claude first)"])
  T(["Target website"])

  R -- "invoke / subscribe" --> P --> M
  M <-- "MessagePort RPC" --> C
  C <-- "stdio JSON-RPC" --> W1
  C <-- "stdio JSON-RPC" --> W2
  C --> DB
  C --> FS
  C -- HTTPS --> AI
  W1 -- "HTTP(S)" --> T
```

| Process | Trust level | Talks to |
|---|---|---|
| Renderer | Low (displays untrusted text) | Preload API only |
| Main | High | Renderer (validated IPC), core (MessagePort), OS keychain |
| Core service | High | Main, workers, SQLite, filesystem, AI provider |
| Engine workers | Low (handle hostile content) | Core only (stdio), target site |

**Why `utilityProcess` for core?** It is Electron's supported way to run a Node.js service process that can use native modules (better-sqlite3), communicates with main over `MessagePort`, and can be restarted independently if it crashes.

**Why child processes for engines?** Playwright launches browsers as further subprocesses. Isolating each engine session in its own worker gives us a single process tree to kill on cancel/timeout, which is critical on Windows where POSIX signals don't exist (we kill trees with `taskkill /T /F` semantics via a helper, and assign workers to a Windows **Job Object** where supported so children die with the parent).

## 3. Monorepo layout (Milestone 1)

```
qevritho/
├── apps/
│   └── desktop/
│       ├── src/main/          # Electron main: windows, ipc-gateway, secret-vault, protocols, core-supervisor
│       ├── src/preload/       # contextBridge API generated from contracts
│       └── src/renderer/      # React app: app/, routes/, features/, components/, stores/, styles/
├── packages/
│   ├── contracts/             # Zod schemas + TS types: entities, IPC/RPC channels, engine & provider contracts
│   ├── shared/                # logger (pino + redaction), ids (ULID), Result/errors, time, process utils
│   ├── database/              # Drizzle schema, migrations, repositories
│   ├── ai-providers/          # LLMProvider interface, role router, Anthropic adapter
│   ├── engine-sdk/            # TestEngine contract, manifest, worker host/protocol, ExecutionHost
│   ├── engine-browser/        # Playwright engine (worker entry + actions + page model)
│   ├── evidence/              # content-addressed store, redaction, retention
│   ├── safety/                # scope checks, action risk classifier, approvals, budgets
│   ├── agent/                 # orchestrator state machine, roles, prompts, tool catalog, oracles
│   ├── reporting/             # HTML report templates, JSON/CSV export
│   └── core-service/          # composition root: wires everything, RPC server, job queue
├── fixtures/
│   └── sites/                 # local test web apps with seeded bugs (agent eval)
├── tools/                     # repo scripts (eval runner, release helpers)
├── docs/
├── .github/workflows/         # CI: windows-latest + ubuntu-latest
├── pnpm-workspace.yaml · turbo.json · tsconfig.base.json · .npmrc · .gitattributes
└── README.md
```

Packages from the spec that are **deferred** until their phase: `mobile-engine`, `api-engine`, `security-engine`, `performance-engine`, `accessibility-engine`, `visual-engine`, `code-analyzer`, `database-validator`, `integration-manager`, `scheduler`, `notification-manager`, `agent-memory` (memory starts inside `database` + `agent` in M1 as the App Map, and becomes its own package in the memory phase), `system-diagnostics` (starts as a core-service module).

## 4. Module dependency map

Arrows point from a module to what it depends on. Dependencies only flow **downward**; `core-service` is the only composition root that knows concrete implementations.

```mermaid
flowchart TD
  desktop["apps/desktop<br/>(main · preload · renderer)"]
  core["core-service<br/>(composition root)"]
  agent["agent"]
  reporting["reporting"]
  safety["safety"]
  evidence["evidence"]
  database["database"]
  ai["ai-providers"]
  eb["engine-browser"]
  esdk["engine-sdk"]
  shared["shared"]
  contracts["contracts"]

  desktop --> contracts
  desktop --> shared
  desktop -. "spawns" .-> core
  core --> agent
  core --> reporting
  core --> database
  core --> evidence
  core --> ai
  core --> eb
  core --> safety
  agent --> esdk
  agent --> ai
  agent --> safety
  agent --> contracts
  reporting --> contracts
  safety --> contracts
  safety --> esdk
  evidence --> shared
  evidence --> contracts
  database --> contracts
  database --> shared
  ai --> contracts
  ai --> shared
  eb --> esdk
  esdk --> contracts
  esdk --> shared
  shared --> contracts
```

Rules (enforced by `dependency-cruiser` in CI):

- `agent` depends on **interfaces** (`engine-sdk`, `ai-providers` types, repository interfaces in `contracts`), never on `engine-browser`, the Anthropic adapter or `database` directly. That is what makes new engines and providers drop-in.
- The renderer imports only `contracts` (types/schemas) and UI code. It can never import Node-only packages.
- No package imports `apps/*`. No cycles.

## 5. Communication design

### 5.1 Renderer ↔ main (IPC)

- Preload exposes exactly one object: `window.qevritho = { invoke(channel, payload), subscribe(topic, handler) }`.
- `channel` must be in the allowlist generated from `contracts/ipc.ts`; each channel has a Zod request and response schema.
- Main validates: sender frame URL is the app's own origin (`app://qevritho`), channel is allowlisted, payload passes Zod. Invalid → rejected and logged.
- Events (run progress, screencast frames, approval requests) flow main → renderer on allowlisted topics.

Example channel definitions:

```ts
// packages/contracts/src/ipc.ts
export const ipc = {
  'projects.create':  { req: ProjectCreateInput, res: Project },
  'projects.list':    { req: z.object({}),        res: z.array(Project) },
  'runs.start':       { req: RunStartInput,      res: TestRun },
  'runs.control':     { req: z.object({ runId: Id, action: z.enum(['pause','resume','stop']) }), res: TestRun },
  'approvals.decide': { req: ApprovalDecision,   res: Approval },
  'secrets.set':      { req: SecretSetInput,     res: SecretRef },   // write-only
  'providers.test':   { req: z.object({ providerId: Id }), res: ProviderHealth },
} as const;
```

### 5.2 Main ↔ core (RPC)

Typed request/response + event stream over Electron `MessagePort`, same schemas. Main forwards most channels unchanged; it handles `secrets.*` itself, and core asks main for a secret only when an engine needs it at execution time.

### 5.3 Core ↔ engine workers

Line-delimited JSON-RPC over stdio (works identically on Windows, macOS, Linux). Messages: `init`, `detect`, `openSession`, `act`, `observe`, `capture`, `closeSession`, `cancel`, plus streamed `event`s (console, network, screencast frame). Binary artifacts (screenshots, traces, video) are written by the worker into a **run-scoped temp directory** and handed to the evidence store by path, so large payloads never pass through JSON.

## 6. Data locations

| Data | Windows path (default) | Notes |
|---|---|---|
| Settings, DB | `%APPDATA%\QEVRITHO\qevritho.db` | `app.getPath('userData')` |
| Projects (evidence, reports) | `%APPDATA%\QEVRITHO\projects\<projectId>\` | Relocatable per project (e.g. to a larger drive) |
| Logs | `%APPDATA%\QEVRITHO\logs\` | Rotated, redacted |
| Tools/browsers | `%LOCALAPPDATA%\QEVRITHO\tools\` | Machine-local, not roamed |
| Temp (per run) | `%TEMP%\qevritho\<runId>\` | Deleted after evidence is ingested |

Paths use IDs, never user-entered names, to stay well under Windows' 260-character `MAX_PATH` limit that some third-party tools still enforce.

## 7. Windows-specific engineering notes

| Concern | Approach |
|---|---|
| Native module (`better-sqlite3`) | Rebuilt for Electron ABI in CI; prebuilt binaries; smoke test on `windows-latest`. |
| Killing process trees | Job Objects / tree-kill helper; verified by an E2E test that counts processes after cancel. |
| File locking | Windows locks open files: close handles before moving/deleting evidence; retry with backoff; DB in WAL mode. |
| Antivirus / Defender | Browser launches and large writes can be slowed or blocked; diagnostics page detects slow launches and documents exclusions (never configured automatically). |
| Firewall prompts | Engine tools bind only to `127.0.0.1` to avoid Windows Firewall prompts (relevant for ZAP later). |
| Line endings | `.gitattributes` with `* text=auto eol=lf`; scripts are cross-platform Node, not bash. |
| Browsers | Edge is always present on Windows 10/11 → zero-download Chromium-family testing via `channel: 'msedge'`. |
| Installer | NSIS per-user install, no admin rights required. Unsigned builds trigger SmartScreen; signing is needed before public release. |
| Long paths | ID-based paths; avoid deep nesting; documented limitation for third-party tools. |

## 8. macOS and Linux strategy

The architecture has no Windows-only components; Windows is simply the first **verified** platform.

- **Phase 1–2:** CI builds and runs unit/integration tests on Ubuntu too (catches path and line-ending assumptions early). No macOS/Linux installers yet.
- **Later:** add electron-builder targets (`dmg` with notarization; `AppImage`/`deb`), keychain/libsecret notes for `safeStorage`, and enable WebKit testing (Playwright WebKit is most faithful on macOS).
- **iOS:** requires macOS + Xcode. Supported through the `ExecutionHost` abstraction: a future `remote-macos` host runs the iOS engine on a Mac (the user's own or a cloud Mac) and streams results back. QEVRITHO on Windows will report iOS testing as *unavailable* unless such a host is configured.

## 9. Online / offline matrix (shown in the UI)

| Operation | Needs internet | Needs AI provider | OS-specific |
|---|---|---|---|
| Browse projects, history, evidence, reports | No | No | — |
| Manual test execution on a local/dev site | No | No | — |
| Replay saved scenarios against a local site | No | No* | — |
| Autonomous exploration / planning / investigation | Target-dependent | **Yes** (or local model later) | — |
| Testing a public website | Yes | Only for AI features | — |
| Downloading browsers/tools | Yes | No | — |
| Android testing (later) | No | Only for AI features | Android SDK |
| iOS testing (later) | — | — | macOS + Xcode (remote host from Windows) |

\* Unless a step needs AI "healing" because the page changed.
