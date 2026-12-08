# @qevritho/contracts

The shared language of QEVRITHO: Zod schemas and TypeScript types used by every process (renderer,
main, core service and engine workers). It has **no internal dependencies** and no Node or DOM
typings, so the sandboxed renderer can import it safely.

| Module        | Contents                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `common`      | `Id` (ULID), timestamps, `HttpUrl` (http/https only), severity, confidence, oracle levels, risk classes, `capConfidence`        |
| `project`     | Project, Environment, TargetScope, create and scope-attestation inputs                                                          |
| `run`         | Run modes, lifecycle states and allowed transitions, outcomes, budgets and usage                                                |
| `finding`     | Finding (must cite evidence), Evidence (relative paths only), categories, `formatFindingKey`                                    |
| `scenario`    | Scenario DSL v1 (`qev-scenario/1`): semantic targets, steps, template refs (`{{env.*}}`, `{{secret:*}}`, `{{fake.*}}`)          |
| `ai`          | Provider kinds, agent roles, model capabilities, role requirements, normalized LLM request/event types, `LLMProvider` interface |
| `engine`      | Engine manifest, capability names, safety classes, `EngineResult` and `EngineErrorKind`                                         |
| `ipc`         | The IPC channel allowlist with request/response schemas, event topics, `validateIpcRequest`                                     |
| `rpc`         | Main ↔ core RPC messages and `CoreHealth`                                                                                       |
| `vault`       | Secret records (ciphertext only) and the core-only channels main uses (`CORE_CHANNELS`)                                         |
| `safety`      | Safety switches, gate decisions and approval requests                                                                           |
| `agent`       | Agent timeline, App Map, test plans and results as the UI reads them                                                            |
| `report`      | `RunReport` (the JSON report model) and report records                                                                          |
| `diagnostics` | First-run and Diagnostics checks (`DiagnosticsReport`) and the disk-space thresholds                                            |

Design references: [DATABASE_SCHEMA](../../docs/DATABASE_SCHEMA.md), [AI_AGENT_ARCHITECTURE](../../docs/AI_AGENT_ARCHITECTURE.md),
[TESTING_ENGINE_ARCHITECTURE](../../docs/TESTING_ENGINE_ARCHITECTURE.md), [SYSTEM_ARCHITECTURE §5](../../docs/SYSTEM_ARCHITECTURE.md).

Rules: schemas only plus small pure helpers; no I/O; no imports from other workspace packages
(enforced by `.dependency-cruiser.cjs`).
