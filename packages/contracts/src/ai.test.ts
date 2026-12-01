import { describe, expect, it } from 'vitest';
import { modelSupportsRole, type ModelInfo } from './ai.js';

const full: ModelInfo = {
  id: 'model-a',
  displayName: 'Model A',
  contextWindow: 1_000_000,
  maxOutputTokens: 128_000,
  supports: { tools: true, vision: true, structuredOutput: true, promptCaching: true },
};

describe('modelSupportsRole', () => {
  it('accepts a fully capable model for every role', () => {
    for (const role of ['default', 'explorer', 'planner', 'investigator', 'reporter'] as const) {
      expect(modelSupportsRole(full, role)).toBe(true);
    }
  });

  it('rejects a model without tool calling for the explorer role', () => {
    const noTools = { ...full, supports: { ...full.supports, tools: false } };
    expect(modelSupportsRole(noTools, 'explorer')).toBe(false);
    expect(modelSupportsRole(noTools, 'planner')).toBe(true);
  });

  it('lets any model write reports', () => {
    const basic = {
      ...full,
      supports: { tools: false, vision: false, structuredOutput: false, promptCaching: false },
    };
    expect(modelSupportsRole(basic, 'reporter')).toBe(true);
  });
});
