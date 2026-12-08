# @qevritho/agent

The autonomous testing agent (AI_AGENT_ARCHITECTURE §3–§6, work package 13). It explores a site,
plans test scenarios, runs them step by step, repairs steps whose element moved, reproduces every
problem before reporting it, and writes the run summary.

The orchestrator is plain, deterministic code. The AI is asked at fixed points (describe a page,
write a plan, find a moved element, explain a failure), every answer is validated against a schema,
and anything unusable is replaced by a rule. Nothing the AI says changes what the safety rules allow.

The package only knows interfaces (ADR-006/007): `core-service` gives it a browser engine, an AI and
the run's storage. It never imports the engine, the database or a provider.

## Public interface

| Export                                                                          | What it does                                                                                                                                                                |
| ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AgentRun`                                                                      | One run: `run()` (never throws; returns the outcome), `pause()`, `resume()`, `stop()`. Takes a checkpoint to continue a run after the app restarted.                        |
| `AgentEngine`, `AgentLlm`, `RunStore`                                           | The ports `core-service` implements: fresh browser sessions, structured AI questions, and the run's storage (state, timeline, evidence, app map, plans, results, findings). |
| `planStep`, `resolveTemplates`, `describeStep`                                  | Scenario DSL → engine calls. `{{env.*}}` and `{{fake.*}}` are filled in; `{{secret:NAME}}` stays a reference that only the engine worker resolves.                          |
| `signalsFrom`                                                                   | Universal (level 1) oracles: console errors, uncaught script errors, server errors, broken pages and failed requests.                                                       |
| `scenariosFromPlanner`, `smokePlan`                                             | Validate the planner's scenarios (portable `{{env.baseUrl}}` addresses, known secrets only), or build the rule-based "page loads cleanly" plan.                             |
| `explorerQuestion`, `plannerQuestion`, `healerQuestion`, `investigatorQuestion` | The prompts and their JSON schemas. Site content always goes in as untrusted.                                                                                               |
| `routePattern`, `fingerprint`                                                   | `/products/42` → `/products/:id`; stable fingerprints so the same problem is one finding.                                                                                   |

## A run

| Phase       | Run state           | What happens                                                                                                                                                                                                                  |
| ----------- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Explore     | `exploring`         | Breadth-first from the base address, one example per route pattern, up to 12 pages (and the budget's page limit). Each page: model, screenshot, the AI's description, links in scope. Console and network problems are noted. |
| Plan        | `planning`          | The AI writes up to 8 scenarios of up to 20 steps; the rules build a smoke plan if it can't. The safety rules set each scenario's risk and leave out anything they would block.                                               |
| Approval    | `awaiting_approval` | In guided mode, or when a scenario needs approval on this environment, the plan waits for the user. Declined: no test runs and the run ends incomplete.                                                                       |
| Execute     | `running`           | Each scenario in a fresh browser session. Every step passes the safety gate. A step whose element is gone is healed (at most 3 per scenario) with an element that really is on the page.                                      |
| Investigate | `investigating`     | Each problem is tried twice more. Not seen again: not reported. Failed checks go to the AI investigator, which can say the test itself was wrong. Findings cite only evidence this run stored.                                |
| Report      | `reporting`         | A summary is stored as evidence; the outcome is `passed`, `issues_found`, `incomplete` (stopped, budget, plan declined) or `error`.                                                                                           |

Confidence follows the oracle: universal problems seen every time are `confirmed`; a scenario's own
check is at most `likely`; anything seen only sometimes is `suspected`.

Pause takes effect between actions in `exploring`, `running` and `investigating`, and stops the
wall-clock budget. Stop cancels the current action, expires pending approvals and closes every
browser session. Progress is checkpointed after each page, scenario and investigation.
