# QEVRITHO — Database Schema

Status: **Accepted (approved 2026-12-01)** · Engine: SQLite (WAL, foreign keys ON) via Drizzle ORM + better-sqlite3 (ADR-003)

Conventions:

- Primary keys are **ULID** text (`id`). Timestamps are **UTC epoch milliseconds** (`*_at` integer).
- JSON columns are text validated by Zod schemas in `packages/contracts`, versioned where they hold user-authored structures (e.g. scenario DSL).
- Soft-delete only where history matters (`archived_at`); otherwise `ON DELETE CASCADE` from the owning project.
- **No secret values are stored outside the `secrets` table**, and there only as OS-encrypted ciphertext.
- Large binaries (screenshots, video, traces) are **never** stored in SQLite; `evidence` rows point to files (ADR-004).

Tables marked **M1** are created in Phase 1. Others are designed now (so relationships are stable) and created by migrations in their phase.

## 1. Entity-relationship overview

```mermaid
erDiagram
  PROJECT ||--o{ ENVIRONMENT : has
  PROJECT ||--o{ TEST_SCENARIO : owns
  PROJECT ||--o{ FINDING : tracks
  PROJECT ||--o{ MEMORY_ENTRY : remembers
  PROJECT ||--o{ APP_PAGE : maps
  ENVIRONMENT ||--|| TARGET_SCOPE : "restricted by"
  ENVIRONMENT ||--o{ ENVIRONMENT_CREDENTIAL : uses
  ENVIRONMENT ||--o{ TEST_RUN : "runs against"
  TEST_RUN ||--o{ RUN_STATE_TRANSITION : logs
  TEST_RUN ||--o| AGENT_SESSION : "driven by"
  AGENT_SESSION ||--o{ AGENT_ACTION : performs
  AGENT_SESSION ||--o{ LLM_CALL : makes
  TEST_RUN ||--o{ APPROVAL : requests
  TEST_RUN ||--o| TEST_PLAN : produces
  TEST_PLAN ||--o{ TEST_SCENARIO : includes
  TEST_RUN ||--o{ TEST_RESULT : yields
  TEST_SCENARIO ||--o{ TEST_RESULT : "executed as"
  TEST_RESULT ||--o{ STEP_RESULT : contains
  TEST_RUN ||--o{ EVIDENCE : collects
  FINDING ||--o{ FINDING_OCCURRENCE : "seen in"
  FINDING_OCCURRENCE }o--|| TEST_RUN : in
  FINDING ||--o{ FINDING_EVIDENCE : "backed by"
  EVIDENCE ||--o{ FINDING_EVIDENCE : supports
  TEST_RUN ||--o{ REPORT : "summarized by"
  AI_PROVIDER ||--o{ AI_MODEL_ASSIGNMENT : configures
  APP_PAGE ||--o{ APP_EDGE : "links via"
```

## 2. Tables

### 2.1 Settings, secrets, providers

**`app_settings`** M1: `key` PK · `value_json` · `updated_at`

**`secrets`** M1: `id` · `name` (unique per scope) · `scope` (`global`|`project`|`environment`) · `project_id?` · `environment_id?` · `kind` (`ai_api_key`|`target_password`|`target_username`|`token`|`other`) · `ciphertext` (blob, safeStorage) · `fingerprint` (last 4 chars hint, e.g. `…a9F2`) · `created_at` · `rotated_at?` · `last_used_at?` · `revoked_at?`

**`ai_providers`** M1: `id` · `kind` (`anthropic`|`openai`|`gemini`|`local`) · `display_name` · `base_url?` · `secret_id?` → secrets · `enabled` · `data_policy_json` (allow screenshots? allow page text? allow source code?) · `created_at` · `updated_at`

**`ai_model_assignments`** M1: `id` · `role` (`default`|`explorer`|`planner`|`executor_healer`|`investigator`|`reporter`|`code`) · `provider_id` → ai_providers · `model_id` · `params_json` (effort, max output) · unique(`role`)

**`llm_calls`** M1: `id` · `agent_session_id?` · `provider_id` · `model_id` · `role` · `purpose` · `input_tokens` · `output_tokens` · `cache_read_tokens` · `cost_estimate_usd` · `latency_ms` · `status` (`ok`|`error`|`refused`|`cancelled`) · `error_kind?` · `created_at`. Index: (`agent_session_id`), (`created_at`).

### 2.2 Projects and environments

**`projects`** M1: `id` · `name` · `description?` · `project_type` (`website`|`web_app`|`ecommerce`|`api`|`mobile`|`repository`…) · `platform_profile?` (`shopify`|`wordpress`|`wix`|`nextjs`|…) · `framework?` · `source_dir?` · `data_dir` · `retention_json` · `created_at` · `updated_at` · `archived_at?`

**`environments`** M1: `id` · `project_id` → projects (cascade) · `name` · `kind` (`development`|`staging`|`production`|`custom`) · `base_url` · `is_production` (bool, drives safety defaults) · `safety_policy_json` · `created_at` · `updated_at`. Unique(`project_id`, `name`).

