CREATE TABLE `agent_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_session_id` text NOT NULL,
	`seq` integer NOT NULL,
	`phase` text NOT NULL,
	`kind` text NOT NULL,
	`capability` text,
	`input_redacted_json` text DEFAULT '{}' NOT NULL,
	`output_summary` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`risk` text,
	`llm_call_id` text,
	`evidence_ids_json` text DEFAULT '[]' NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`agent_session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`llm_call_id`) REFERENCES `llm_calls`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_actions_session_seq_uq` ON `agent_actions` (`agent_session_id`,`seq`);--> statement-breakpoint
CREATE TABLE `agent_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`status` text NOT NULL,
	`checkpoint_json` text DEFAULT '{}' NOT NULL,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_sessions_run_id_unique` ON `agent_sessions` (`run_id`);--> statement-breakpoint
CREATE TABLE `ai_model_assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`role` text NOT NULL,
	`provider_id` text NOT NULL,
	`model_id` text NOT NULL,
	`params_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`provider_id`) REFERENCES `ai_providers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_model_assignments_role_unique` ON `ai_model_assignments` (`role`);--> statement-breakpoint
CREATE TABLE `ai_providers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`display_name` text NOT NULL,
	`base_url` text,
	`secret_id` text,
	`enabled` integer DEFAULT false NOT NULL,
	`data_policy_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`secret_id`) REFERENCES `secrets`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `app_edges` (
	`id` text PRIMARY KEY NOT NULL,
	`from_page_id` text NOT NULL,
	`to_page_id` text NOT NULL,
	`via_json` text DEFAULT '{}' NOT NULL,
	`last_seen_run_id` text,
	FOREIGN KEY (`from_page_id`) REFERENCES `app_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_page_id`) REFERENCES `app_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`last_seen_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `app_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`environment_id` text NOT NULL,
	`route_pattern` text NOT NULL,
	`example_url` text NOT NULL,
	`page_kind` text NOT NULL,
	`title` text,
	`features_json` text DEFAULT '[]' NOT NULL,
	`forms_json` text DEFAULT '[]' NOT NULL,
	`first_seen_run_id` text,
	`last_verified_run_id` text,
	`last_verified_at` integer,
	`status` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_verified_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `app_pages_env_route_uq` ON `app_pages` (`environment_id`,`route_pattern`);--> statement-breakpoint
CREATE TABLE `app_settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `approvals` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`agent_action_id` text,
	`kind` text NOT NULL,
	`risk` text NOT NULL,
	`summary` text NOT NULL,
	`details_json` text DEFAULT '{}' NOT NULL,
	`status` text NOT NULL,
	`decided_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_action_id`) REFERENCES `agent_actions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `approvals_run_status_idx` ON `approvals` (`run_id`,`status`);--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`at` integer NOT NULL,
	`actor` text NOT NULL,
	`action` text NOT NULL,
	`target_type` text,
	`target_id` text,
	`details_json` text DEFAULT '{}' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_at_idx` ON `audit_log` (`at`);--> statement-breakpoint
