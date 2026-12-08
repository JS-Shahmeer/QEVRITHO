import { z } from 'zod';
import {
  AgentRole,
  AiProvider,
  Effort,
  ModelAssignment,
  ModelInfo,
  ProviderDataPolicy,
  ProviderHealth,
  ProviderKind,
  UsageReport,
} from './ai.js';
import { Id, RiskClass, Timestamp } from './common.js';
import { CoreHealth } from './rpc.js';
import { AgentActionRecord, TestPlanDetail, TestResultRecord } from './agent.js';
import { Evidence, Finding, FindingStatus } from './finding.js';
import {
  CredentialSummary,
  Environment,
  EnvironmentAddInput,
  EnvironmentDetail,
  EnvironmentUpdateInput,
  Project,
  ProjectCreateInput,
  ProjectSummary,
  ProjectUpdateInput,
  SafetyPermissionsInput,
  ScopeAttestationInput,
  TargetScope,
  TestLoginSetInput,
} from './project.js';
import { DiagnosticsReport } from './diagnostics.js';
import { ReportFormat, ReportRecord } from './report.js';
import { RunControlAction, RunStartInput, RunState, TestRun } from './run.js';

/**
 * IPC / RPC channel map (SYSTEM_ARCHITECTURE §5).
 *
 * The renderer can only call channels listed here. Main validates the sender, the channel name and the
 * request payload; the response is validated before it reaches the renderer. The same map is used for
 * main ↔ core RPC.
 */

const Empty = z.object({}).strict();

/** A run with the name of its project, for lists that span projects. */
export const RunListItem = TestRun.extend({
  projectName: z.string(),
  findingCount: z.number().int().nonnegative(),
});
export type RunListItem = z.infer<typeof RunListItem>;

export const ApprovalKind = z.enum(['plan', 'action', 'scan', 'fix']);
export const ApprovalStatus = z.enum(['pending', 'approved', 'rejected', 'expired']);

export const Approval = z.object({
  id: Id,
  runId: Id,
  kind: ApprovalKind,
  risk: RiskClass,
  summary: z.string().max(500),
  /** Why the safety rules asked, in plain words (from the classifier, never from the AI). */
  reasons: z.array(z.string().max(500)).max(20),
  status: ApprovalStatus,
  createdAt: Timestamp,
  decidedAt: Timestamp.optional(),
  /** The note the user left with their decision. */
  note: z.string().max(1000).optional(),
});
export type Approval = z.infer<typeof Approval>;

export const ApprovalDecision = z.object({
  approvalId: Id,
  decision: z.enum(['approve', 'reject']),
  note: z.string().max(1000).optional(),
});
export type ApprovalDecision = z.infer<typeof ApprovalDecision>;

/** Secrets are write-only from the UI: they can be set, replaced or revoked, never read back. */
export const SecretSetInput = z.object({
  name: z.string().regex(/^[a-zA-Z][\w.-]{0,63}$/),
  scope: z.enum(['global', 'project', 'environment']),
  scopeId: Id.optional(),
  kind: z.enum(['ai_api_key', 'target_username', 'target_password', 'token', 'other']),
  value: z.string().min(1).max(10_000),
});
export type SecretSetInput = z.infer<typeof SecretSetInput>;

export const SecretRef = z.object({
  id: Id,
  name: z.string(),
  /** Last few characters only, e.g. `…a9F2`, so users can tell keys apart. */
  hint: z.string().max(8),
  createdAt: Timestamp,
});
export type SecretRef = z.infer<typeof SecretRef>;

export const SecretKind = SecretSetInput.shape.kind;
export const SecretScope = SecretSetInput.shape.scope;
export type SecretKind = z.infer<typeof SecretKind>;
export type SecretScope = z.infer<typeof SecretScope>;

/** What the UI may know about a stored secret: metadata only, never the value. */
export const SecretSummary = SecretRef.extend({
  scope: SecretScope,
  scopeId: Id.optional(),
  kind: SecretKind,
  rotatedAt: Timestamp.optional(),
  lastUsedAt: Timestamp.optional(),
}).strict();
export type SecretSummary = z.infer<typeof SecretSummary>;

export const VaultStatus = z.object({
  /** False when the OS cannot encrypt (e.g. Linux without a keyring); secrets cannot be saved. */
  available: z.boolean(),
  /** False when encryption works but is weak (Linux plain-text fallback). The UI warns. */
  strong: z.boolean(),
});
export type VaultStatus = z.infer<typeof VaultStatus>;

