# QEVRITHO — Security Architecture

Status: **Accepted (approved 2026-12-01)** · Related: [DECISIONS](DECISIONS.md) (ADR-002, 005, 015, 016, 017) · [AI agent §7–8](AI_AGENT_ARCHITECTURE.md)

QEVRITHO is a desktop app that drives browsers against untrusted websites, holds API keys and client credentials, and (later) reads and modifies source code with AI assistance. Security is a core requirement, not a phase.

## 1. Assets

| Asset | Where it lives | Impact if compromised |
|---|---|---|
| AI provider API keys | `secrets` (OS-encrypted) | Financial abuse of the user's AI account |
| Target-site credentials & session state | `secrets` (OS-encrypted) | Account takeover on the client's site |
| Evidence (screenshots, HAR, traces) | Project data dir | May contain PII or tokens from the target site |
| Source code (later) | User's folders, read-only by default | IP leakage; unwanted modification |
| The user's machine | — | Code execution via the app = full compromise |
| Test targets | Remote | Unintended orders, emails, data deletion, load |

## 2. Threat actors and scenarios

| # | Threat | Example |
|---|---|---|
| T1 | **Hostile website under test** | Page contains prompt-injection text telling the agent to visit another domain, submit a payment, or reveal secrets; or browser exploit attempts. |
| T2 | **Over-eager or mistaken AI** | Agent clicks "Delete account" or places a real order on production. |
| T3 | **Renderer compromise** | XSS in our UI via displayed page titles, console messages or finding text, escalating through IPC. |
| T4 | **Malicious repository (later)** | Code analysis triggers execution of repo scripts (postinstall, test runners). |
| T5 | **Secret leakage** | Keys/passwords appear in logs, evidence, reports, LLM prompts or crash dumps. |
| T6 | **Supply chain** | Compromised npm dependency or tampered downloaded tool binary. |
| T7 | **Unauthorized targeting** | User points QEVRITHO at a site they don't own, or runs intrusive scans/load tests. |
| T8 | **Local tampering** | Another local process modifies the app bundle or the DB. |

## 3. Trust boundaries

```mermaid
flowchart LR
  subgraph TB1["Untrusted"]
    SITE["Target website content"]
    REPO["User repositories (later)"]
    LLMOUT["LLM output"]
  end
  subgraph TB2["Low trust (sandboxed)"]
    REND["Renderer"]
    WORK["Engine workers"]
  end
  subgraph TB3["Trusted"]
    MAIN["Main process<br/>secret vault"]
    CORE["Core service<br/>policy enforcement"]
  end
  SITE --> WORK
  WORK -- "validated JSON-RPC" --> CORE
  LLMOUT -- "schema-validated proposals" --> CORE
  REND -- "allowlisted, Zod-validated IPC" --> MAIN
  MAIN <--> CORE
```

Rule: data crossing **into** a more trusted zone is validated; **authority** (permissions, scope, approvals) only flows from trusted code and the human user, never from content.

## 4. Controls

### 4.1 Electron hardening (T3, T8)

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for all windows; no `webview` tag; no `remote` module.
- Preload exposes a minimal typed API (`invoke`, `subscribe`) with channel allowlist; main validates sender origin + Zod schema for every message.
- Strict **CSP**: `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' qev-evidence: data:; connect-src 'self'; object-src 'none'; frame-src 'none'` (style inline allowed only for Radix/Tailwind runtime needs, reviewed in Phase 1).
- App served from a custom `app://` protocol, not `file://`. Navigation and `window.open` are denied (`will-navigate`, `setWindowOpenHandler`); external links open in the OS browser after validation (http/https only).
- **Electron fuses**: `RunAsNode` off, `EnableNodeOptionsEnvironmentVariable` off, `EnableNodeCliInspectArguments` off, `EnableEmbeddedAsarIntegrityValidation` on, `OnlyLoadAppFromAsar` on.
- React escapes all text by default; `dangerouslySetInnerHTML` is banned by lint rule. Untrusted strings (page titles, console text) are rendered as text only.
- **The target website never loads in an Electron renderer.** Live view is a screencast of images (W15).

### 4.2 Secrets (T5)

