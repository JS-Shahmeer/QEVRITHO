import type { LLMEvent, LLMProvider, ModelAssignment } from '@qevritho/contracts';
import { describe, expect, it } from 'vitest';
import { CLAUDE_CATALOG, DEFAULT_CLAUDE_MODEL, pricingFor, toModelInfo } from './catalog.js';
import { estimateCostUsdMicros } from './cost.js';
import { withUsageRecording, type LlmCallRecord } from './recording.js';
import { NoModelAssignedError, routeRole } from './router.js';

const PROVIDER = '01J00000000000000000000001';
const opus = toModelInfoOf(0);
const never = {
  aborted: false,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};

describe('catalog and cost', () => {
  it('recommends Opus 5.5 and prices cache writes at 1.25x input', () => {
    expect(DEFAULT_CLAUDE_MODEL).toBe('claude-opus-5-5');
    expect(CLAUDE_CATALOG[0]?.recommended).toBe(true);
    expect(pricingFor('claude-opus-5-5')).toEqual({
      inputPerMTokUsd: 4,
      outputPerMTokUsd: 20,
      cacheReadPerMTokUsd: 0.2,
      cacheWritePerMTokUsd: 5,
    });
    expect(opus).not.toHaveProperty('rates');
  });

  it('estimates cost in micro-dollars, or undefined for unknown models', () => {
    // 1M input at $4 + 100k output at $20 + 1M cache reads at $0.20 + 10k cache writes at $5.
    expect(
      estimateCostUsdMicros('claude-opus-5-5', {
        inputTokens: 1_000_000,
        outputTokens: 100_000,
        cacheReadTokens: 1_000_000,
        cacheWriteTokens: 10_000,
      }),
    ).toBe(4_000_000 + 2_000_000 + 200_000 + 50_000);
    expect(
      estimateCostUsdMicros('mystery', { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0 }),
    ).toBeUndefined();
  });
});

describe('routeRole', () => {
  const assignments: ModelAssignment[] = [
    { role: 'default', providerId: PROVIDER, modelId: 'claude-opus-5-5' },
    { role: 'reporter', providerId: PROVIDER, modelId: 'claude-haiku-5-5', effort: 'low' },
  ];

  it('uses the role assignment, else the default one', () => {
    expect(routeRole('reporter', assignments)).toEqual({
      providerId: PROVIDER,
      modelId: 'claude-haiku-5-5',
      effort: 'low',
      via: 'reporter',
    });
    expect(routeRole('planner', assignments)).toMatchObject({
      modelId: 'claude-opus-5-5',
      via: 'default',
    });
    expect(() => routeRole('planner', [])).toThrow(NoModelAssignedError);
  });

  it('refuses a model that lacks what the role needs', () => {
    const weak = { ...opus, id: 'weak' };
    weak.supports = { ...weak.supports, structuredOutput: false };
    expect(() =>
      routeRole('planner', [{ role: 'planner', providerId: PROVIDER, modelId: 'weak' }], [weak]),
    ).toThrow(/can't be used/);
  });
});

describe('withUsageRecording', () => {
  function fake(events: LLMEvent[], failAfter?: number): LLMProvider {
    return {
      kind: 'anthropic',
      listModels: () => Promise.resolve([]),
      test: () => Promise.resolve({ ok: true, latencyMs: 1, models: [] }),
      async *generate() {
        await Promise.resolve();
        let i = 0;
        for (const e of events) {
          if (failAfter === i++) throw new Error('boom');
          yield e;
        }
      },
    };
  }
  const req = {
    role: 'explorer' as const,
    purpose: 'explore',
    system: 's',
    messages: [],
    maxOutputTokens: 10,
  };

  async function run(provider: LLMProvider, stopEarly = false) {
    const records: LlmCallRecord[] = [];
    let clock = 0;
    const wrapped = withUsageRecording(
      provider,
      PROVIDER,
      (r) => records.push(r),
      () => (clock += 250),
    );
    try {
      for await (const e of wrapped.generate(req, 'claude-opus-5-5', never)) {
        if (stopEarly && e.type === 'text_delta') break;
      }
    } catch {
      // recorded below
    }
    return records;
  }

  it('records one call with tokens, cost and the model that served it', async () => {
    const records = await run(
      fake([
        { type: 'text_delta', text: 'hi' },
        {
          type: 'done',
          stopReason: 'end',
          usage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 },
          servedByModel: 'claude-sonnet-5-5',
        },
      ]),
    );
    expect(records).toEqual([
      expect.objectContaining({
        providerId: PROVIDER,
        modelId: 'claude-sonnet-5-5',
        role: 'explorer',
        purpose: 'explore',
        inputTokens: 1000,
        outputTokens: 100,
        costEstimateUsdMicros: 2000 + 1000,
        latencyMs: 250,
        status: 'ok',
      }),
    ]);
  });

  it('records errors, refusals and abandoned calls exactly once', async () => {
    const error = await run(
      fake([{ type: 'error', kind: 'rate_limited', message: 'x', retryable: true }]),
    );
    expect(error).toEqual([
      expect.objectContaining({ status: 'error', errorKind: 'rate_limited' }),
    ]);

    const refused = await run(
      fake([
        {
          type: 'done',
          stopReason: 'refused',
          usage: { inputTokens: 5, outputTokens: 0, cacheReadTokens: 0 },
        },
      ]),
    );
    expect(refused).toEqual([expect.objectContaining({ status: 'refused', inputTokens: 5 })]);

    const thrown = await run(fake([{ type: 'text_delta', text: 'a' }], 1));
    expect(thrown).toEqual([expect.objectContaining({ status: 'error', errorKind: 'unknown' })]);

    const abandoned = await run(fake([{ type: 'text_delta', text: 'a' }]), true);
    expect(abandoned).toHaveLength(1);
  });
});

function toModelInfoOf(index: number) {
  const entry = CLAUDE_CATALOG[index];
  if (entry === undefined) throw new Error('catalog is empty');
  return toModelInfo(entry);
}