**`target_scopes`** M1: `id` · `environment_id` → environments (unique) · `allowed_origins_json` · `excluded_paths_json` · `authorization_attested` (bool) · `attested_at` · `attestation_text` · `allow_state_changing` · `allow_sensitive` · `allow_destructive` · `allow_intrusive_security` · `allow_load_testing` · `updated_at`

**`environment_credentials`** M1: `id` · `environment_id` · `label` (e.g. "Test customer") · `username_secret_id` · `password_secret_id` · `login_flow_json?` (recorded DSL steps using secret refs) · `storage_state_secret_id?` (encrypted Playwright session state) · `created_at`

### 2.3 Runs and agent activity

**`test_runs`** M1: `id` · `project_id` · `environment_id` · `mode` (`autonomous`|`guided`|`manual`|`replay`|`scheduled`) · `state` (`queued`|`initializing`|`exploring`|`planning`|`awaiting_approval`|`running`|`investigating`|`reporting`|`paused`|`completed`|`failed`|`cancelled`) · `outcome?` (`passed`|`issues_found`|`incomplete`|`error`) · `objective?` · `config_json` (browsers, viewports, scope snapshot) · `budget_json` · `usage_json` (counters vs budget) · `trigger` (`user`|`schedule`|`api`) · `parent_run_id?` (retest/regression) · `error_json?` · `created_at` · `started_at?` · `ended_at?`. Index: (`project_id`, `created_at` desc), (`state`).

**`run_state_transitions`** M1: `id` · `run_id` · `from_state` · `to_state` · `reason?` · `at`

**`agent_sessions`** M1: `id` · `run_id` (unique) · `status` · `checkpoint_json` (resumable state: frontier, current scenario index) · `started_at` · `ended_at?`

**`agent_actions`** M1: `id` · `agent_session_id` · `seq` · `phase` (`understand`|`explore`|`plan`|`execute`|`heal`|`investigate`|`report`) · `kind` (`llm_call`|`engine_action`|`policy_decision`|`approval_request`|`note`) · `capability?` · `input_redacted_json` · `output_summary` · `status` · `risk?` · `llm_call_id?` · `evidence_ids_json` · `started_at` · `duration_ms`. Index: (`agent_session_id`, `seq`).

**`approvals`** M1: `id` · `run_id` · `agent_action_id?` · `kind` (`plan`|`action`|`scan`|`fix`) · `risk` · `summary` · `details_json` · `status` (`pending`|`approved`|`rejected`|`expired`) · `decided_at?` · `created_at`

### 2.4 Application map (memory foundation)

**`app_pages`** M1: `id` · `project_id` · `environment_id` · `route_pattern` (e.g. `/products/:slug`) · `example_url` · `page_kind` · `title?` · `features_json` · `forms_json` · `first_seen_run_id` · `last_verified_run_id` · `last_verified_at` · `status` (`active`|`stale`|`removed`). Unique(`environment_id`, `route_pattern`).

**`app_edges`** M1: `id` · `from_page_id` · `to_page_id` · `via_json` (action that navigates) · `last_seen_run_id`

### 2.5 Plans, scenarios, results

**`test_plans`** M1: `id` · `run_id` · `project_id` · `status` (`draft`|`approved`|`rejected`|`superseded`) · `summary` · `created_by` (`agent`|`user`) · `approved_at?` · `created_at`

**`test_scenarios`** M1: `id` · `project_id` · `plan_id?` · `title` · `category` · `priority` (`critical`|`high`|`medium`|`low`) · `risk` (`safe`|`state_changing`|`sensitive`|`destructive`) · `source` (`agent`|`user`|`imported`) · `dsl_version` · `steps_json` · `tags_json` · `status` (`active`|`archived`) · `created_at` · `updated_at`

**`test_results`** M1: `id` · `run_id` · `scenario_id` · `attempt` · `status` (`passed`|`failed`|`blocked`|`skipped`|`error`|`unsupported`|`cancelled`) · `error_kind?` · `browser` · `viewport` · `healed_steps` · `started_at` · `duration_ms` · `summary?`. Index: (`run_id`), (`scenario_id`, `started_at`).

**`step_results`** M1: `id` · `test_result_id` · `step_index` · `op` · `target_desc?` · `resolved_locator?` · `status` (`passed`|`failed`|`healed`|`skipped`|`error`) · `expected?` · `actual?` · `error_json?` · `duration_ms`

### 2.6 Findings and evidence

**`findings`** M1: `id` · `project_id` · `display_key` (`QEV-0042`, sequential per project) · `fingerprint` (dedupe key) · `title` · `category` (`functional`|`ui`|`console`|`network`|`accessibility`|`performance`|`security`|…) · `severity` (`critical`|`high`|`medium`|`low`|`info`) · `confidence` (`confirmed`|`likely`|`suspected`) · `oracle_level` (1–4) · `status` (`open`|`triaged`|`fixed`|`verified`|`wont_fix`|`false_positive`) · `description` · `affected_component?` · `url?` · `browser?` · `viewport?` · `repro_steps_json` · `expected?` · `actual?` · `root_cause?` · `suggested_fix?` · `first_seen_run_id` · `last_seen_run_id` · `created_at` · `updated_at`. Unique(`project_id`, `fingerprint`). Index: (`project_id`, `severity`, `status`).

