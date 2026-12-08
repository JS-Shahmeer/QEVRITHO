# @qevritho/engine-sdk

The contract every testing engine implements, and the machinery that runs engines in their own
worker processes ([TESTING_ENGINE_ARCHITECTURE](../../docs/TESTING_ENGINE_ARCHITECTURE.md),
ADR-006).

| Module           | Contents                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `contract`       | `TestEngine`, `EngineSession`, `EngineContext`, `CapabilityDef` (with a Zod input schema), `ExecutionHost`, `ScopePolicy`, `capabilityManifest`                 |
| `scope`          | `checkScope`: http(s) only, allowed origins, never-visit paths matched segment by segment (case and percent-encoding can't sneak past), no embedded credentials |
| `results`        | `ResultBuilder` for the three result shapes (`ok`, `assertion_failed`, `error`) with timings                                                                    |
| `errors`         | `EngineError` and which error kinds are worth a retry                                                                                                           |
| `channel`        | Line-delimited JSON-RPC (over stdio or a message port), requests both ways plus events, malformed lines ignored, size-capped                                    |
| `protocol`       | Method and payload schemas: `detect`, `install`, `openSession`, `act`, `cancel`, `closeSession`, `shutdown`; worker → core `resolveSecret`; `session.event`     |
| `worker-runtime` | `runEngineWorker(engine)`: serves an engine inside a worker; validates action input; closes every session when the core asks or goes away                       |
| `worker-host`    | `WorkerHost`: the core's side. Starts the worker, runs actions with cancellation, and `kill()` removes the worker with every process under it                   |
| `worker-process` | `WorkerProcess` and `WorkerLauncher` (how a worker was started), `portStreams` (protocol text over an Electron-style message port)                              |

## No orphan processes (spec Rule 6)

Cancelling an action first asks the worker to stop it. If the worker hasn't answered within the grace
period (5 s by default), `WorkerHost` kills it. Killing snapshots the worker's descendants first, kills
the tree (`taskkill /T` on Windows, the process group on POSIX), then sweeps any descendant that escaped
its group, such as a browser Playwright started in its own group. Tests check this with a fake engine
here and with a real browser in `engine-browser`, on Windows and Linux CI.

## Two ways to start a worker

- **Plain Node** (tests, `pnpm eval`): `WorkerHost.start` spawns a child process and speaks over
  stdio. Stdout carries only protocol lines; engines log to stderr.
- **The desktop app**: the packaged app's `RunAsNode` fuse is off, so its executable can't run as
  Node. `WorkerHost.launch` with a `launcher` asks main, which starts the worker as an Electron utility
  process and hands both sides a message port. In the worker, `runEngineWorker` notices
  `process.parentPort` and speaks over that port instead of stdio.

Both use the same protocol, cancellation and kill logic; no separate Node.js install is needed.
