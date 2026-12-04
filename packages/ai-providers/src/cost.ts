import { pricingFor } from './catalog.js';

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens?: number | undefined;
}

/**
 * Estimated cost in millionths of a dollar. A price per million tokens times a token count is
 * exactly micro-dollars, so no float division is needed. Undefined when the model's price isn't
 * known.
 */
export function estimateCostUsdMicros(modelId: string, usage: TokenUsage): number | undefined {
  const p = pricingFor(modelId);
  if (p === undefined) return undefined;
  return Math.round(
    usage.inputTokens * p.inputPerMTokUsd +
      usage.outputTokens * p.outputPerMTokUsd +
      usage.cacheReadTokens * p.cacheReadPerMTokUsd +
      (usage.cacheWriteTokens ?? 0) * p.cacheWritePerMTokUsd,
  );
}
