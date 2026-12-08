import {
  capConfidence,
  formatFindingKey,
  type Confidence,
  type Finding,
  type FindingCategory,
  type FindingStatus,
  type OracleLevel,
  type Severity,
} from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Db } from './database.js';
import { evidence, findingEvidence, findingOccurrences, findings } from './schema.js';

type FindingRow = typeof findings.$inferSelect;

export interface FindingInput {
  projectId: string;
  runId: string;
  testResultId?: string;
  fingerprint: string;
  title: string;
  category: FindingCategory;
  severity: Severity;
  confidence: Confidence;
  oracleLevel: OracleLevel;
  description: string;
  url?: string;
  browser?: string;
  viewport?: string;
  reproSteps: readonly string[];
  expected?: string;
  actual?: string;
  rootCause?: string;
  suggestedFix?: string;
  evidenceIds: readonly string[];
}

const CONFIDENCE_RANK: Record<Confidence, number> = { suspected: 0, likely: 1, confirmed: 2 };
const SEVERITY_RANK: Record<Severity, number> = {
  info: 0,
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

function parseSteps(json: string): Finding['reproSteps'] {
  try {
    const value: unknown = JSON.parse(json);
    if (!Array.isArray(value)) return [];
    return value
      .filter((v): v is string => typeof v === 'string')
      .map((description, i) => ({ order: i + 1, description }));
  } catch {
    return [];
  }
}

/**
 * Findings (DATABASE_SCHEMA §2.6). The same problem seen again (same fingerprint) is one finding with
 * another occurrence. A finding is only stored with evidence from the run that found it, and its
 * confidence never exceeds what its oracle level allows.
 */
export class FindingsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  record(input: FindingInput): { finding: Finding; created: boolean } {
    return this.db.transaction((tx) => {
      const wanted = [...new Set(input.evidenceIds)];
      const known =
        wanted.length === 0
          ? []
          : tx
              .select({ id: evidence.id })
              .from(evidence)
              .where(and(inArray(evidence.id, wanted), eq(evidence.runId, input.runId)))
              .all()
              .map((r) => r.id);
      if (known.length === 0 || known.length !== wanted.length) {
        throw new QevError(
          'validation',
          'A finding must cite evidence that this run actually produced.',
        );
      }
      const confidence = capConfidence(input.confidence, input.oracleLevel);
      const at = this.now();
      const existing = tx
        .select()
        .from(findings)
        .where(
          and(eq(findings.projectId, input.projectId), eq(findings.fingerprint, input.fingerprint)),
        )
        .get();
      let id: string;
      if (existing === undefined) {
        const count = tx
          .select({ id: findings.id })
          .from(findings)
          .where(eq(findings.projectId, input.projectId))
          .all().length;
        id = newId(at);
        tx.insert(findings)
          .values({
            id,
            projectId: input.projectId,
            displayKey: formatFindingKey(count + 1),
            fingerprint: input.fingerprint,
            title: input.title.slice(0, 200),
            category: input.category,
            severity: input.severity,
            confidence,
            oracleLevel: input.oracleLevel,
            status: 'open',
            description: input.description.slice(0, 5000),
            url: input.url ?? null,
            browser: input.browser ?? null,
            viewport: input.viewport ?? null,
            reproStepsJson: JSON.stringify(
              input.reproSteps.map((s) => s.slice(0, 500)).slice(0, 50),
            ),
            expected: input.expected?.slice(0, 2000) ?? null,
            actual: input.actual?.slice(0, 2000) ?? null,
            rootCause: input.rootCause?.slice(0, 5000) ?? null,
            suggestedFix: input.suggestedFix?.slice(0, 5000) ?? null,
            firstSeenRunId: input.runId,
            lastSeenRunId: input.runId,
            createdAt: at,
            updatedAt: at,
          })
          .run();
      } else {
        id = existing.id;
        tx.update(findings)
          .set({
            lastSeenRunId: input.runId,
            // Seen again: keep the stronger confidence and severity, and reopen a fixed finding.
            ...(CONFIDENCE_RANK[confidence] > CONFIDENCE_RANK[existing.confidence]
              ? { confidence }
              : {}),
            ...(SEVERITY_RANK[input.severity] > SEVERITY_RANK[existing.severity]
              ? { severity: input.severity }
              : {}),
            ...(existing.status === 'fixed' || existing.status === 'verified'
              ? { status: 'open' as const }
              : {}),
            updatedAt: at,
          })
          .where(eq(findings.id, id))
          .run();
      }
      tx.insert(findingOccurrences)
        .values({
          id: newId(at),
          findingId: id,
          runId: input.runId,
          testResultId: input.testResultId ?? null,
          seenAt: at,
        })
        .run();
      for (const evidenceId of known) {
        tx.insert(findingEvidence)
          .values({ findingId: id, evidenceId })
          .onConflictDoNothing()
          .run();
      }
      const row = tx.select().from(findings).where(eq(findings.id, id)).get();
      if (row === undefined) throw new QevError('internal', 'The finding was not saved.');
      return { finding: this.#toFinding(row, tx), created: existing === undefined };
    });
  }

  get(findingId: string): Finding {
    const row = this.db.select().from(findings).where(eq(findings.id, findingId)).get();
    if (row === undefined) throw new QevError('not_found', 'Finding not found.');
    return this.#toFinding(row);
  }

  /** A project's findings, most severe first; with `runId`, only those seen in that run. */
  list(projectId: string, runId?: string): Finding[] {
    let rows = this.db
      .select()
      .from(findings)
      .where(eq(findings.projectId, projectId))
      .orderBy(desc(findings.updatedAt), asc(findings.displayKey))
      .all();
    if (runId !== undefined) {
      const seen = new Set(
        this.db
          .select({ id: findingOccurrences.findingId })
          .from(findingOccurrences)
          .where(eq(findingOccurrences.runId, runId))
          .all()
          .map((r) => r.id),
      );
      rows = rows.filter((r) => seen.has(r.id));
    }
    return rows
      .map((row) => this.#toFinding(row))
      .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);
  }

  setStatus(findingId: string, status: FindingStatus): Finding {
    const [row] = this.db
      .update(findings)
      .set({ status, updatedAt: this.now() })
      .where(eq(findings.id, findingId))
      .returning()
      .all();
    if (row === undefined) throw new QevError('not_found', 'Finding not found.');
    return this.#toFinding(row);
  }

  #toFinding(row: FindingRow, db: Pick<Db, 'select'> = this.db): Finding {
    const evidenceIds = db
      .select({ id: findingEvidence.evidenceId })
      .from(findingEvidence)
      .where(eq(findingEvidence.findingId, row.id))
      .all()
      .map((r) => r.id);
    return {
      id: row.id,
      projectId: row.projectId,
      displayKey: row.displayKey,
      fingerprint: row.fingerprint,
      title: row.title,
      category: row.category as FindingCategory,
      severity: row.severity,
      confidence: row.confidence,
      oracleLevel: row.oracleLevel as OracleLevel,
      status: row.status,
      description: row.description,
      ...(row.url === null ? {} : { url: row.url }),
      reproSteps: parseSteps(row.reproStepsJson),
      ...(row.expected === null ? {} : { expected: row.expected }),
      ...(row.actual === null ? {} : { actual: row.actual }),
      ...(row.rootCause === null ? {} : { rootCause: row.rootCause }),
      ...(row.suggestedFix === null ? {} : { suggestedFix: row.suggestedFix }),
      evidenceIds,
      firstSeenRunId: row.firstSeenRunId ?? row.lastSeenRunId ?? '',
      lastSeenRunId: row.lastSeenRunId ?? row.firstSeenRunId ?? '',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
