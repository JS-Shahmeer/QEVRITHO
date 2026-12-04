# @qevritho/safety

The safety rules every proposed action passes before an engine runs it (AI_AGENT_ARCHITECTURE §7,
SECURITY_ARCHITECTURE §4.3, work package 12). Everything here is plain code: the AI proposes
actions, but what it says about them never changes a decision ("no authority from content").

## Public interface

| Export                                                 | What it does                                                                                                                                                                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `classifyAction(action)`                               | Risk of one action (`safe`, `state_changing`, `sensitive`, `destructive`), whether it pays or orders, and the plain-language reasons. The highest signal wins.                                                           |
| `policyFor(isProduction, permissions)`, `decide(c, p)` | The environment policy (shared with the UI through `@qevritho/contracts`) and the verdict for a classification: `allow`, `needs_approval` or `block`, with the reason.                                                   |
| `SafetyGate`                                           | One `check(action)` for the orchestrator: budget first, then scope (the page, link, form or request address), then risk against the environment's policy.                                                                |
| `BudgetMeter`                                          | Usage against a run budget (AI calls, tokens, cost, pages, actions, wall-clock). `exhausted()` names the first limit reached, in words for the report.                                                                   |
| `elementsFromSnapshot(snapshot)`, `describeAction()`   | Read roles, names, link targets and dialog names from the browser page model, and turn an engine call into what the classifier needs. Typed values are never copied; only whether a value is a `{{secret:…}}` reference. |
| `normalizeText`, `findKeyword`, `KEYWORDS`             | The multilingual word lists and their matching.                                                                                                                                                                          |

## How an action is classified

| Signal                    | Examples                                                                                                                                                                                                         |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What the engine call does | Page model, screenshot, hover, checks: always safe. Typing a saved login or into a password field: sensitive. Enter in a form field: may submit, so state-changing. Unknown capabilities use the engine's class. |
| Words on the element      | Payment ("Place order", "Zahlungspflichtig bestellen", "提交订单"), destructive ("Delete", "Supprimer", "حذف", "削除"), sensitive ("Send", "Publier"), state-changing ("Add to cart", "Speichern").              |
| The dialog it is in       | "OK" inside "Delete this item?" is destructive.                                                                                                                                                                  |
| Where it goes             | Paths like `/checkout`, `/payment` (paying when sent, opening a checkout page otherwise), `/delete`, `/cancel`; `?action=delete`.                                                                                |
| HTTP method               | `POST`, `PUT`, `PATCH`: state-changing. `DELETE`: destructive.                                                                                                                                                   |
| Platform rules            | Shopify `/cart/add` and `/checkouts/…`; WooCommerce `?add-to-cart=` and `wc-ajax=checkout`.                                                                                                                      |

Words are matched after folding case and accents, as whole words, in English, Spanish, French,
German, Italian, Portuguese, Dutch, Turkish, Polish, Russian, Arabic, Urdu, Hindi, Chinese, Japanese
and Korean. Chinese, Japanese and Korean words match anywhere, since those scripts have no spaces.
Links only count their delete words: a link just opens a page, whose own buttons are checked in turn.
The lists err on the side of caution; a false alarm only means the agent asks first.

## Environment policy

|                                | Production                                        | Other environments           |
| ------------------------------ | ------------------------------------------------- | ---------------------------- |
| Safe                           | runs                                              | runs                         |
| Changing data                  | asks first (runs if "allow state-changing" is on) | runs                         |
| Logging in, sending, uploading | blocked (asks first if "allow sensitive" is on)   | asks first (runs if allowed) |
| Deleting, cancelling           | blocked (asks first if "allow destructive" is on) | asks first                   |
| Paying, ordering, checking out | always blocked (sandbox mode is not built yet)    | asks first                   |

The switches live on the environment's scope (`scope.setPermissions`), are off by default and are
audited when changed. Approval requests are stored by `ApprovalsRepository` in `@qevritho/database`
and raised through the core's safety service, which sends `approval.requested` to the app.

## Not done here yet

Form targets and input types reach the classifier only when the engine reports them; the page model
gives roles, names and link targets today. The run orchestrator (work package 13) is what calls the
gate before each action and waits on approvals.
