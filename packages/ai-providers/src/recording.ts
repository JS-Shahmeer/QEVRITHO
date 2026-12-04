import type {
  CancellationSignal,
  LLMEvent,
  LLMProvider,
  LLMRequest,
  ProviderErrorKind,
} from '@qevritho/contracts';
import { estimateCostUsdMicros } from './cost.js';

export interface LlmCallRecord {
  providerId: string;
  modelId: string;
  role: string;
  purpose: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  /** Undefined when the model's price isn't known. */
  costEstimateUsdMicros: number | undefined;
  latencyMs: number;
  status: 'ok' | 'error' | 'refused' | 'cancelled';
  errorKind?: ProviderErrorKind;
}

export type UsageSink = (record: LlmCallRecord) => void;

/**
 * Wraps a provider so every `generate` call is recorded exactly once, with tokens, estimated cost,
 * latency and outcome, however the call ends (done, error, refusal, cancellation or the consumer
 * stopping early).
 */
export function withUsageRecording(
  provider: LLMProvider,
  providerId: string,
  sink: UsageSink,
  now: () => number = Date.now,
): LLMProvider {
  return {
    kind: provider.kind,
    listModels: (signal) => provider.listModels(signal),
    test: (signal) => provider.test(signal),
    generate: (request, modelId, signal) =>
      recorded(provider, providerId, sink, now, request, modelId, signal),
  };
}

async function* recorded(
  provider: LLMProvider,
  providerId: string,
  sink: UsageSink,
  now: () => number,
  request: LLMRequest,
  modelId: string,
  signal: CancellationSignal,
): AsyncIterable<LLMEvent> {
  const startedAt = now();
  let record: Omit<LlmCallRecord, 'latencyMs'> | undefined;
  const base = { providerId, role: request.role, purpose: request.purpose };
  const zero = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  try {
    for await (const event of provider.generate(request, modelId, signal)) {
      if (event.type === 'done') {
        const served = event.servedByModel ?? modelId;
        const usage = { ...event.usage, cacheWriteTokens: event.usage.cacheWriteTokens ?? 0 };
        record = {
          ...base,
          modelId: served,
          ...usage,
          costEstimateUsdMicros: estimateCostUsdMicros(served, usage),
          status:
            event.stopReason === 'refused'
              ? 'refused'
              : event.stopReason === 'cancelled'
                ? 'cancelled'
                : 'ok',
        };
      } else if (event.type === 'error') {
        record = {
          ...base,
          modelId,
          ...zero,
          costEstimateUsdMicros: 0,
          status: event.kind === 'cancelled' ? 'cancelled' : 'error',
          errorKind: event.kind,
        };
      }
      yield event;
    }
  } finally {
    sink({
      ...(record ?? {
        ...base,
        modelId,
        ...zero,
        costEstimateUsdMicros: 0,
        status: signal.aborted ? 'cancelled' : 'error',
        errorKind: signal.aborted ? 'cancelled' : 'unknown',
      }),
      latencyMs: Math.max(0, now() - startedAt),
    });
  }
}