**`finding_occurrences`** M1: `id` · `finding_id` · `run_id` · `test_result_id?` · `seen_at`. Powers "new / still present / resolved" regression views.

**`evidence`** M1: `id` · `project_id` · `run_id` · `test_result_id?` · `step_result_id?` · `kind` (`screenshot`|`video`|`trace`|`console_log`|`network_log`|`har`|`dom_snapshot`|`aria_snapshot`|`engine_log`|`scanner_output`|`metric`) · `storage_path` (relative to project data dir) · `sha256` · `size_bytes` · `mime` · `redaction_state` (`raw_never_exported`|`redacted`|`not_needed`) · `retention_class` · `created_at`. Index: (`run_id`), (`sha256`).

**`finding_evidence`** M1: `finding_id` · `evidence_id` · PK(both)

### 2.7 Reports, memory, jobs, audit

**`reports`** M1: `id` · `project_id` · `run_id?` · `kind` (`run`|`executive`|`technical`|`security`|`performance`) · `format` (`html`|`pdf`|`json`|`csv`) · `path` · `created_at`

**`memory_entries`** M1 (basic): `id` · `project_id` · `environment_id?` · `category` (project · structure · routes · auth · business_rules · journeys · scenarios · results · defects · fixes · environment · preferences) · `key` · `content` · `source_run_id?` · `confidence` · `verified_at?` · `status` (`active`|`stale`|`deleted`) · `created_at` · `updated_at`

**`memory_history`** (memory phase): `id` · `memory_entry_id` · `change` · `before_json` · `after_json` · `actor` · `at`

**`jobs`** M1: `id` · `kind` · `payload_json` · `state` (`queued`|`running`|`done`|`failed`|`cancelled`) · `attempts` · `run_after` · `locked_at?` · `result_json?` · `created_at`. Gives crash-safe queueing; scheduling reuses it later.

**`engine_installations`** M1: `engine_id` · `host` · `version?` · `path?` · `status` (`ok`|`missing`|`outdated`|`error`) · `details_json` · `detected_at`

**`audit_log`** M1: `id` · `at` · `actor` (`user`|`agent`|`system`) · `action` (e.g. `secret.created`, `scope.attested`, `approval.granted`, `run.started`) · `target_type` · `target_id` · `details_json` (never secret values)

### 2.8 Designed for later phases (not created in M1)

| Table | Phase | Purpose |
|---|---|---|
| `visual_baselines`, `visual_diffs` | Visual | Baseline images per scenario/step/browser/viewport, approval status, diff regions |
| `api_collections`, `api_requests` | API | Saved requests, assertions, history |
| `a11y_results` | Accessibility | axe rule results mapped to WCAG criteria (or generic evidence + findings) |
| `performance_results` | Performance | Lighthouse metrics, k6 summaries, thresholds |
| `security_scans`, `security_alerts` | Security | Scan profile (passive/active), tool, raw alerts mapped to findings |
| `code_analysis_results` | Code | Repo snapshot hash, tool, file/line references |
| `fix_proposals`, `applied_changes` | Fixes | Patch, affected files, worktree/branch, approval, rollback ref, verification run |
| `devices` | Mobile | Emulators/physical devices, OS, capabilities |
| `integrations` | Integrations | GitHub/Shopify/WordPress/Wix connections (secrets referenced) |
| `scheduled_jobs` | Scheduling | Cron, target, last/next run (backed by `jobs`) |
| `execution_hosts` | Remote | Remote macOS/CI hosts and their trust settings |

## 3. Shared data contracts (spec §25)

Each spec contract maps to a Zod schema in `packages/contracts` and to a table:

| Contract | Table(s) |
|---|---|
| Project, Environment | `projects`, `environments`, `target_scopes`, `environment_credentials` |
| Integration | `integrations` (later) |
| AIProvider | `ai_providers`, `ai_model_assignments`, `llm_calls` |
| TestRun | `test_runs`, `run_state_transitions` |
| TestPlan, TestScenario, TestStep | `test_plans`, `test_scenarios` (steps in DSL JSON) |
| TestResult | `test_results`, `step_results` |
| Finding, Evidence | `findings`, `finding_occurrences`, `evidence`, `finding_evidence` |
| AgentSession, AgentAction | `agent_sessions`, `agent_actions`, `approvals` |
| ProjectMemory | `memory_entries`, `app_pages`, `app_edges` (+ `memory_history`) |
| CodeAnalysisResult, SecurityScan, PerformanceResult, Device, ScheduledJob, FixProposal, AppliedChange | later-phase tables above |
| Report | `reports` |

## 4. Migrations and backups

- Drizzle-kit generated SQL migrations, committed, applied in a transaction at core start-up. A failed migration leaves the DB untouched and shows a recovery screen.
- Before each migration, the core takes an online backup (`VACUUM INTO`) to `backups/qevritho-<version>-<timestamp>.db` (last 5 kept).
- Project export = DB rows for the project (JSON) + its data directory, zipped. Import validates schema versions.
