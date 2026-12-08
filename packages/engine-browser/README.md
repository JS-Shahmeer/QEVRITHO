# @qevritho/engine-browser

The Milestone 1 browser engine: Playwright (Apache-2.0) driving Microsoft Edge, Google Chrome or a
Chromium that QEVRITHO downloads on demand. Capabilities, safety classes, requirements and limitations
are documented in [docs/engines/browser.md](../../docs/engines/browser.md).

| Module         | Contents                                                                                                                                            |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `capabilities` | The 12 capabilities with their input schemas and element targets (`{ ref: 'e12' }`, role and name, label, or text)                                  |
| `detect`       | Finds Edge, Chrome or a downloaded Chromium, proves it starts, and downloads Chromium into the tools folder when asked (not offered in the app yet) |
| `session`      | `BrowserSession`: isolated context, scope enforcement, page model, actions, screenshots, traces, screencast, secret-ref filling                     |
| `collectors`   | Console errors and warnings, page errors, failed requests, HTTP errors, plus blocked navigations, dialogs and popups                                |
| `engine`       | `browserEngine` (`TestEngine`) and its manifest                                                                                                     |
| `worker`       | The worker process entry (`@qevritho/engine-browser/worker`)                                                                                        |

Tests run a real browser against a local fixture site (`src/test-support/fixture-site.ts`). Set
`QEV_BROWSER_EXECUTABLE` to use a specific browser binary in development.
