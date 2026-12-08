# @qevritho/reporting

Run reports (work package 15). A report is built only from what the database and the evidence store
hold for one finished run; nothing is asked of the AI and nothing is fetched.

## Flow

1. The core (`reports.create`) gathers the run, its environment and scope, the App Map pages, the
   plan and results, the findings seen in the run, the evidence records and the timeline.
2. `buildRunReport()` turns that into a `RunReport` (schema in `@qevritho/contracts`): summary,
   scope, coverage (pages, scenarios with steps, including not-run, blocked, skipped and unsupported
   ones), findings, evidence inventory, actions the safety rules stopped, and limitations.
3. `redactReport()` masks token patterns and the secrets main passes for this one call (the
   environment's test password and the AI key). `assertNoSecrets()` then fails closed if any of them
   is still in the output.
4. `reportJson()` writes the model as JSON; `renderRunReportHtml()` writes one self-contained page:
   inline styles, screenshots that back a finding embedded as data URLs, every value escaped, and a
   CSP that allows no scripts and no network (`REPORT_CSP`). It opens offline.
5. For PDF, main prints that HTML file in a hidden window that runs no JavaScript and refuses every
   request other than the file itself, then hands the PDF to the core (`reports.savePdf`).

Files go to `<project folder>/reports/<runId>/<reportId>.<html|pdf|json>` and are recorded in the
`reports` table.

## Public interface

| Export                     | What it does                                                        |
| -------------------------- | ------------------------------------------------------------------- |
| `buildRunReport(source)`   | Pure: stored data in, `RunReport` out                               |
| `redactReport(report, s)`  | Masks secrets and token patterns, re-validates the model            |
| `assertNoSecrets(text, s)` | Throws if a known secret is still in the output                     |
| `renderRunReportHtml(r,i)` | Self-contained HTML page; `i` maps evidence ids to embedded images  |
| `reportJson(report)`       | The JSON export                                                     |
| `imagesToEmbed(report)`    | Screenshots that back a finding, at most `MAX_EMBEDDED_IMAGES` (24) |

## Not yet

Executive, technical, security and performance report kinds, CSV export and report styling options
are later work. Browser traces and raw network data are listed but never exported.