export const AppInfo = z.object({
  appVersion: z.string(),
  electronVersion: z.string(),
  nodeVersion: z.string(),
  platform: z.enum(['win32', 'darwin', 'linux']),
  arch: z.string(),
  dataDir: z.string(),
});
export type AppInfo = z.infer<typeof AppInfo>;

const channel = <Req extends z.ZodType, Res extends z.ZodType>(req: Req, res: Res) => ({
  req,
  res,
});

export const IPC_CHANNELS = {
  'app.info': channel(Empty, AppInfo),
  'core.health': channel(Empty, CoreHealth),

  'projects.list': channel(Empty, z.array(ProjectSummary)),
  'projects.get': channel(
    z.object({ projectId: Id }),
    z.object({ project: Project, environments: z.array(EnvironmentDetail) }),
  ),
  'projects.create': channel(
    ProjectCreateInput,
    z.object({ project: Project, environment: Environment }),
  ),
  'projects.delete': channel(
    z.object({ projectId: Id, confirmName: z.string() }),
    z.object({ deleted: z.literal(true) }),
  ),
  'projects.update': channel(ProjectUpdateInput, Project),

  'environments.create': channel(EnvironmentAddInput, Environment),
  'environments.update': channel(EnvironmentUpdateInput, Environment),
  'environments.delete': channel(
    z.object({ environmentId: Id, confirmName: z.string() }),
    z.object({ deleted: z.literal(true) }),
  ),

  /** Test logins: main stores the username and password in the vault, the core keeps references. */
  'credentials.set': channel(TestLoginSetInput, CredentialSummary),
  'credentials.delete': channel(
    z.object({ credentialId: Id }),
    z.object({ deleted: z.literal(true) }),
  ),

  'scope.get': channel(z.object({ environmentId: Id }), TargetScope.nullable()),
  'scope.attest': channel(ScopeAttestationInput, TargetScope),
  /** The environment's safety switches (what may run without asking, or be asked at all). */
  'scope.setPermissions': channel(SafetyPermissionsInput, TargetScope),

  'secrets.set': channel(SecretSetInput, SecretRef),
  'secrets.revoke': channel(z.object({ secretId: Id }), z.object({ revoked: z.literal(true) })),
  'secrets.list': channel(Empty, z.object({ vault: VaultStatus, secrets: z.array(SecretSummary) })),

  'providers.list': channel(Empty, z.array(AiProvider)),
  /** Creates the provider of this kind, or updates it (one provider per kind in Phase 1). */
  'providers.configure': channel(
    z.object({
      kind: ProviderKind,
      displayName: z.string().min(1).max(80),
      secretId: Id.optional(),
      dataPolicy: ProviderDataPolicy.optional(),
    }),
    AiProvider,
  ),
  /** Models QEVRITHO knows for the provider, with prices. `providers.test` lists what the key can use. */
  'providers.models': channel(z.object({ providerId: Id }), z.array(ModelInfo)),
  'providers.assignments': channel(Empty, z.array(ModelAssignment)),
  'providers.usage': channel(Empty, UsageReport),
  'providers.test': channel(z.object({ providerId: Id }), ProviderHealth),
  'providers.assignModel': channel(
    z.object({
      role: AgentRole,
      providerId: Id,
      modelId: z.string().min(1),
      effort: Effort.optional(),
    }),
    z.object({ ok: z.literal(true) }),
  ),

  'runs.start': channel(RunStartInput, TestRun),
  'runs.list': channel(z.object({ projectId: Id }), z.array(TestRun)),
  'runs.get': channel(z.object({ runId: Id }), TestRun),
  'runs.control': channel(z.object({ runId: Id, action: RunControlAction }), TestRun),
  /** Recent runs across all projects, newest first (Test Runs and AI Agent screens). */
  'runs.recent': channel(
    z.object({ limit: z.number().int().min(1).max(500).default(100) }),
    z.array(RunListItem),
  ),
  /** The agent's timeline for a run, oldest first; `afterSeq` returns only newer entries. */
  'runs.timeline': channel(
    z.object({ runId: Id, afterSeq: z.number().int().min(-1).default(-1) }),
    z.array(AgentActionRecord),
  ),
  'runs.plan': channel(z.object({ runId: Id }), TestPlanDetail.nullable()),
  /** Test results with their steps, in the order they ran (reruns included). */
  'runs.results': channel(z.object({ runId: Id }), z.array(TestResultRecord)),

  'evidence.list': channel(z.object({ runId: Id }), z.array(Evidence)),
  /** Text evidence (logs, snapshots, redacted HAR) for display, cut to `EVIDENCE_TEXT_LIMIT`. */
  'evidence.readText': channel(
    z.object({ evidenceId: Id }),
    z.object({ text: z.string(), truncated: z.boolean(), mime: z.string() }),
  ),

  /** A run's approval requests, oldest first. */
  'approvals.list': channel(z.object({ runId: Id }), z.array(Approval)),
  'approvals.decide': channel(ApprovalDecision, Approval),

  'findings.list': channel(z.object({ projectId: Id, runId: Id.optional() }), z.array(Finding)),
  'findings.get': channel(z.object({ findingId: Id }), Finding),
  'findings.setStatus': channel(z.object({ findingId: Id, status: FindingStatus }), Finding),
  /** Generates a report for a finished run and keeps it in the project's folder. */
  'reports.export': channel(z.object({ runId: Id, format: ReportFormat }), ReportRecord),
  /** A project's generated reports (optionally one run's), newest first. */
  'reports.list': channel(z.object({ projectId: Id, runId: Id.optional() }), z.array(ReportRecord)),
  /** Shows a report file in the system file manager. */
  'reports.show': channel(z.object({ reportId: Id }), z.object({ shown: z.boolean() })),

  /** First-run and Diagnostics checks: browser, data folder, free disk space, database. */
  'diagnostics.run': channel(z.object({}), DiagnosticsReport),
} as const;

