import type { ModelInfo } from '@qevritho/contracts';

/** Prices in US dollars per million tokens. */
export interface ModelPricing {
  inputPerMTokUsd: number;
  outputPerMTokUsd: number;
  cacheReadPerMTokUsd: number;
  /** Five-minute cache writes cost 1.25× the input rate. */
  cacheWritePerMTokUsd: number;
}

interface CatalogEntry extends ModelInfo {
  rates: ModelPricing;
  /** Shown first and used for new role assignments. */
  recommended?: boolean;
}

const ALL = { tools: true, vision: true, structuredOutput: true, promptCaching: true };

function rates(input: number, output: number, cacheRead: number): ModelPricing {
  return {
    inputPerMTokUsd: input,
    outputPerMTokUsd: output,
    cacheReadPerMTokUsd: cacheRead,
    cacheWritePerMTokUsd: input * 1.25,
  };
}

function entry(
  id: string,
  displayName: string,
  pricing: ModelPricing,
  recommended = false,
): CatalogEntry {
  return {
    id,
    displayName,
    contextWindow: 1_000_000,
    maxOutputTokens: 128_000,
    supports: ALL,
    pricing: {
      inputPerMTokUsd: pricing.inputPerMTokUsd,
      outputPerMTokUsd: pricing.outputPerMTokUsd,
    },
    rates: pricing,
    ...(recommended ? { recommended } : {}),
  };
}

/**
 * Claude models QEVRITHO knows prices and capabilities for (Anthropic list prices, checked
 * 2026-12). The API's model list decides what the user's key can actually use; models missing here
 * still work but their cost can't be estimated.
 */
export const CLAUDE_CATALOG: readonly CatalogEntry[] = [
  entry('claude-opus-5-5', 'Claude Opus 5.5', rates(4, 20, 0.2), true),
  entry('claude-sonnet-5-5', 'Claude Sonnet 5.5', rates(2, 10, 0.1)),
  entry('claude-haiku-5-5', 'Claude Haiku 5.5', rates(0.1, 0.5, 0.01)),
  entry('claude-fable-5-2', 'Claude Fable 5.2', rates(8, 40, 0.2)),
];

/** The model new installations use for every role until the user picks another. */
export const DEFAULT_CLAUDE_MODEL = 'claude-opus-5-5';

export function catalogEntry(modelId: string): CatalogEntry | undefined {
  return CLAUDE_CATALOG.find((m) => m.id === modelId);
}

export function pricingFor(modelId: string): ModelPricing | undefined {
  return catalogEntry(modelId)?.rates;
}

/** Strips catalog-only fields so the result validates as a contract `ModelInfo`. */
export function toModelInfo(model: ModelInfo): ModelInfo {
  return {
    id: model.id,
    displayName: model.displayName,
    contextWindow: model.contextWindow,
    maxOutputTokens: model.maxOutputTokens,
    supports: model.supports,
    ...(model.pricing === undefined ? {} : { pricing: model.pricing }),
  };
}
