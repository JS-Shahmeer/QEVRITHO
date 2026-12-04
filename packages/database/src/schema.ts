import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';

/**
 * Milestone 1 tables (docs/DATABASE_SCHEMA.md §2). Conventions: ULID text primary keys, UTC epoch
 * milliseconds for every `*_at` column, JSON stored as text and validated by `@qevritho/contracts`
 * at the repository boundary. Large binaries never live here; `evidence` rows point to files.
 *
 * Changing this file requires `pnpm --filter @qevritho/database db:generate` to add a migration.
 */

const id = () => text('id').primaryKey();
const createdAt = () => integer('created_at').notNull();
const updatedAt = () => integer('updated_at').notNull();
const json = (name: string) => text(name).notNull().default('{}');
const jsonList = (name: string) => text(name).notNull().default('[]');
const bool = (name: string) => integer(name, { mode: 'boolean' }).notNull().default(false);

// 2.1 Settings, secrets, providers ------------------------------------------------------------

export const appSettings = sqliteTable('app_settings', {
  key: text('key').primaryKey(),
  valueJson: text('value_json').notNull(),
  updatedAt: updatedAt(),
});

export const secrets = sqliteTable(
  'secrets',
  {
    id: id(),
    name: text('name').notNull(),
    scope: text('scope', { enum: ['global', 'project', 'environment'] }).notNull(),
    projectId: text('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    environmentId: text('environment_id').references(() => environments.id, {
      onDelete: 'cascade',
    }),
    kind: text('kind', {
      enum: ['ai_api_key', 'target_password', 'target_username', 'token', 'other'],
    }).notNull(),
    /** OS-encrypted (Electron safeStorage) ciphertext. Never plaintext. */
    ciphertext: blob('ciphertext', { mode: 'buffer' }).notNull(),
    /** Display hint only, e.g. `…a9F2`. */
    fingerprint: text('fingerprint').notNull(),
    createdAt: createdAt(),
    rotatedAt: integer('rotated_at'),
    lastUsedAt: integer('last_used_at'),
    revokedAt: integer('revoked_at'),
  },
  // SQLite treats NULLs as distinct in unique indexes, so this only dedupes project/environment
  // secrets; the secrets repository (work package 6) also enforces unique global names.
  (t) => [uniqueIndex('secrets_name_scope_uq').on(t.scope, t.projectId, t.environmentId, t.name)],
);

