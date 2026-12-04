import {
  EMPTY_RUN_USAGE,
  exhaustedBudgetLimit,
  type BudgetLimit,
  type RunBudget,
  type RunUsage,
} from '@qevritho/contracts';

export type BudgetExhaustion = {
  limit: BudgetLimit | 'wallClock';
  /** Plain-language message for the run timeline and report. */
  message: string;
};

const MESSAGES: Record<BudgetLimit | 'wallClock', (b: RunBudget) => string> = {
  llmCalls: (b) => `The run used its limit of ${String(b.maxLlmCalls)} AI calls.`,
  inputTokens: (b) =>
    `The run used its limit of ${b.maxInputTokens.toLocaleString('en')} AI input tokens.`,
  outputTokens: (b) =>
    `The run used its limit of ${b.maxOutputTokens.toLocaleString('en')} AI output tokens.`,
  costUsd: (b) => `The run reached its estimated AI cost limit of $${b.maxCostUsd.toFixed(2)}.`,
  pages: (b) => `The run visited its limit of ${String(b.maxPages)} pages.`,
  actions: (b) => `The run took its limit of ${String(b.maxActions)} actions.`,
  wallClock: (b) => `The run reached its time limit of ${String(b.maxWallClockMinutes)} minutes.`,
};

/**
 * Keeps a run's usage against its budget (AI_AGENT_ARCHITECTURE §7). Every limit is enforced: once
 * one is reached, `exhausted()` says which and the run must stop and report as incomplete.
 */
export class BudgetMeter {
  #usage: RunUsage;

  constructor(
    readonly budget: RunBudget,
    usage: RunUsage = EMPTY_RUN_USAGE,
    private readonly startedAt: number = Date.now(),
    private readonly now: () => number = Date.now,
  ) {
    this.#usage = { ...usage };
  }

  get usage(): RunUsage {
    return { ...this.#usage };
  }

  /** Adds to the usage. Negative or non-finite amounts are ignored. */
  charge(delta: Partial<RunUsage>): RunUsage {
    const next = { ...this.#usage };
    for (const key of Object.keys(next) as (keyof RunUsage)[]) {
      const amount = delta[key];
      if (amount !== undefined && Number.isFinite(amount) && amount > 0) next[key] += amount;
    }
    this.#usage = next;
    return this.usage;
  }

  /** The first limit reached, or undefined while the run is within budget. */
  exhausted(): BudgetExhaustion | undefined {
    const limit =
      exhaustedBudgetLimit(this.#usage, this.budget) ??
      (this.now() - this.startedAt >= this.budget.maxWallClockMinutes * 60_000
        ? 'wallClock'
        : undefined);
    return limit === undefined ? undefined : { limit, message: MESSAGES[limit](this.budget) };
  }
}
