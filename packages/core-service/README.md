# @qevritho/core-service

The core service runs in its own Electron `utilityProcess`, separate from the UI and the main process
([SYSTEM_ARCHITECTURE §2](../../docs/SYSTEM_ARCHITECTURE.md), ADR-002). It is the composition root:
later work packages plug the database, AI provider, engines and the agent in here.

This package has no Electron dependency. The desktop app's tiny process entry
(`apps/desktop/src/core/index.ts`) adapts Electron's `MessagePortMain` to the `MessageEndpoint`
interface from `@qevritho/shared` and calls `startCore`. Tests use Node's `worker_threads` ports.

| Module        | Contents                                                                                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`        | `startCore`: serves RPC, re-validates every request and response against `IPC_CHANNELS`, answers `core.health`, shuts down cleanly on the supervisor's request                                                 |
| `job-queue`   | `JobQueue`: FIFO queue with a concurrency limit, cooperative cancellation through `AbortSignal`, bounded history and a graceful shutdown with a deadline                                                       |
| `run-manager` | `RunManager`: starts, pauses, resumes and stops agent runs (one browser engine worker per run), holds a run's decrypted secrets only while it runs, and on start-up pauses runs the app was closed during      |
| `run-store`   | `DbRunStore`: the agent's storage for one run on the database and evidence store, sending `run.state`, `run.action` and `run.finding` events                                                                   |
| `*-handlers`  | Channel handlers by area: projects and scope, AI providers, vault records, evidence, safety and approvals, runs, reports, and diagnostics (first-run checks: browser start, data folder, disk space, database) |

Channels without a handler answer `unavailable`, so the UI never shows a fake feature. Runs and their
results are stored in the database; the job queue itself is in memory, and runs interrupted by closing
the app are paused at start-up so they can be resumed.

Engine workers are child processes by default. The desktop app passes `launchWorker` to `startCore`
so they are started by main as utility processes instead (see `packages/engine-sdk`).
