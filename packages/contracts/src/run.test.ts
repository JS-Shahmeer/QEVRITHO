import { describe, expect, it } from 'vitest';
import {
  canTransitionRun,
  EMPTY_RUN_USAGE,
  exhaustedBudgetLimit,
  isTerminalRunState,
  RUN_TRANSITIONS,
  RunBudget,
  RunState,
} from './run.js';

describe('run lifecycle', () => {
  it('defines transitions for every state', () => {
    expect(Object.keys(RUN_TRANSITIONS).sort()).toEqual([...RunState.options].sort());
  });

  it('allows the happy path', () => {
    const path: RunState[] = [
      'queued',
      'initializing',
      'exploring',
      'planning',
      'running',
      'investigating',
      'reporting',
      'completed',
    ];
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1] as RunState;
      const to = path[i] as RunState;
      expect(canTransitionRun(from, to), `${from} -> ${to}`).toBe(true);
    }
  });

  it('allows pausing and resuming during active work', () => {
    expect(canTransitionRun('running', 'paused')).toBe(true);
    expect(canTransitionRun('paused', 'running')).toBe(true);
    expect(canTransitionRun('paused', 'cancelled')).toBe(true);
  });

  it('never leaves a terminal state', () => {
    for (const terminal of ['completed', 'failed', 'cancelled'] as const) {
      expect(isTerminalRunState(terminal)).toBe(true);
      for (const to of RunState.options) {
        expect(canTransitionRun(terminal, to)).toBe(false);
      }
    }
  });

  it('cannot skip straight from queued to running', () => {
    expect(canTransitionRun('queued', 'running')).toBe(false);
  });

  it('only reaches completed through reporting', () => {
    for (const from of RunState.options) {
      if (from !== 'reporting') expect(canTransitionRun(from, 'completed'), from).toBe(false);
    }
  });
});

describe('budgets', () => {
  const budget = RunBudget.parse({});

  it('has safe defaults', () => {
    expect(budget.maxCostUsd).toBe(10);
    expect(budget.maxWallClockMinutes).toBe(45);
  });

  it('reports nothing exhausted for an empty run', () => {
    expect(exhaustedBudgetLimit(EMPTY_RUN_USAGE, budget)).toBeUndefined();
  });

  it('reports the first exhausted limit', () => {
    expect(exhaustedBudgetLimit({ ...EMPTY_RUN_USAGE, costUsd: 10 }, budget)).toBe('costUsd');
    expect(exhaustedBudgetLimit({ ...EMPTY_RUN_USAGE, pages: 60 }, budget)).toBe('pages');
  });

  it('rejects absurd budgets', () => {
    expect(RunBudget.safeParse({ maxCostUsd: 5000 }).success).toBe(false);
    expect(RunBudget.safeParse({ maxPages: 0 }).success).toBe(false);
  });
});
