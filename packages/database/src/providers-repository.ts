import {
  ProviderDataPolicy,
  type AgentRole,
  type AiProvider,
  type Effort,
  type LlmCallSummary,
  type ModelAssignment,
  type ProviderKind,
  type UsageReport,
  type UsageTotals,
} from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, desc, eq, gte, isNull, sql, type SQL } from 'drizzle-orm';
import type { Db } from './database.js';
import { aiModelAssignments, aiProviders, llmCalls, secrets } from './schema.js';

type ProviderRow = typeof aiProviders.$inferSelect;

export interface ConfigureProviderInput {
  kind: ProviderKind;
  displayName: string;
  secretId?: string | undefined;
  dataPolicy?: ProviderDataPolicy | undefined;
}

export interface AssignModelInput {
  role: AgentRole;
  providerId: string;
  modelId: string;
  effort?: Effort | undefined;
}

/** One recorded model call. Never holds prompt or answer text, only counts and outcome. */
export interface LlmCallInput {
  providerId: string;
  modelId: string;
  role: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Undefined when the model's price is unknown: stored as 0 and flagged nowhere else. */
  costEstimateUsdMicros: number | undefined;
  latencyMs: number;
  status: 'ok' | 'error' | 'refused' | 'cancelled';
  errorKind?: string | undefined;
  agentSessionId?: string | undefined;
}

const DAY_MS = 86_400_000;

/**
 * AI providers, role → model assignments and the `llm_calls` usage ledger (DATABASE_SCHEMA §2.1).
 * The provider row only points at its API key in the vault; the key itself is ciphertext there.
 */