CREATE TABLE `engine_installations` (
	`engine_id` text NOT NULL,
	`host` text NOT NULL,
	`version` text,
	`path` text,
	`status` text NOT NULL,
	`details_json` text DEFAULT '{}' NOT NULL,
	`detected_at` integer NOT NULL,
	PRIMARY KEY(`engine_id`, `host`)
);
--> statement-breakpoint
CREATE TABLE `environment_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`environment_id` text NOT NULL,
	`label` text NOT NULL,
	`username_secret_id` text,
	`password_secret_id` text,
	`login_flow_json` text,
	`storage_state_secret_id` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`username_secret_id`) REFERENCES `secrets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`password_secret_id`) REFERENCES `secrets`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`storage_state_secret_id`) REFERENCES `secrets`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `environments` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`base_url` text NOT NULL,
	`is_production` integer DEFAULT false NOT NULL,
	`safety_policy_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `environments_project_name_uq` ON `environments` (`project_id`,`name`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text NOT NULL,
	`test_result_id` text,
	`step_result_id` text,
	`kind` text NOT NULL,
	`storage_path` text NOT NULL,
	`sha256` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`mime` text NOT NULL,
	`redaction_state` text NOT NULL,
	`retention_class` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`test_result_id`) REFERENCES `test_results`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`step_result_id`) REFERENCES `step_results`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `evidence_run_idx` ON `evidence` (`run_id`);--> statement-breakpoint
CREATE INDEX `evidence_sha256_idx` ON `evidence` (`sha256`);--> statement-breakpoint
CREATE TABLE `finding_evidence` (
	`finding_id` text NOT NULL,
	`evidence_id` text NOT NULL,
	PRIMARY KEY(`finding_id`, `evidence_id`),
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`evidence_id`) REFERENCES `evidence`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `finding_occurrences` (
	`id` text PRIMARY KEY NOT NULL,
	`finding_id` text NOT NULL,
	`run_id` text NOT NULL,
	`test_result_id` text,
	`seen_at` integer NOT NULL,
	FOREIGN KEY (`finding_id`) REFERENCES `findings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`test_result_id`) REFERENCES `test_results`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `finding_occurrences_finding_idx` ON `finding_occurrences` (`finding_id`);--> statement-breakpoint
CREATE INDEX `finding_occurrences_run_idx` ON `finding_occurrences` (`run_id`);--> statement-breakpoint
CREATE TABLE `findings` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`display_key` text NOT NULL,
	`fingerprint` text NOT NULL,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`severity` text NOT NULL,
	`confidence` text NOT NULL,
	`oracle_level` integer NOT NULL,
	`status` text NOT NULL,
	`description` text NOT NULL,
	`affected_component` text,
	`url` text,
	`browser` text,
	`viewport` text,
	`repro_steps_json` text DEFAULT '[]' NOT NULL,
	`expected` text,
	`actual` text,
	`root_cause` text,
	`suggested_fix` text,
	`first_seen_run_id` text,
	`last_seen_run_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`first_seen_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`last_seen_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `findings_project_fingerprint_uq` ON `findings` (`project_id`,`fingerprint`);--> statement-breakpoint
CREATE UNIQUE INDEX `findings_project_display_key_uq` ON `findings` (`project_id`,`display_key`);--> statement-breakpoint
CREATE INDEX `findings_project_severity_status_idx` ON `findings` (`project_id`,`severity`,`status`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`state` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`run_after` integer NOT NULL,
	`locked_at` integer,
	`result_json` text,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jobs_state_run_after_idx` ON `jobs` (`state`,`run_after`);--> statement-breakpoint
