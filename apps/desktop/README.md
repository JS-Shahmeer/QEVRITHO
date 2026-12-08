# @qevritho/desktop

The QEVRITHO Windows desktop app: a hardened Electron shell (work package 3).

## Layout

| Path           | Process  | Purpose                                                                                      |
| -------------- | -------- | -------------------------------------------------------------------------------------------- |
| `src/main`     | main     | Window, `app://` protocol, CSP, navigation/permission guards, IPC gateway                    |
| `src/core`     | core     | Entry of the core service utility process, and its engine worker launcher                    |
| `src/preload`  | preload  | Sandboxed bridge exposing exactly `window.qevritho.invoke` and `.subscribe`                  |
| `src/renderer` | renderer | React UI (dark theme). No Node access; talks to main only through the bridge                 |
| `e2e`          | test     | Playwright tests that launch the built app and probe the security boundary from the renderer |

## Security model (see `docs/SECURITY_ARCHITECTURE.md` §4)

- UI is served from `app://qevritho/` (never `file://`), with a strict Content-Security-Policy.
- `contextIsolation`, `sandbox`, no `nodeIntegration`, no `<webview>`, all permission requests denied.
- Navigation and new windows are blocked; safe `http(s)` links open in the system browser.
- One IPC channel (`qev:invoke`). Every request is checked in order: trusted sender frame, allowlisted
  channel, Zod payload schema, handler exists, Zod response schema. Errors reaching the UI are redacted.
- The `app://` handler rejects path traversal (literal or percent-encoded), backslashes, NUL bytes and
  foreign hosts.
- Packaged builds flip Electron fuses: no `ELECTRON_RUN_AS_NODE`, no `NODE_OPTIONS`, no inspector,
  ASAR integrity on, app loaded only from ASAR.
- Engine workers are utility processes main starts for the core, only from the browser engine's own
  worker entry (`src/main/worker-protocol.ts`), since the app can't run itself as Node.

## Scripts

```sh
pnpm --filter @qevritho/desktop dev        # electron-vite dev server with HMR
pnpm --filter @qevritho/desktop build      # build main, preload and renderer into out/
pnpm --filter @qevritho/desktop test       # unit tests (Vitest)
pnpm test:e2e                              # from the repo root, after a build
pnpm --filter @qevritho/desktop package    # Windows NSIS installer into release/ (after a build)
pnpm --filter @qevritho/desktop package:dir   # unpacked app for this OS
pnpm --filter @qevritho/desktop smoke:packaged <executable>   # launch it and check core + browser
```

On Linux, run the e2e tests under `xvfb-run -a` when there is no display.

## Status

Every Milestone 1 screen is implemented; see `docs/PROJECT_STATUS.md`. A channel that isn't built
answers `unavailable` with the work package that will implement it, so the UI never shows a fake
feature.
