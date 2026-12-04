import { z } from 'zod';
import { Id, Timestamp } from './common.js';

/** Provider kinds. Phase 1 implements only `anthropic` (ADR-007). */
export const ProviderKind = z.enum(['anthropic', 'openai', 'gemini', 'local']);
export type ProviderKind = z.infer<typeof ProviderKind>;

/** Roles the agent asks for; a router maps each role to a provider + model. */
export const AgentRole = z.enum([
  'default',
  'explorer',
  'planner',
  'executor_healer',
  'investigator',
  'reporter',
  'code',
]);
export type AgentRole = z.infer<typeof AgentRole>;

export const Effort = z.enum(['low', 'medium', 'high']);
export type Effort = z.infer<typeof Effort>;

/** What the user allows to be sent to this provider (SECURITY_ARCHITECTURE §4.4). */
export const ProviderDataPolicy = z.object({
  allowScreenshots: z.boolean().default(true),
  allowPageText: z.boolean().default(true),
  allowSourceCode: z.boolean().default(false),
});
export type ProviderDataPolicy = z.infer<typeof ProviderDataPolicy>;

export const AiProvider = z.object({
  id: Id,
  kind: ProviderKind,
  displayName: z.string().min(1).max(80),
  baseUrl: z.url().optional(),
  /** Whether an API key is stored. The key itself never leaves the main process. */
  hasSecret: z.boolean(),
  enabled: z.boolean(),
  dataPolicy: ProviderDataPolicy,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type AiProvider = z.infer<typeof AiProvider>;

export const ModelCapabilities = z.object({
  tools: z.boolean(),
  vision: z.boolean(),
  structuredOutput: z.boolean(),
  promptCaching: z.boolean(),
});
export type ModelCapabilities = z.infer<typeof ModelCapabilities>;

export const ModelInfo = z.object({
  id: z.string().min(1),
  displayName: z.string().min(1),
  contextWindow: z.number().int().positive(),
  maxOutputTokens: z.number().int().positive(),
  supports: ModelCapabilities,
  pricing: z
    .object({
      inputPerMTokUsd: z.number().nonnegative(),
      outputPerMTokUsd: z.number().nonnegative(),
    })
    .optional(),
});
export type ModelInfo = z.infer<typeof ModelInfo>;

/** Spend recorded in `llm_calls`. Costs are estimates in millionths of a US dollar. */
export const UsageTotals = z.object({
  calls: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  cacheWriteTokens: z.number().int().nonnegative(),
  costUsdMicros: z.number().int().nonnegative(),
});
export type UsageTotals = z.infer<typeof UsageTotals>;

export const LlmCallSummary = z.object({
  id: z.string(),
  modelId: z.string(),
  role: z.string(),
  purpose: z.string(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsdMicros: z.number().int().nonnegative(),
  latencyMs: z.number().int().nonnegative(),
  status: z.enum(['ok', 'error', 'refused', 'cancelled']),
  errorKind: z.string().nullable(),
  createdAt: z.number().int(),
});
export type LlmCallSummary = z.infer<typeof LlmCallSummary>;

export const UsageReport = z.object({
  allTime: UsageTotals,
  last30Days: UsageTotals,
  byModel: z.array(UsageTotals.extend({ modelId: z.string() })),
  recent: z.array(LlmCallSummary),
});
export type UsageReport = z.infer<typeof UsageReport>;

/** Capabilities each role requires. A model lacking them cannot be assigned to that role. */
export const ROLE_REQUIREMENTS: Readonly<Record<AgentRole, Partial<ModelCapabilities>>> = {
  default: { tools: true, structuredOutput: true },
  explorer: { tools: true, structuredOutput: true },
  planner: { structuredOutput: true },
  executor_healer: { structuredOutput: true },
  investigator: { structuredOutput: true },
  reporter: {},
  code: { structuredOutput: true },
};

export function modelSupportsRole(model: ModelInfo, role: AgentRole): boolean {
  const required = ROLE_REQUIREMENTS[role];
  return (Object.keys(required) as (keyof ModelCapabilities)[]).every(
    (capability) => required[capability] !== true || model.supports[capability],
  );
}

export const ModelAssignment = z.object({
  role: AgentRole,
  providerId: Id,
  modelId: z.string().min(1),
  effort: Effort.optional(),
  maxOutputTokens: z.number().int().positive().optional(),
});
export type ModelAssignment = z.infer<typeof ModelAssignment>;

export const ProviderErrorKind = z.enum([
  'authentication',
  'permission',
  'rate_limited',
  'overloaded',
  'timeout',
  'network',
  'invalid_request',
  'refused',
  'context_too_long',
  'cancelled',
  'unknown',
]);
export type ProviderErrorKind = z.infer<typeof ProviderErrorKind>;

export const RETRYABLE_PROVIDER_ERRORS: readonly ProviderErrorKind[] = [
  'rate_limited',
  'overloaded',
  'timeout',
  'network',
];

export const ProviderHealth = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    latencyMs: z.number().nonnegative(),
    models: z.array(ModelInfo),
  }),
  z.object({ ok: z.literal(false), errorKind: ProviderErrorKind, message: z.string() }),
]);
export type ProviderHealth = z.infer<typeof ProviderHealth>;

// ---- Normalized LLM request/response model (provider adapters translate to and from this) ----

export type NormalizedContent =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: 'image/png' | 'image/jpeg' | 'image/webp'; base64: string }
  /** Untrusted, site-derived content. Adapters must wrap it in clearly labelled delimiters. */
  | { type: 'untrusted'; source: string; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolCallId: string; content: string; isError: boolean };

export interface NormalizedMessage {
  role: 'user' | 'assistant';
  content: NormalizedContent[];
  /**
   * The provider's own record of an assistant turn (from `done.providerContent`). When present the
   * adapter replays it unchanged instead of `content`, which keeps reasoning and fallback markers
   * the provider needs to see again. Opaque outside the adapter that produced it.
   */
  providerContent?: unknown;
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the tool input. */
  inputSchema: Record<string, unknown>;
}

export interface LLMRequest {
  role: AgentRole;
  purpose: string;
  system: string;
  messages: NormalizedMessage[];
  tools?: ToolSpec[];
  /** JSON Schema for a structured final answer. */
  responseSchema?: Record<string, unknown>;
  effort?: Effort;
  maxOutputTokens: number;
}

export type LLMStopReason = 'end' | 'tool_use' | 'max_tokens' | 'refused' | 'cancelled';

export type LLMEvent =
  | { type: 'text_delta'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | {
      type: 'done';
      stopReason: LLMStopReason;
      usage: {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens: number;
        /** Tokens written to the prompt cache (billed above the normal input rate). */
        cacheWriteTokens?: number;
      };
      structured?: unknown;
      /** The model that actually answered, when a fallback model took over after a refusal. */
      servedByModel?: string;
      /** Opaque provider record of this turn; store it on the assistant message to replay it. */
      providerContent?: unknown;
    }
  | { type: 'error'; kind: ProviderErrorKind; message: string; retryable: boolean };

/**
 * Structural subset of the standard AbortSignal, so this package needs no DOM or Node typings.
 * A real `AbortSignal` satisfies it.
 */
export interface CancellationSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}

export interface LLMProvider {
  readonly kind: ProviderKind;
  listModels(signal: CancellationSignal): Promise<ModelInfo[]>;
  test(signal: CancellationSignal): Promise<ProviderHealth>;
  generate(
    request: LLMRequest,
    modelId: string,
    signal: CancellationSignal,
  ): AsyncIterable<LLMEvent>;
}
