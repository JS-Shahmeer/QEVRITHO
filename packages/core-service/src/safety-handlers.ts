import type { Approval } from '@qevritho/contracts';
import {
  ApprovalsRepository,
  AuditRepository,
  ProjectsRepository,
  type ApprovalCreateInput,
  type Db,
} from '@qevritho/database';
import { SafetyGate, type BudgetMeter } from '@qevritho/safety';
import { QevError } from '@qevritho/shared';
import type { CoreHandlers } from './handler-types.js';

export interface SafetyHandlerOptions {
  db: Db;
  now: () => number;
  /** Sends an event to main (and from there to the UI). */
  emit: (topic: string, payload: unknown) => void;
}

/** What the run orchestrator (work package 13) uses before every action. */
export interface SafetyService {
  /** The gate for an environment: its confirmed scope, production flag, switches and platform. */
  gateFor(projectId: string, environmentId: string, budget?: BudgetMeter): SafetyGate;
  /** Records an approval request and shows it in the app. */
  requestApproval(input: ApprovalCreateInput): Approval;
  /** Called after the user decides any approval. Returns a function that stops listening. */
  onDecided(listener: (approval: Approval) => void): () => void;
}

/**
 * Safety settings and approval requests (work package 12). The rules themselves live in
 * `@qevritho/safety`; this wires them to the database, the audit log and the UI.
 */
export function createSafetyHandlers(options: SafetyHandlerOptions): {
  handlers: CoreHandlers;
  service: SafetyService;
} {
  const { db, now, emit } = options;
  const projects = new ProjectsRepository(db, now);
  const approvals = new ApprovalsRepository(db, now);
  const audit = new AuditRepository(db, undefined, now);
  const listeners = new Set<(approval: Approval) => void>();

  const service: SafetyService = {
    gateFor(projectId, environmentId, budget) {
      const scope = projects.requireRunnable(projectId, environmentId);
      const { project, environments } = projects.get(projectId);
      const environment = environments.find((e) => e.id === environmentId);
      if (environment === undefined) throw new QevError('not_found', 'Environment not found.');
      return new SafetyGate({
        scope: { allowedOrigins: scope.allowedOrigins, excludedPaths: scope.excludedPaths },
        isProduction: environment.isProduction,
        permissions: {
          allowStateChanging: scope.allowStateChanging,
          allowSensitive: scope.allowSensitive,
          allowDestructive: scope.allowDestructive,
        },
        platformProfile: project.platformProfile,
        ...(budget === undefined ? {} : { budget }),
      });
    },
    requestApproval(input) {
      const approval = approvals.create(input);
      audit.append({
        actor: 'agent',
        action: 'approval.requested',
        targetType: 'run',
        targetId: input.runId,
        details: { approvalId: approval.id, risk: approval.risk, summary: approval.summary },
      });
      emit('approval.requested', approval);
      return approval;
    },
    onDecided(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };

  const handlers: CoreHandlers = {
    'scope.setPermissions': (input) => {
      const scope = projects.setPermissions(input);
      audit.append({
        actor: 'user',
        action: 'scope.permissions_changed',
        targetType: 'environment',
        targetId: input.environmentId,
        details: {
          allowStateChanging: input.allowStateChanging,
          allowSensitive: input.allowSensitive,
          allowDestructive: input.allowDestructive,
        },
      });
      return Promise.resolve(scope);
    },
    'approvals.list': ({ runId }) => Promise.resolve(approvals.listByRun(runId)),
    'approvals.decide': (input) => {
      const approval = approvals.decide(input);
      audit.append({
        actor: 'user',
        action: input.decision === 'approve' ? 'approval.approved' : 'approval.rejected',
        targetType: 'run',
        targetId: approval.runId,
        details: { approvalId: approval.id, risk: approval.risk },
      });
      for (const listener of listeners) listener(approval);
      return Promise.resolve(approval);
    },
  };

  return { handlers, service };
}
