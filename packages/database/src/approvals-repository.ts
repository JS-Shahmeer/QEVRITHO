import type { Approval, ApprovalDecision, RiskClass } from '@qevritho/contracts';
import { RiskClass as RiskSchema } from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Db } from './database.js';
import { approvals, testRuns } from './schema.js';

type ApprovalRow = typeof approvals.$inferSelect;

export interface ApprovalCreateInput {
  runId: string;
  kind: Approval['kind'];
  risk: RiskClass;
  summary: string;
  reasons: readonly string[];
  agentActionId?: string;
}

interface Details {
  reasons?: unknown;
  note?: unknown;
}

function parseDetails(json: string): Details {
  try {
    const value: unknown = JSON.parse(json);
    return value !== null && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

function toApproval(row: ApprovalRow): Approval {
  const details = parseDetails(row.detailsJson);
  const reasons = Array.isArray(details.reasons)
    ? details.reasons.filter((r): r is string => typeof r === 'string')
    : [];
  const risk = RiskSchema.safeParse(row.risk);
  return {
    id: row.id,
    runId: row.runId,
    kind: row.kind,
    // An unreadable risk is shown as the highest, never the lowest.
    risk: risk.success ? risk.data : 'destructive',
    summary: row.summary,
    reasons,
    status: row.status,
    createdAt: row.createdAt,
    ...(row.decidedAt === null ? {} : { decidedAt: row.decidedAt }),
    ...(typeof details.note === 'string' ? { note: details.note } : {}),
  };
}

/** Approval requests raised by the safety rules (DATABASE_SCHEMA §2.4). A decision is final. */
export class ApprovalsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  create(input: ApprovalCreateInput): Approval {
    const run = this.db
      .select({ id: testRuns.id })
      .from(testRuns)
      .where(eq(testRuns.id, input.runId))
      .get();
    if (run === undefined) throw new QevError('not_found', 'Run not found.');
    const row = this.db
      .insert(approvals)
      .values({
        id: newId(this.now()),
        runId: input.runId,
        agentActionId: input.agentActionId ?? null,
        kind: input.kind,
        risk: input.risk,
        summary: input.summary.slice(0, 500),
        detailsJson: JSON.stringify({
          reasons: input.reasons.slice(0, 20).map((r) => r.slice(0, 500)),
        }),
        status: 'pending',
        createdAt: this.now(),
      })
      .returning()
      .get();
    return toApproval(row);
  }

  get(approvalId: string): Approval {
    const row = this.db.select().from(approvals).where(eq(approvals.id, approvalId)).get();
    if (row === undefined) throw new QevError('not_found', 'Approval request not found.');
    return toApproval(row);
  }

  /** Oldest first, the order they were asked. */
  listByRun(runId: string): Approval[] {
    return this.db
      .select()
      .from(approvals)
      .where(eq(approvals.runId, runId))
      .orderBy(asc(approvals.createdAt), asc(approvals.id))
      .all()
      .map(toApproval);
  }

  /** Approves or rejects a pending request. Deciding twice, or after it expired, is refused. */
  decide(input: ApprovalDecision): Approval {
    return this.db.transaction((tx) => {
      const row = tx.select().from(approvals).where(eq(approvals.id, input.approvalId)).get();
      if (row === undefined) throw new QevError('not_found', 'Approval request not found.');
      if (row.status !== 'pending') {
        throw new QevError('conflict', `This request was already ${row.status}.`);
      }
      const details = parseDetails(row.detailsJson);
      const [updated] = tx
        .update(approvals)
        .set({
          status: input.decision === 'approve' ? 'approved' : 'rejected',
          decidedAt: this.now(),
          detailsJson: JSON.stringify({
            ...details,
            ...(input.note === undefined ? {} : { note: input.note }),
          }),
        })
        .where(and(eq(approvals.id, input.approvalId), eq(approvals.status, 'pending')))
        .returning()
        .all();
      if (updated === undefined)
        throw new QevError('conflict', 'This request was already decided.');
      return toApproval(updated);
    });
  }

  /** Marks every pending request of a run expired (the run ended without an answer). */
  expirePending(runId: string): number {
    return this.db
      .update(approvals)
      .set({ status: 'expired', decidedAt: this.now() })
      .where(and(eq(approvals.runId, runId), eq(approvals.status, 'pending')))
      .returning({ id: approvals.id })
      .all().length;
  }
}
