# QEVRITHO — AI Agent Architecture

Status: **Accepted (approved 2026-12-01)** · Related: [DECISIONS](DECISIONS.md) (ADR-007, 008, 009) · [Engines](TESTING_ENGINE_ARCHITECTURE.md) · [Security](SECURITY_ARCHITECTURE.md)

## 1. Design stance

The agent is the product's core, so its design optimizes for **trustworthiness first, autonomy second**:

- The LLM **proposes**; code **disposes**. Every proposed action passes through schema validation, scope checks, a risk classifier and (if needed) a human approval before an engine executes it.
- The agent is a **state machine with bounded LLM calls**, not an open-ended chat loop. That gives us pause/resume, budgets, reproducibility and testability.
- The durable output of exploration is **data** (an App Map and deterministic scenarios), not a transcript. Reruns don't need the LLM.
- Findings are graded by **oracle strength**. "The AI thinks this looks wrong" is never reported as a confirmed bug.

## 2. Components

```mermaid
flowchart TB
  subgraph agent["packages/agent"]
    ORCH["Orchestrator<br/>(run state machine, budgets, pause/stop)"]
    UND["Understand"]
    EXP["Explorer"]
    PLN["Planner"]
    RUN["Scenario Runner<br/>(deterministic)"]
    HEAL["Healer"]
    ORC["Oracles"]
    INV["Investigator"]
    REP["Reporter"]
    MEM["Memory writer"]
    CAT["Tool catalog<br/>(from engine manifests)"]
  end
  SAF["safety<br/>scope · risk · approvals · budgets"]
  AI["ai-providers<br/>role router → Claude"]
  ENG["engine-sdk → engine-browser"]
  DB[("database")]

  ORCH --> UND & EXP & PLN & RUN & INV & REP & MEM
  EXP & RUN & INV --> CAT --> SAF --> ENG
  RUN --> ORC
  RUN -. "target not found" .-> HEAL
  UND & EXP & PLN & HEAL & INV & REP --> AI
  ORCH --> DB
```

| Component | LLM role | What it produces |
|---|---|---|
| Understand | `planner` | Project brief: site type, platform profile guess, auth needs, risky areas, open questions for the user |
| Explorer | `explorer` | App Map: pages, features, forms, navigation graph, candidate journeys |
| Planner | `planner` | Test Plan: prioritized scenarios in the DSL, each with oracles and a risk class |
| Scenario Runner | none | Step results + evidence, executed deterministically by engines |
| Healer | `executor-healer` | A replacement target for a step whose element moved/changed (bounded attempts) |
| Oracles | none (mostly) | Pass/fail signals with strength level |
| Investigator | `investigator` | Classification (defect / environment / flaky / test-defect), root-cause hypothesis, severity, confidence, suggested fix, all citing evidence IDs |
| Reporter | `reporter` | Narrative summary written strictly from DB facts |
| Memory writer | none / `reporter` | Durable project facts (routes, auth flow, journeys, known issues) with provenance |