export const aiProviders = sqliteTable('ai_providers', {
  id: id(),
  kind: text('kind', { enum: ['anthropic', 'openai', 'gemini', 'local'] }).notNull(),
  displayName: text('display_name').notNull(),
  baseUrl: text('base_url'),
  secretId: text('secret_id').references(() => secrets.id, { onDelete: 'set null' }),
  enabled: bool('enabled'),
  dataPolicyJson: json('data_policy_json'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const aiModelAssignments = sqliteTable('ai_model_assignments', {
  id: id(),
  role: text('role', {
    enum: ['default', 'explorer', 'planner', 'executor_healer', 'investigator', 'reporter', 'code'],
  })
    .notNull()
    .unique(),
  providerId: text('provider_id')
    .notNull()
    .references(() => aiProviders.id, { onDelete: 'cascade' }),
  modelId: text('model_id').notNull(),
  paramsJson: json('params_json'),
});

export const llmCalls = sqliteTable(
  'llm_calls',
  {
    id: id(),
    agentSessionId: text('agent_session_id').references(() => agentSessions.id, {
      onDelete: 'cascade',
    }),
    providerId: text('provider_id').notNull(),
    modelId: text('model_id').notNull(),
    role: text('role').notNull(),
    purpose: text('purpose').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
    cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
    /** Estimated cost in millionths of a US dollar (integers avoid float rounding). */
    costEstimateUsdMicros: integer('cost_estimate_usd_micros').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    status: text('status', { enum: ['ok', 'error', 'refused', 'cancelled'] }).notNull(),
    errorKind: text('error_kind'),
    createdAt: createdAt(),
  },
  (t) => [
    index('llm_calls_session_idx').on(t.agentSessionId),
    index('llm_calls_created_idx').on(t.createdAt),
  ],
);

// 2.2 Projects and environments -----------------------------------------------------------------

export const projects = sqliteTable('projects', {
  id: id(),
  name: text('name').notNull(),
  description: text('description'),
  projectType: text('project_type').notNull(),
  platformProfile: text('platform_profile'),
  framework: text('framework'),
  sourceDir: text('source_dir'),
  dataDir: text('data_dir').notNull(),
  retentionJson: json('retention_json'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  archivedAt: integer('archived_at'),
});

export const environments = sqliteTable(
  'environments',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind', { enum: ['development', 'staging', 'production', 'custom'] }).notNull(),
    baseUrl: text('base_url').notNull(),
    isProduction: bool('is_production'),
    safetyPolicyJson: json('safety_policy_json'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('environments_project_name_uq').on(t.projectId, t.name)],
);

export const targetScopes = sqliteTable('target_scopes', {
  id: id(),
  environmentId: text('environment_id')
    .notNull()
    .unique()
    .references(() => environments.id, { onDelete: 'cascade' }),
  allowedOriginsJson: jsonList('allowed_origins_json'),
  excludedPathsJson: jsonList('excluded_paths_json'),
  authorizationAttested: bool('authorization_attested'),
  attestedAt: integer('attested_at'),
  attestationText: text('attestation_text'),
  allowStateChanging: bool('allow_state_changing'),
  allowSensitive: bool('allow_sensitive'),
  allowDestructive: bool('allow_destructive'),
  allowIntrusiveSecurity: bool('allow_intrusive_security'),
  allowLoadTesting: bool('allow_load_testing'),
  updatedAt: updatedAt(),
});

export const environmentCredentials = sqliteTable('environment_credentials', {
  id: id(),
  environmentId: text('environment_id')
    .notNull()
    .references(() => environments.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  usernameSecretId: text('username_secret_id').references(() => secrets.id, {
    onDelete: 'set null',
  }),
  passwordSecretId: text('password_secret_id').references(() => secrets.id, {
    onDelete: 'set null',
  }),
  loginFlowJson: text('login_flow_json'),
  storageStateSecretId: text('storage_state_secret_id').references(() => secrets.id, {
    onDelete: 'set null',
  }),
  createdAt: createdAt(),
});

// 2.3 Runs and agent activity -------------------------------------------------------------------

export const RUN_STATES = [
  'queued',
  'initializing',
  'exploring',
  'planning',
  'awaiting_approval',
  'running',
  'investigating',
  'reporting',
  'paused',
  'completed',
  'failed',
  'cancelled',
] as const;

export const testRuns = sqliteTable(
  'test_runs',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    environmentId: text('environment_id')
      .notNull()
      .references(() => environments.id, { onDelete: 'cascade' }),
    mode: text('mode', {
      enum: ['autonomous', 'guided', 'manual', 'replay', 'scheduled'],
    }).notNull(),
    state: text('state', { enum: RUN_STATES }).notNull(),
    outcome: text('outcome', { enum: ['passed', 'issues_found', 'incomplete', 'error'] }),
    objective: text('objective'),
    configJson: json('config_json'),
    budgetJson: json('budget_json'),
    usageJson: json('usage_json'),
    trigger: text('trigger', { enum: ['user', 'schedule', 'api'] }).notNull(),
    parentRunId: text('parent_run_id').references((): AnySQLiteColumn => testRuns.id, {
      onDelete: 'set null',
    }),
    errorJson: text('error_json'),
    createdAt: createdAt(),
    startedAt: integer('started_at'),
    endedAt: integer('ended_at'),
  },
  (t) => [
    index('test_runs_project_created_idx').on(t.projectId, t.createdAt),
    index('test_runs_state_idx').on(t.state),
  ],
);

export const runStateTransitions = sqliteTable(
  'run_state_transitions',
  {
    id: id(),
    runId: text('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    fromState: text('from_state', { enum: RUN_STATES }),
    toState: text('to_state', { enum: RUN_STATES }).notNull(),
    reason: text('reason'),
    at: integer('at').notNull(),
  },
  (t) => [index('run_state_transitions_run_idx').on(t.runId, t.at)],
);

export const agentSessions = sqliteTable('agent_sessions', {
  id: id(),
  runId: text('run_id')
    .notNull()
    .unique()
    .references(() => testRuns.id, { onDelete: 'cascade' }),
  status: text('status').notNull(),
  checkpointJson: json('checkpoint_json'),
  startedAt: integer('started_at').notNull(),
  endedAt: integer('ended_at'),
});

export const agentActions = sqliteTable(
  'agent_actions',
  {
    id: id(),
    agentSessionId: text('agent_session_id')
      .notNull()
      .references(() => agentSessions.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    phase: text('phase', {
      enum: ['understand', 'explore', 'plan', 'execute', 'heal', 'investigate', 'report'],
    }).notNull(),
    kind: text('kind', {
      enum: ['llm_call', 'engine_action', 'policy_decision', 'approval_request', 'note'],
    }).notNull(),
    capability: text('capability'),
    inputRedactedJson: json('input_redacted_json'),
    outputSummary: text('output_summary').notNull().default(''),
    status: text('status').notNull(),
    risk: text('risk'),
    llmCallId: text('llm_call_id').references(() => llmCalls.id, { onDelete: 'set null' }),
    evidenceIdsJson: jsonList('evidence_ids_json'),
    startedAt: integer('started_at').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
  },
  (t) => [uniqueIndex('agent_actions_session_seq_uq').on(t.agentSessionId, t.seq)],
);

export const approvals = sqliteTable(
  'approvals',
  {
    id: id(),
    runId: text('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    agentActionId: text('agent_action_id').references(() => agentActions.id, {
      onDelete: 'set null',
    }),
    kind: text('kind', { enum: ['plan', 'action', 'scan', 'fix'] }).notNull(),
    risk: text('risk').notNull(),
    summary: text('summary').notNull(),
    detailsJson: json('details_json'),
    status: text('status', { enum: ['pending', 'approved', 'rejected', 'expired'] }).notNull(),
    decidedAt: integer('decided_at'),
    createdAt: createdAt(),
  },
  (t) => [index('approvals_run_status_idx').on(t.runId, t.status)],
);

// 2.4 Application map ---------------------------------------------------------------------------

export const appPages = sqliteTable(
  'app_pages',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    environmentId: text('environment_id')
      .notNull()
      .references(() => environments.id, { onDelete: 'cascade' }),
    routePattern: text('route_pattern').notNull(),
    exampleUrl: text('example_url').notNull(),
    pageKind: text('page_kind').notNull(),
    title: text('title'),
    featuresJson: jsonList('features_json'),
    formsJson: jsonList('forms_json'),
    firstSeenRunId: text('first_seen_run_id').references(() => testRuns.id, {
      onDelete: 'set null',
    }),
    lastVerifiedRunId: text('last_verified_run_id').references(() => testRuns.id, {
      onDelete: 'set null',
    }),
    lastVerifiedAt: integer('last_verified_at'),
    status: text('status', { enum: ['active', 'stale', 'removed'] }).notNull(),
  },
  (t) => [uniqueIndex('app_pages_env_route_uq').on(t.environmentId, t.routePattern)],
);

export const appEdges = sqliteTable('app_edges', {
  id: id(),
  fromPageId: text('from_page_id')
    .notNull()
    .references(() => appPages.id, { onDelete: 'cascade' }),
  toPageId: text('to_page_id')
    .notNull()
    .references(() => appPages.id, { onDelete: 'cascade' }),
  viaJson: json('via_json'),
  lastSeenRunId: text('last_seen_run_id').references(() => testRuns.id, { onDelete: 'set null' }),
});

// 2.5 Plans, scenarios, results -----------------------------------------------------------------

export const testPlans = sqliteTable('test_plans', {
  id: id(),
  runId: text('run_id')
    .notNull()
    .references(() => testRuns.id, { onDelete: 'cascade' }),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  status: text('status', { enum: ['draft', 'approved', 'rejected', 'superseded'] }).notNull(),
  summary: text('summary').notNull(),
  createdBy: text('created_by', { enum: ['agent', 'user'] }).notNull(),
  approvedAt: integer('approved_at'),
  createdAt: createdAt(),
});

export const testScenarios = sqliteTable(
  'test_scenarios',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    planId: text('plan_id').references(() => testPlans.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    category: text('category').notNull(),
    priority: text('priority', { enum: ['critical', 'high', 'medium', 'low'] }).notNull(),
    risk: text('risk', { enum: ['safe', 'state_changing', 'sensitive', 'destructive'] }).notNull(),
    source: text('source', { enum: ['agent', 'user', 'imported'] }).notNull(),
    dslVersion: integer('dsl_version').notNull(),
    stepsJson: jsonList('steps_json'),
    tagsJson: jsonList('tags_json'),
    status: text('status', { enum: ['active', 'archived'] }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('test_scenarios_project_idx').on(t.projectId, t.status)],
);

export const testResults = sqliteTable(
  'test_results',
  {
    id: id(),
    runId: text('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    scenarioId: text('scenario_id')
      .notNull()
      .references(() => testScenarios.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull().default(1),
    status: text('status', {
      enum: ['passed', 'failed', 'blocked', 'skipped', 'error', 'unsupported', 'cancelled'],
    }).notNull(),
    errorKind: text('error_kind'),
    browser: text('browser').notNull(),
    viewport: text('viewport').notNull(),
    healedSteps: integer('healed_steps').notNull().default(0),
    startedAt: integer('started_at').notNull(),
    durationMs: integer('duration_ms').notNull().default(0),
    summary: text('summary'),
  },
  (t) => [
    index('test_results_run_idx').on(t.runId),
    index('test_results_scenario_started_idx').on(t.scenarioId, t.startedAt),
  ],
);

export const stepResults = sqliteTable(
  'step_results',
  {
    id: id(),
    testResultId: text('test_result_id')
      .notNull()
      .references(() => testResults.id, { onDelete: 'cascade' }),
    stepIndex: integer('step_index').notNull(),
    op: text('op').notNull(),
    targetDesc: text('target_desc'),
    resolvedLocator: text('resolved_locator'),
    status: text('status', { enum: ['passed', 'failed', 'healed', 'skipped', 'error'] }).notNull(),
    expected: text('expected'),
    actual: text('actual'),
    errorJson: text('error_json'),
    durationMs: integer('duration_ms').notNull().default(0),
  },
  (t) => [uniqueIndex('step_results_result_index_uq').on(t.testResultId, t.stepIndex)],
);

// 2.6 Findings and evidence ---------------------------------------------------------------------

export const findings = sqliteTable(
  'findings',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    displayKey: text('display_key').notNull(),
    fingerprint: text('fingerprint').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    severity: text('severity', { enum: ['critical', 'high', 'medium', 'low', 'info'] }).notNull(),
    confidence: text('confidence', { enum: ['confirmed', 'likely', 'suspected'] }).notNull(),
    oracleLevel: integer('oracle_level').notNull(),
    status: text('status', {
      enum: ['open', 'triaged', 'fixed', 'verified', 'wont_fix', 'false_positive'],
    }).notNull(),
    description: text('description').notNull(),
    affectedComponent: text('affected_component'),
    url: text('url'),
    browser: text('browser'),
    viewport: text('viewport'),
    reproStepsJson: jsonList('repro_steps_json'),
    expected: text('expected'),
    actual: text('actual'),
    rootCause: text('root_cause'),
    suggestedFix: text('suggested_fix'),
    firstSeenRunId: text('first_seen_run_id').references(() => testRuns.id, {
      onDelete: 'set null',
    }),
    lastSeenRunId: text('last_seen_run_id').references(() => testRuns.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('findings_project_fingerprint_uq').on(t.projectId, t.fingerprint),
    uniqueIndex('findings_project_display_key_uq').on(t.projectId, t.displayKey),
    index('findings_project_severity_status_idx').on(t.projectId, t.severity, t.status),
  ],
);

export const findingOccurrences = sqliteTable(
  'finding_occurrences',
  {
    id: id(),
    findingId: text('finding_id')
      .notNull()
      .references(() => findings.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    testResultId: text('test_result_id').references(() => testResults.id, { onDelete: 'set null' }),
    seenAt: integer('seen_at').notNull(),
  },
  (t) => [
    index('finding_occurrences_finding_idx').on(t.findingId),
    index('finding_occurrences_run_idx').on(t.runId),
  ],
);

export const evidence = sqliteTable(
  'evidence',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => testRuns.id, { onDelete: 'cascade' }),
    testResultId: text('test_result_id').references(() => testResults.id, { onDelete: 'set null' }),
    stepResultId: text('step_result_id').references(() => stepResults.id, { onDelete: 'set null' }),
    kind: text('kind', {
      enum: [
        'screenshot',
        'video',
        'trace',
        'console_log',
        'network_log',
        'har',
        'dom_snapshot',
        'aria_snapshot',
        'engine_log',
        'scanner_output',
        'metric',
      ],
    }).notNull(),
    /** Relative to the project's data directory. */
    storagePath: text('storage_path').notNull(),
    sha256: text('sha256').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    mime: text('mime').notNull(),
    redactionState: text('redaction_state', {
      enum: ['raw_never_exported', 'redacted', 'not_needed'],
    }).notNull(),
    retentionClass: text('retention_class').notNull(),
    /** Short caption from the engine (e.g. the screenshot's label). */
    label: text('label'),
    createdAt: createdAt(),
  },
  (t) => [index('evidence_run_idx').on(t.runId), index('evidence_sha256_idx').on(t.sha256)],
);

export const findingEvidence = sqliteTable(
  'finding_evidence',
  {
    findingId: text('finding_id')
      .notNull()
      .references(() => findings.id, { onDelete: 'cascade' }),
    evidenceId: text('evidence_id')
      .notNull()
      .references(() => evidence.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.findingId, t.evidenceId] })],
);

// 2.7 Reports, memory, jobs, audit --------------------------------------------------------------

export const reports = sqliteTable('reports', {
  id: id(),
  projectId: text('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  runId: text('run_id').references(() => testRuns.id, { onDelete: 'set null' }),
  kind: text('kind', {
    enum: ['run', 'executive', 'technical', 'security', 'performance'],
  }).notNull(),
  format: text('format', { enum: ['html', 'pdf', 'json', 'csv'] }).notNull(),
  path: text('path').notNull(),
  createdAt: createdAt(),
});

export const memoryEntries = sqliteTable(
  'memory_entries',
  {
    id: id(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    environmentId: text('environment_id').references(() => environments.id, {
      onDelete: 'cascade',
    }),
    category: text('category', {
      enum: [
        'project',
        'structure',
        'routes',
        'auth',
        'business_rules',
        'journeys',
        'scenarios',
        'results',
        'defects',
        'fixes',
        'environment',
        'preferences',
      ],
    }).notNull(),
    key: text('key').notNull(),
    content: text('content').notNull(),
    sourceRunId: text('source_run_id').references(() => testRuns.id, { onDelete: 'set null' }),
    confidence: text('confidence').notNull(),
    verifiedAt: integer('verified_at'),
    status: text('status', { enum: ['active', 'stale', 'deleted'] }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('memory_entries_project_category_idx').on(t.projectId, t.category)],
);

export const jobs = sqliteTable(
  'jobs',
  {
    id: id(),
    kind: text('kind').notNull(),
    payloadJson: json('payload_json'),
    state: text('state', { enum: ['queued', 'running', 'done', 'failed', 'cancelled'] }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    runAfter: integer('run_after').notNull(),
    lockedAt: integer('locked_at'),
    resultJson: text('result_json'),
    createdAt: createdAt(),
  },
  (t) => [index('jobs_state_run_after_idx').on(t.state, t.runAfter)],
);

export const engineInstallations = sqliteTable(
  'engine_installations',
  {
    engineId: text('engine_id').notNull(),
    host: text('host').notNull(),
    version: text('version'),
    path: text('path'),
    status: text('status', { enum: ['ok', 'missing', 'outdated', 'error'] }).notNull(),
    detailsJson: json('details_json'),
    detectedAt: integer('detected_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.engineId, t.host] })],
);

export const auditLog = sqliteTable(
  'audit_log',
  {
    id: id(),
    at: integer('at').notNull(),
    actor: text('actor', { enum: ['user', 'agent', 'system'] }).notNull(),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    /** Never contains secret values; passed through the redactor before insert. */
    detailsJson: json('details_json'),
  },
  (t) => [index('audit_log_at_idx').on(t.at)],
);
