import { z } from 'zod';

/** ULID identifier (26 chars, Crockford base32). Generated offline, sortable by time (ADR-003). */
export const Id = z.ulid();
export type Id = z.infer<typeof Id>;

/** UTC epoch milliseconds. */
export const Timestamp = z.number().int().nonnegative();
export type Timestamp = z.infer<typeof Timestamp>;

/** An http(s) URL. Other schemes (file:, javascript:, data:) are never valid targets. */
export const HttpUrl = z.url({ protocol: /^https?$/ });
export type HttpUrl = z.infer<typeof HttpUrl>;

/** A short human-entered name: trimmed, non-empty, bounded. */
export const DisplayName = z.string().trim().min(1).max(120);

export const Severity = z.enum(['critical', 'high', 'medium', 'low', 'info']);
export type Severity = z.infer<typeof Severity>;

/** How sure QEVRITHO is that a finding is a real defect (AI_AGENT_ARCHITECTURE §6). */
export const Confidence = z.enum(['confirmed', 'likely', 'suspected']);
export type Confidence = z.infer<typeof Confidence>;

/** Oracle strength: 1 universal, 2 heuristic, 3 requirement, 4 AI judgement. */
export const OracleLevel = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]);
export type OracleLevel = z.infer<typeof OracleLevel>;

/** Highest confidence an oracle level may produce. AI-only judgements are capped at "suspected". */
export const MAX_CONFIDENCE_BY_ORACLE: Readonly<Record<OracleLevel, Confidence>> = {
  1: 'confirmed',
  2: 'likely',
  3: 'confirmed',
  4: 'suspected',
};

const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = {
  suspected: 0,
  likely: 1,
  confirmed: 2,
};

/** Clamp a proposed confidence to what the oracle level allows. */
export function capConfidence(proposed: Confidence, oracle: OracleLevel): Confidence {
  const max = MAX_CONFIDENCE_BY_ORACLE[oracle];
  return CONFIDENCE_RANK[proposed] <= CONFIDENCE_RANK[max] ? proposed : max;
}

/** Risk class of an action or scenario (AI_AGENT_ARCHITECTURE §7). Ordered from least to most risky. */
export const RiskClass = z.enum(['safe', 'state_changing', 'sensitive', 'destructive']);
export type RiskClass = z.infer<typeof RiskClass>;

export const RISK_ORDER: readonly RiskClass[] = RiskClass.options;

export function riskAtMost(risk: RiskClass, ceiling: RiskClass): boolean {
  return RISK_ORDER.indexOf(risk) <= RISK_ORDER.indexOf(ceiling);
}