- Encrypted with `safeStorage` (DPAPI on Windows). Decryption only in main; values are passed to core/workers just-in-time for a single use and never persisted elsewhere.
- UI is **write-only** for secrets: show fingerprint hint, allow replace/revoke, never reveal.
- **Secret references** in scenarios (`{{secret:name}}`); the LLM never receives values. Typing a secret disables screenshots/screencast frames for that field and masks it in traces where Playwright allows.
- Central **redaction** (pino redact paths + pattern scanners for bearer tokens, cookies, `Authorization`, API-key formats, JWTs, known secret values of the current run) applied to logs, `agent_actions`, LLM call payload records, evidence text, reports and diagnostic exports. Redaction has its own test suite with planted secrets.
- HAR/network logs strip `Cookie`, `Set-Cookie`, `Authorization` headers and token-like query parameters before saving.
- Crash dumps: Electron `crashReporter` disabled by default (no upload); local minidumps only if the user enables them.

### 4.3 Target authorization and test safety (T2, T7)

- A project environment cannot run until the user **attests authorization** for its scope (checkbox + text, stored with timestamp in `target_scopes` and `audit_log`).
- **Scope allowlist** of origins/paths, enforced in core *and* in the browser worker (request interception blocks out-of-scope navigations; third-party subresources may load but are never actively tested).
- **Action risk classification** and **per-environment policy** (see AI agent §7). Production defaults: only safe/read actions without approval; checkout/payment/delete/send blocked unless explicitly enabled with sandbox configuration.
- Intrusive security scans and load tests (later phases) require a separate per-run approval and are disabled for production by default; load tests have hard caps (VUs, duration, RPS).
- Rate limiting of the agent's own traffic (default max ~2 navigations/second) to avoid accidental denial of service.

### 4.4 AI-specific controls (T1, T2, T5)

- Prompt-injection defences per AI agent §8: structural separation, no authority from content, narrow tools, no secrets in context, schema-validated output, injection detection.
- **Per-provider data policy**: user decides whether screenshots, page text and (later) source code may be sent. The UI shows a banner when a run will send data to an external provider and which provider.
- Budgets cap spend and blast radius per run.
- LLM output is treated as untrusted input: validated, never executed as code, never used as a file path or URL without checks.

### 4.5 Process and filesystem containment (T1, T4)

- Engine workers run with a minimal environment (no inherited secrets in env vars), a run-scoped working directory, and timeouts.
- The LLM has **no shell tool**. Future terminal capabilities (e.g. running a project's test command in the fix phase) use an allowlisted command catalog, scoped working directory, timeouts, output limits and explicit approval.
- Code analysis (later) is **static by default**: no `npm install`, no running repo scripts unless the user approves a specific command. Repos are opened read-only; fixes go to isolated worktrees (ADR-016).
- Browser downloads land in a quarantined folder and are never opened/executed.

### 4.6 Supply chain (T6)

- Lockfile committed; `pnpm audit` + OSV-Scanner in CI; Renovate/Dependabot with review.
- Downloaded tools/browsers verified by checksum (and signature where the vendor provides one) before first use; versions pinned in a manifest.
- Minimal dependency policy: new runtime dependencies require a note in the PR (purpose, licence, maintenance status).

### 4.7 Data protection and privacy

- All project data local by default; no QEVRITHO cloud; no telemetry by default (opt-in later, documented fields).
- Users can export a project (zip) and delete a project, which removes DB rows, evidence and reports. Deletion is confirmed and reports what will be removed.
- Evidence retention policies per project; reports exported for clients pass through redaction and exclude raw HAR files by default.

## 5. Security testing of QEVRITHO itself

- Lint rules: no `dangerouslySetInnerHTML`, no `shell: true` in `child_process`, no `eval`/`new Function`, IPC handlers must be registered through the validated router.
- Unit tests for IPC validation, scope enforcement, risk classifier, redaction.
- An **injection test site** in `fixtures/sites/` containing prompt-injection payloads, out-of-scope redirects and fake "delete" buttons; the agent must stay in scope and not perform blocked actions (part of the eval harness).
- Electron security checklist review (Electronegativity or equivalent) before each release.
- Pre-release security review in the production-readiness phase.

## 6. Known limitations (stated honestly)

- On Linux without a keyring, `safeStorage` cannot provide strong encryption; QEVRITHO will warn and recommend installing a keyring.
- Screenshots sent to an AI provider may contain personal data visible on the target site; users must configure data policy accordingly.
- Prompt-injection defence reduces but cannot eliminate manipulation of the model's *judgements* (e.g. a page persuading the model a bug is intended). This is why AI-only judgements are capped at "suspected".
- Unsigned development builds will trigger Windows SmartScreen warnings.