CREATE TABLE `llm_calls` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_session_id` text,
	`provider_id` text NOT NULL,
	`model_id` text NOT NULL,
	`role` text NOT NULL,
	`purpose` text NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cache_read_tokens` integer DEFAULT 0 NOT NULL,
	`cost_estimate_usd_micros` integer DEFAULT 0 NOT NULL,
	`latency_ms` integer DEFAULT 0 NOT NULL,
	`status` text NOT NULL,
	`error_kind` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`agent_session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `llm_calls_session_idx` ON `llm_calls` (`agent_session_id`);--> statement-breakpoint
CREATE INDEX `llm_calls_created_idx` ON `llm_calls` (`created_at`);--> statement-breakpoint
CREATE TABLE `memory_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`environment_id` text,
	`category` text NOT NULL,
	`key` text NOT NULL,
	`content` text NOT NULL,
	`source_run_id` text,
	`confidence` text NOT NULL,
	`verified_at` integer,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `memory_entries_project_category_idx` ON `memory_entries` (`project_id`,`category`);--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`project_type` text NOT NULL,
	`platform_profile` text,
	`framework` text,
	`source_dir` text,
	`data_dir` text NOT NULL,
	`retention_json` text DEFAULT '{}' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`archived_at` integer
);
--> statement-breakpoint
CREATE TABLE `reports` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`run_id` text,
	`kind` text NOT NULL,
	`format` text NOT NULL,
	`path` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `run_state_transitions` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`from_state` text,
	`to_state` text NOT NULL,
	`reason` text,
	`at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `run_state_transitions_run_idx` ON `run_state_transitions` (`run_id`,`at`);--> statement-breakpoint
CREATE TABLE `secrets` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`scope` text NOT NULL,
	`project_id` text,
	`environment_id` text,
	`kind` text NOT NULL,
	`ciphertext` blob NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` integer NOT NULL,
	`rotated_at` integer,
	`last_used_at` integer,
	`revoked_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `secrets_name_scope_uq` ON `secrets` (`scope`,`project_id`,`environment_id`,`name`);--> statement-breakpoint
CREATE TABLE `step_results` (
	`id` text PRIMARY KEY NOT NULL,
	`test_result_id` text NOT NULL,
	`step_index` integer NOT NULL,
	`op` text NOT NULL,
	`target_desc` text,
	`resolved_locator` text,
	`status` text NOT NULL,
	`expected` text,
	`actual` text,
	`error_json` text,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`test_result_id`) REFERENCES `test_results`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `step_results_result_index_uq` ON `step_results` (`test_result_id`,`step_index`);--> statement-breakpoint
CREATE TABLE `target_scopes` (
	`id` text PRIMARY KEY NOT NULL,
	`environment_id` text NOT NULL,
	`allowed_origins_json` text DEFAULT '[]' NOT NULL,
	`excluded_paths_json` text DEFAULT '[]' NOT NULL,
	`authorization_attested` integer DEFAULT false NOT NULL,
	`attested_at` integer,
	`attestation_text` text,
	`allow_state_changing` integer DEFAULT false NOT NULL,
	`allow_sensitive` integer DEFAULT false NOT NULL,
	`allow_destructive` integer DEFAULT false NOT NULL,
	`allow_intrusive_security` integer DEFAULT false NOT NULL,
	`allow_load_testing` integer DEFAULT false NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `target_scopes_environment_id_unique` ON `target_scopes` (`environment_id`);--> statement-breakpoint
CREATE TABLE `test_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`project_id` text NOT NULL,
	`status` text NOT NULL,
	`summary` text NOT NULL,
	`created_by` text NOT NULL,
	`approved_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `test_results` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`scenario_id` text NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`status` text NOT NULL,
	`error_kind` text,
	`browser` text NOT NULL,
	`viewport` text NOT NULL,
	`healed_steps` integer DEFAULT 0 NOT NULL,
	`started_at` integer NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`summary` text,
	FOREIGN KEY (`run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`scenario_id`) REFERENCES `test_scenarios`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `test_results_run_idx` ON `test_results` (`run_id`);--> statement-breakpoint
CREATE INDEX `test_results_scenario_started_idx` ON `test_results` (`scenario_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `test_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`environment_id` text NOT NULL,
	`mode` text NOT NULL,
	`state` text NOT NULL,
	`outcome` text,
	`objective` text,
	`config_json` text DEFAULT '{}' NOT NULL,
	`budget_json` text DEFAULT '{}' NOT NULL,
	`usage_json` text DEFAULT '{}' NOT NULL,
	`trigger` text NOT NULL,
	`parent_run_id` text,
	`error_json` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`ended_at` integer,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`environment_id`) REFERENCES `environments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`parent_run_id`) REFERENCES `test_runs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `test_runs_project_created_idx` ON `test_runs` (`project_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `test_runs_state_idx` ON `test_runs` (`state`);--> statement-breakpoint
CREATE TABLE `test_scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`plan_id` text,
	`title` text NOT NULL,
	`category` text NOT NULL,
	`priority` text NOT NULL,
	`risk` text NOT NULL,
	`source` text NOT NULL,
	`dsl_version` integer NOT NULL,
	`steps_json` text DEFAULT '[]' NOT NULL,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `test_plans`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `test_scenarios_project_idx` ON `test_scenarios` (`project_id`,`status`);