/** Most text evidence shown in the UI at once (bytes). */
export const EVIDENCE_TEXT_LIMIT = 256 * 1024;

/** `qev-evidence://evidence/<evidenceId>`: images and videos only; the renderer reads text via IPC. */
export const EVIDENCE_SCHEME = 'qev-evidence';
export const EVIDENCE_HOST = 'evidence';

export type IpcChannel = keyof typeof IPC_CHANNELS;
export type IpcRequest<C extends IpcChannel> = z.input<(typeof IPC_CHANNELS)[C]['req']>;
export type IpcResponse<C extends IpcChannel> = z.output<(typeof IPC_CHANNELS)[C]['res']>;
/** A request after validation (defaults applied), as handlers receive it. */
export type IpcParsedRequest<C extends IpcChannel> = z.output<(typeof IPC_CHANNELS)[C]['req']>;

export function isIpcChannel(name: unknown): name is IpcChannel {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(IPC_CHANNELS, name);
}

/** Events pushed from the core to the renderer, on allowlisted topics only. */
export const IPC_EVENTS = {
  'run.state': z.object({ runId: Id, state: RunState, at: Timestamp }),
  'run.action': z.object({
    runId: Id,
    seq: z.number().int().nonnegative(),
    phase: z.string(),
    summary: z.string().max(500),
    at: Timestamp,
  }),
  'run.screencast': z.object({ runId: Id, mime: z.literal('image/jpeg'), base64: z.string() }),
  'run.finding': z.object({ runId: Id, finding: Finding }),
  'approval.requested': Approval,
  'core.status': z.object({ status: z.enum(['starting', 'ready', 'restarting', 'failed']) }),
} as const;

export type IpcEventTopic = keyof typeof IPC_EVENTS;
export type IpcEventPayload<T extends IpcEventTopic> = z.output<(typeof IPC_EVENTS)[T]>;

export function isIpcEventTopic(name: unknown): name is IpcEventTopic {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(IPC_EVENTS, name);
}

export type IpcValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: 'unknown_channel' | 'invalid_payload'; issues?: string[] };

/** Validate a renderer request. Used by main before anything else touches the payload. */
export function validateIpcRequest(
  channelName: unknown,
  payload: unknown,
): IpcValidationResult<{ channel: IpcChannel; payload: unknown }> {
  if (!isIpcChannel(channelName)) return { ok: false, error: 'unknown_channel' };
  const parsed = IPC_CHANNELS[channelName].req.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'invalid_payload',
      issues: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    };
  }
  return { ok: true, value: { channel: channelName, payload: parsed.data } };
}