export class ProvidersRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  list(): AiProvider[] {
    return this.db
      .select()
      .from(aiProviders)
      .orderBy(asc(aiProviders.createdAt))
      .all()
      .map((row) => this.toProvider(row));
  }

  get(providerId: string): AiProvider {
    return this.toProvider(this.row(providerId));
  }

  /**
   * Creates the provider of this kind or updates it (one per kind in Phase 1). Returns the API-key
   * secret it replaced, which the caller revokes.
   */
  configure(input: ConfigureProviderInput): { provider: AiProvider; replacedSecretId?: string } {
    return this.db.transaction(() => {
      if (input.secretId !== undefined) this.requireApiKeySecret(input.secretId);
      const existing = this.db
        .select()
        .from(aiProviders)
        .where(eq(aiProviders.kind, input.kind))
        .get();
      const at = this.now();
      if (existing === undefined) {
        const id = newId();
        this.db
          .insert(aiProviders)
          .values({
            id,
            kind: input.kind,
            displayName: input.displayName,
            secretId: input.secretId ?? null,
            enabled: input.secretId !== undefined,
            dataPolicyJson: JSON.stringify(ProviderDataPolicy.parse(input.dataPolicy ?? {})),
            createdAt: at,
            updatedAt: at,
          })
          .run();
        return { provider: this.get(id) };
      }
      const secretId = input.secretId ?? existing.secretId;
      this.db
        .update(aiProviders)
        .set({
          displayName: input.displayName,
          secretId,
          enabled: secretId !== null,
          ...(input.dataPolicy === undefined
            ? {}
            : { dataPolicyJson: JSON.stringify(input.dataPolicy) }),
          updatedAt: at,
        })
        .where(eq(aiProviders.id, existing.id))
        .run();
      const replaced =
        input.secretId !== undefined &&
        existing.secretId !== null &&
        existing.secretId !== input.secretId
          ? existing.secretId
          : undefined;
      return {
        provider: this.get(existing.id),
        ...(replaced === undefined ? {} : { replacedSecretId: replaced }),
      };
    });
  }

  /** The vault secret holding the provider's API key, or null when none is usable. */
  secretOf(providerId: string): { secretId: string | null; kind: ProviderKind } {
    const row = this.row(providerId);
    return { secretId: this.liveSecret(row.secretId) ? row.secretId : null, kind: row.kind };
  }

  assignments(): ModelAssignment[] {
    return this.db
      .select()
      .from(aiModelAssignments)
      .all()
      .map((row) => {
        const params = JSON.parse(row.paramsJson) as { effort?: Effort };
        return {
          role: row.role,
          providerId: row.providerId,
          modelId: row.modelId,
          ...(params.effort === undefined ? {} : { effort: params.effort }),
        };
      });
  }

  assign(input: AssignModelInput): void {
    this.row(input.providerId);
    const paramsJson = JSON.stringify(input.effort === undefined ? {} : { effort: input.effort });
    this.db
      .insert(aiModelAssignments)
      .values({
        id: newId(),
        role: input.role,
        providerId: input.providerId,
        modelId: input.modelId,
        paramsJson,
      })
      .onConflictDoUpdate({
        target: aiModelAssignments.role,
        set: { providerId: input.providerId, modelId: input.modelId, paramsJson },
      })
      .run();
  }

  /** Sets the `default` role's model if nothing is assigned yet. Returns whether it did. */
  assignDefaultIfMissing(providerId: string, modelId: string): boolean {
    const existing = this.db
      .select({ id: aiModelAssignments.id })
      .from(aiModelAssignments)
      .where(eq(aiModelAssignments.role, 'default'))
      .get();
    if (existing !== undefined) return false;
    this.assign({ role: 'default', providerId, modelId });
    return true;
  }

  recordCall(call: LlmCallInput): string {
    const id = newId();
    this.db
      .insert(llmCalls)
      .values({
        id,
        agentSessionId: call.agentSessionId ?? null,
        providerId: call.providerId,
        modelId: call.modelId,
        role: call.role,
        purpose: call.purpose,
        inputTokens: call.inputTokens,
        outputTokens: call.outputTokens,
        cacheReadTokens: call.cacheReadTokens,
        cacheWriteTokens: call.cacheWriteTokens,
        costEstimateUsdMicros: call.costEstimateUsdMicros ?? 0,
        latencyMs: Math.round(call.latencyMs),
        status: call.status,
        errorKind: call.errorKind ?? null,
        createdAt: this.now(),
      })
      .run();
    return id;
  }

  usage(recentLimit = 20): UsageReport {
    const since = this.now() - 30 * DAY_MS;
    const byModel = this.db
      .select({ modelId: llmCalls.modelId, ...totalsColumns() })
      .from(llmCalls)
      .groupBy(llmCalls.modelId)
      .orderBy(desc(sql`sum(${llmCalls.costEstimateUsdMicros})`))
      .all()
      .map(({ modelId, ...totals }) => ({ modelId, ...normalize(totals) }));
    const recent: LlmCallSummary[] = this.db
      .select()
      .from(llmCalls)
      .orderBy(desc(llmCalls.createdAt), desc(llmCalls.id))
      .limit(recentLimit)
      .all()
      .map((row) => ({
        id: row.id,
        modelId: row.modelId,
        role: row.role,
        purpose: row.purpose,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        costUsdMicros: row.costEstimateUsdMicros,
        latencyMs: row.latencyMs,
        status: row.status,
        errorKind: row.errorKind,
        createdAt: row.createdAt,
      }));
    return {
      allTime: this.totals(),
      last30Days: this.totals(gte(llmCalls.createdAt, since)),
      byModel,
      recent,
    };
  }

  private totals(where?: SQL): UsageTotals {
    const query = this.db.select(totalsColumns()).from(llmCalls);
    const row = (where === undefined ? query : query.where(where)).get();
    return normalize(row ?? {});
  }

  private row(providerId: string): ProviderRow {
    const row = this.db.select().from(aiProviders).where(eq(aiProviders.id, providerId)).get();
    if (row === undefined) throw new QevError('not_found', 'This AI provider does not exist.');
    return row;
  }

  private liveSecret(secretId: string | null): boolean {
    if (secretId === null) return false;
    return (
      this.db
        .select({ id: secrets.id })
        .from(secrets)
        .where(and(eq(secrets.id, secretId), isNull(secrets.revokedAt)))
        .get() !== undefined
    );
  }

  private requireApiKeySecret(secretId: string): void {
    const row = this.db
      .select({ scope: secrets.scope, kind: secrets.kind })
      .from(secrets)
      .where(and(eq(secrets.id, secretId), isNull(secrets.revokedAt)))
      .get();
    if (row?.scope !== 'global' || row.kind !== 'ai_api_key') {
      throw new QevError('validation', 'That secret is not a saved AI API key.');
    }
  }

  private toProvider(row: ProviderRow): AiProvider {
    const hasSecret = this.liveSecret(row.secretId);
    return {
      id: row.id,
      kind: row.kind,
      displayName: row.displayName,
      ...(row.baseUrl === null ? {} : { baseUrl: row.baseUrl }),
      hasSecret,
      enabled: row.enabled && hasSecret,
      dataPolicy: ProviderDataPolicy.parse(JSON.parse(row.dataPolicyJson)),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

function totalsColumns() {
  return {
    calls: sql<number>`count(*)`,
    inputTokens: sql<number>`sum(${llmCalls.inputTokens})`,
    outputTokens: sql<number>`sum(${llmCalls.outputTokens})`,
    cacheReadTokens: sql<number>`sum(${llmCalls.cacheReadTokens})`,
    cacheWriteTokens: sql<number>`sum(${llmCalls.cacheWriteTokens})`,
    costUsdMicros: sql<number>`sum(${llmCalls.costEstimateUsdMicros})`,
  };
}

/** SQLite `sum` of no rows is NULL; report zeros instead. */
function normalize(row: Partial<Record<keyof UsageTotals, number | null>>): UsageTotals {
  const n = (v: number | null | undefined) => v ?? 0;
  return {
    calls: n(row.calls),
    inputTokens: n(row.inputTokens),
    outputTokens: n(row.outputTokens),
    cacheReadTokens: n(row.cacheReadTokens),
    cacheWriteTokens: n(row.cacheWriteTokens),
    costUsdMicros: n(row.costUsdMicros),
  };
}
