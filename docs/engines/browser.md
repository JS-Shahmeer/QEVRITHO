# Browser engine

Status: Milestone 1 (work packages 10, 12, 13 and 17) · Package: `packages/engine-browser` · Licence: Playwright, Apache-2.0 (redistributable)

## Requirements

- **Browser:** Microsoft Edge (preferred, already on Windows), else Google Chrome, else a Playwright Chromium previously downloaded to `<tools>/ms-playwright`. `QEV_BROWSER_EXECUTABLE` overrides the choice in development and tests. Diagnostics (and the Dashboard's first-run list) start the browser once to prove it works and say what to install if none does.
- **Network:** the target site only.
- **Host:** `local` (this computer).

## Capabilities

| Capability | Safety | What it does |
|---|---|---|
| `browser.navigate` | interactive | Opens a URL in scope; returns the final URL, status, title, and whether it redirected |
| `browser.pageModel` | passive | URL, title, status, load time, headings, landmarks, an accessibility snapshot with element refs (`e12`), and issues since the last model |
| `browser.screenshot` | passive | Viewport or full page, saved as evidence |
| `browser.click`, `hover`, `press` | interactive | By element ref, role and name, label, or visible text |
| `browser.fill` | interactive | Types a value; `{{secret:NAME}}` is resolved inside the worker and never returned |
| `browser.select`, `browser.check` | interactive | Select boxes, checkboxes and radio buttons |
| `browser.expect` | passive | URL, title, text or element checks. A failed check is `assertion_failed` (the site), not an engine error |
| `browser.screencast` | passive | Streams low-rate JPEG frames as events (1 to 10 per second) |
| `browser.trace` | passive | Records a Playwright trace; stopping saves it as evidence |

## Safety and scope

- **Isolation:** each session gets its own browser and context, with no profile and no saved cookies. Permission prompts are denied, downloads are refused, service workers are blocked, and HTTPS errors are not ignored.
- **Scope:** every top-level navigation is checked against the environment's allowed origins and never-visit paths, including:
  - typed URLs, link clicks, form posts and popups;
  - **every hop of a redirect chain**, checked before the browser follows it.

  A blocked navigation is recorded as a `blocked` issue, and the page returns to the last in-scope page.
- **Backstop:** a main-frame navigation that still lands outside the scope leaves at once.
- **Sub-resources** (scripts, images, fonts, iframes) from other origins load normally, because sites need their CDNs. The scope limits where the agent goes, not what a page loads.
- **Secrets:** values resolved for `{{secret:*}}` are masked as `[secret]` in page models, titles and issues, so the AI model never sees them.
- **Dialogs** (`alert`, `confirm`) are dismissed and recorded. **New windows** are closed and recorded; Milestone 1 keeps to one tab.
- **Sandbox:** the browser's OS sandbox is on for Windows and macOS. On Linux it is off, because CI containers and root sessions can't provide it.

## Failure kinds

| Kind | When |
|---|---|
| `out_of_scope` | URL outside the scope, never-visit path, or a redirect out of scope |
| `network_failure` | DNS, refused connection, TLS errors |
| `target_not_found` | Element ref not on the page, or the element couldn't be found or used in time |
| `timeout` | A navigation or action took too long |
| `cancelled` | The run was stopped |
| `configuration_error` | Invalid action input, or no browser installed |
| `engine_failure` | Anything else from Playwright |

## Collectors

The following are streamed as events and listed in the next page model:
- console errors and warnings;
- uncaught page errors;
- failed requests;
- HTTP responses with status 400 or above;
- blocked navigations, dialogs and popups.

At most 200 are kept between page models.

## Process lifecycle

The engine runs in its own worker process (`WorkerHost`), one per run, plus a short-lived one for each Diagnostics check. In the desktop app the worker is an Electron utility process that main starts for the core from this package's worker entry only; in tests and `pnpm eval` it is a Node child process. Cancelling a run kills the worker and every browser process under it, and a worker whose core goes away closes its browsers and exits. Tests on Windows and Linux count the processes afterwards and expect none.

## Limitations (Milestone 1)

- Chromium-based browsers only. Firefox and WebKit come with the cross-browser phase.
- `browser.login` (recorded login flows with saved sessions) is not built. Forms are filled with `fill` (test logins through `{{secret:login.*}}`) and submitted with `click`; the safety gate classifies every click and submit before it runs.
- Downloading Chromium is implemented and its install command is unit-tested, but the app doesn't offer it: the downloader runs the app's executable as Node, which the installed app forbids. Diagnostics asks for Edge or Chrome instead.