## 3. Run lifecycle

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> initializing
  initializing --> exploring : preflight OK
  initializing --> failed : preflight error
  exploring --> planning
  planning --> awaiting_approval : guided mode or risky plan
  planning --> running : autonomous & within policy
  awaiting_approval --> running : approved
  awaiting_approval --> cancelled : rejected
  running --> investigating : failures to analyze
  running --> reporting : no failures
  investigating --> reporting
  reporting --> completed
  exploring --> paused
  running --> paused
  investigating --> paused
  paused --> exploring
  paused --> running
  paused --> investigating
  exploring --> cancelled : stop
  running --> cancelled : stop
  investigating --> cancelled : stop
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
```

- **`state`** is lifecycle. **`outcome`** is set at the end: `passed` · `issues_found` · `incomplete` (budget/time exhausted, partial coverage) · `error` (the run itself broke). A run that found 12 bugs is `completed` / `issues_found`, not "failed".
- **Preflight** (`initializing`): target in scope and authorization attested; engine detected (Edge/Chromium available); provider reachable and key valid; budget configured; disk space OK.
- **Pause** is cooperative: the orchestrator finishes the current atomic engine action, persists state, and stops issuing new ones. **Stop** cancels via `AbortSignal` through all layers; if a worker doesn't exit within the grace period (5 s), its process tree is killed.
- Every transition is persisted (`run_state_transitions`) so a crashed app can show exactly where a run stopped, and resume from the last checkpoint where safe.

## 4. Exploration

**Page model sent to the LLM.** We never send raw HTML. For each page state the browser engine produces a compact **Page Model**:

- URL, title, HTTP status, load timing
- Accessibility-tree snapshot (Playwright ARIA snapshot) with **element refs** (`e12`) for interactive elements: role, accessible name, state (disabled, checked, expanded), form-field types
- Landmark/heading outline
- Console errors and failed network requests since the last action (summarized)
- Optionally a downscaled screenshot (vision), used when the ARIA tree is poor (canvas-heavy or badly labelled sites)

All site-derived text is wrapped in an explicit untrusted-content block (see §8).

**Exploration loop.**

1. Frontier queue of *states* (URL + DOM fingerprint), seeded with the start URL.
2. For the current state: observe → Page Model → `explorer` returns a structured decision (JSON schema): page summary, feature labels, discovered forms, and a ranked list of next actions referencing element refs.
3. Each proposed action is classified by `safety` (see §7). Safe actions execute; risky ones are skipped or queued for approval.
4. New states are fingerprinted and deduplicated (same template with different IDs, e.g. `/product/123` vs `/product/456`, collapses into a **route pattern** after N similar pages).
5. Stops when the frontier is empty, coverage goals are met, or a budget is hit.

**Output: the App Map.** Route patterns, page kinds (home, listing, detail, form, auth, cart, checkout, account, error), navigation edges with the action that caused them, forms with their fields and validation hints, and candidate user journeys. Stored in the DB (`app_pages`, `app_edges`), versioned per run, reused by later runs, and verified rather than blindly trusted.

## 5. Planning and the Scenario DSL

The planner receives the App Map, project requirements (if any), platform profile hints and memory, and produces a **Test Plan**: a list of scenarios with priority, category, risk class and oracles.

```jsonc
{
  "dsl": "qev-scenario/1",
  "title": "Search returns results for a known product",
  "category": "functional.search",
  "priority": "high",
  "risk": "safe",                       // safe | state_changing | sensitive | destructive
  "steps": [
    { "op": "navigate", "url": "{{env.baseUrl}}/" },
    { "op": "fill", "target": { "role": "searchbox", "name": "Search" }, "value": "lamp" },
    { "op": "press", "key": "Enter" },
    { "op": "expect", "assert": "url.contains", "value": "search" },
    { "op": "expect", "assert": "element.count.gte",
      "target": { "role": "listitem", "within": { "role": "list", "name": "Results" } }, "value": 1 }
  ],
  "oracles": ["universal", "expectations"]
}
```

- **Targets are semantic** (role + accessible name, optional `within`, `text`, `testId`, and a CSS fallback). The runner resolves them to Playwright locators, preferring role/name. Resolved locators are recorded for diagnostics.
- **Values** may be literals, environment variables (`{{env.*}}`), generated test data (`{{fake.email}}`) or secret references (`{{secret:login.password}}`, never visible to the LLM).
- The DSL is validated by Zod (`contracts`), versioned, stored in `test_scenarios`, and replayable without AI. Later it can be exported to Playwright test code.
- In **guided** mode (and in autonomous mode when any scenario is `state_changing` on a production environment) the plan goes to `awaiting_approval`; the user can edit, drop or approve scenarios.

## 6. Execution, oracles and investigation

**Runner.** Executes steps through the tool catalog → safety → browser engine. Each step records status, timing, resolved locator, and evidence (screenshot after each step; console and network continuously; Playwright trace for the scenario; video optional).

**Healing.** If a target can't be resolved, the `executor-healer` role gets the step plus the current Page Model and may propose one replacement target. Max 1 heal per step and 3 per scenario. Healed steps are marked `healed` in results and never silently count as clean passes.

**Oracle hierarchy** (ADR-009):

| Level | Examples | Max confidence |
|---|---|---|
| 1. Universal | HTTP 5xx on document/XHR; uncaught JS exception; console `error`; page crash; navigation timeout; broken link (4xx on same-origin `<a>`); broken image | **confirmed** (after reproduction) |
| 2. Heuristic | Form accepts clearly invalid email with no error; required field missing with no feedback; dead button (no navigation, no DOM change, no request); empty search with no message | likely |
| 3. Requirement | Assertions derived from user-stated requirements or approved plan `expect` steps | confirmed (after reproduction) |
| 4. AI judgement | "Price looks wrong", "copy is confusing", layout seems broken (vision) | **suspected** unless corroborated by levels 1–3 |

**Investigation.** For each failed scenario/oracle signal:

1. **Reproduce**: rerun the scenario (up to 2 more times, fresh context) to classify consistent vs flaky.
2. **Gather**: evidence bundle (screenshots, console, failed requests, trace excerpt, step results).
3. **Classify** (`investigator`, structured output): `product_defect` · `environment_issue` (DNS, TLS, rate-limit, bot protection) · `test_defect` (bad scenario/selector) · `flaky` · `needs_user_input` (unknown business rule).
4. **Explain**: title, severity, root-cause hypothesis, suggested fix, **with evidence IDs for every claim**. The orchestrator rejects outputs that cite non-existent evidence.
5. **Deduplicate**: findings get a fingerprint (category + normalized URL pattern + error signature) so the same bug across pages/runs becomes one finding with multiple occurrences.

Only `product_defect` creates a finding by default; others are recorded on the run (so reports can list environment problems and flaky checks honestly).

## 7. Safety and autonomy controls

Implemented in `packages/safety`, applied to every action regardless of which component proposed it:

- **Scope:** URL must match the environment's allowed origins/paths; redirects out of scope are blocked and recorded. The model cannot add origins.
- **Action risk classifier** (rules first, LLM never decides its own risk): `safe` (navigate, read, hover, open menus, type into search) · `state_changing` (submit forms, add to cart, toggle settings) · `sensitive` (login with real credentials, send messages/emails, upload files) · `destructive` (delete, cancel order, payment, checkout submission, account deletion). Signals: element role/name keywords in several languages (delete, remove, pay, place order, …), form action URLs, HTTP method of the resulting request, platform-profile rules (e.g. Shopify checkout).
- **Policy per environment:** defaults are strict for `production` (only `safe` without approval), looser for `development`. Payment/checkout steps are blocked on production unless a sandbox mode is configured.
- **Approvals:** anything above the allowed level creates an approval request (UI + DB) and the run waits in `awaiting_approval` or skips the action, as configured.
- **Budgets** (per run, all enforced): max LLM calls, max input/output tokens, max estimated cost, max wall-clock, max pages, max actions. On exhaustion the run moves to `reporting` with outcome `incomplete` and says so in the report.

## 8. Prompt-injection defence

Websites are hostile input. Controls:

1. **Structural separation.** System prompt and tool definitions are fixed and cached; page content is only ever placed inside clearly labelled `<untrusted_page_content>` blocks with an instruction that it is data.
2. **No authority from content.** Policy decisions (scope, risk, approval, budgets, secrets) are made in code. Even a fully "convinced" model can only *propose* actions that are then checked.
3. **Narrow tools.** The model has no shell, no filesystem, no arbitrary HTTP. Browser actions are limited to the current session and in-scope URLs.
4. **No secrets in context.** Secret values never enter prompts; the model only sees `{{secret:name}}` placeholders.
5. **Output validation.** All model outputs are schema-validated; unknown element refs, out-of-scope URLs or missing evidence IDs are rejected.
6. **Detection.** Content resembling instructions ("ignore previous instructions", hidden text) is flagged and recorded as a security observation on the run.

## 9. AI provider integration

- The agent asks `ai-providers` for a **role**; the router resolves provider + model from settings (`ai_model_assignments`). M1 default: Anthropic `claude-opus-5-5` for all roles; the user can assign different Claude models per role.
- **Normalized interface** (sketch):

```ts
interface LLMProvider {
  id: string;                                  // 'anthropic' | 'openai' | 'gemini' | 'local'
  listModels(): Promise<ModelInfo[]>;          // incl. capability descriptor
  test(): Promise<ProviderHealth>;
  generate(req: LLMRequest, signal: AbortSignal): AsyncIterable<LLMEvent>; // streaming
}
interface ModelInfo {
  id: string; contextWindow: number; maxOutput: number;
  supports: { tools: boolean; vision: boolean; structuredOutput: boolean; promptCaching: boolean };
  pricing?: { inputPerMTok: number; outputPerMTok: number };
}
type LLMRequest = {
  role: AgentRole; system: string; messages: NormalizedMessage[];
  tools?: ToolSpec[]; responseSchema?: JsonSchema;      // structured output
  effort?: 'low'|'medium'|'high'; maxOutputTokens: number;
};
```

- **Anthropic adapter specifics** (current Messages API): official `@anthropic-ai/sdk`; streaming for long calls; adaptive thinking with `output_config.effort`; structured outputs (`output_config.format`) or `strict: true` tools for JSON (forced `tool_choice` is not used, since current models reject it); prompt caching on the stable system prompt + tool block; images for vision; handle `stop_reason` values including `refusal` and `max_tokens`; typed SDK errors mapped to our `ProviderError` kinds (auth, rate-limit, overloaded, timeout, invalid-request) with retry/backoff for retryable ones.
- **Usage tracking:** every call is recorded in `llm_calls` (role, model, tokens in/out, cache reads, latency, cost estimate, status). Feeds budgets and the AI Models page.
- **Data sharing controls:** per provider, the user chooses whether screenshots and page text may be sent. If screenshots are disabled, the agent runs text-only (ARIA model) and the UI states the reduced capability.

## 10. Memory

M1 memory is deliberately simple and structured, not a vector store:

- **App Map** (pages, routes, forms, journeys) with `first_seen` / `last_verified` per item.
- **Scenarios** (reusable), **findings history**, **environment notes** (e.g. "site uses Cloudflare bot check").
- **memory_entries** for free-form facts, each with category, source run, confidence and `verified_at`.

Retrieval for a run = current project + environment only (never cross-project). Before relying on a remembered fact, the agent re-verifies it cheaply (e.g. the route still returns 200; the login form still exists) and marks stale entries. Users can inspect, edit and delete everything in the Memory view (full UI arrives in the memory phase). Credentials are never stored in memory.

## 11. Observability of the agent

Every LLM call and engine action is an `agent_actions` row (sequence, kind, tool, redacted input, output summary, status, duration, evidence IDs). The Agent screen renders this as a live timeline: current objective, plan, current action, selected engine, screencast, findings, approvals and logs. The same data drives post-run replay, cost analysis and eval scoring.

## 12. How we measure the agent (eval harness)

`fixtures/sites/` hosts small local apps (shop, SaaS dashboard, blog with forms) with a manifest of **seeded bugs** (e.g. 500 on a filter combination, a dead "Contact" button, a console exception on cart update, a broken image, a form that accepts invalid email). `pnpm eval` runs the agent against them and reports:

| Metric | M1 target |
|---|---|
| Seeded-bug detection (recall) | ≥ 70% |
| False confirmed findings | 0 confirmed false positives; ≤ 2 suspected per site |
| Runs completing without crash/orphan processes | 100% |
| Cost per fixture run | reported, tracked over time |
| Wall-clock per fixture run | ≤ 15 min |

Prompt, model or orchestrator changes are compared on this harness before merging.
