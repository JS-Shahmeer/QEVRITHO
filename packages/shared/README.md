# @qevritho/shared

Node-side building blocks used by the main process, the core service and engine workers. Not for the
renderer (it uses Node APIs).

| Module      | Contents                                                                                                                                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `redaction` | `Redactor`: masks sensitive keys, registered secret values and token patterns (Anthropic/OpenAI/Google/GitHub/AWS keys, JWTs, bearer tokens, cookies, credential query params, private keys) in strings and deep objects     |
| `logger`    | `createLogger`: pino JSON logger whose every record passes through the redactor; correlation bindings (`runId`, `projectId`)                                                                                                 |
| `errors`    | `QevError` with a `kind`, and `toSafeError` for redacted, stack-free payloads that cross to the UI                                                                                                                           |
| `result`    | `Result<T, E>`, `ok`, `err`, `unwrap`                                                                                                                                                                                        |
| `ids`       | `newId()`: monotonic ULIDs                                                                                                                                                                                                   |
| `rpc`       | Typed request/response and events over any message endpoint (main ↔ core)                                                                                                                                                    |
| `process`   | `treeSpawnOptions`, `isProcessAlive`, `waitForExit`, `listDescendants`, `killProcessTree`: removes a whole process tree on Windows (`taskkill /T`, then `/F`) and POSIX (process groups), so cancelled runs leave no orphans |

Tests include planted-secret checks for the redactor and logger, and a real process-tree kill test
that runs on both Windows and Linux in CI.

Design references: [SECURITY_ARCHITECTURE §4.2](../../docs/SECURITY_ARCHITECTURE.md), ADR-012 in
[DECISIONS](../../docs/DECISIONS.md), [SYSTEM_ARCHITECTURE §2 and §7](../../docs/SYSTEM_ARCHITECTURE.md).
