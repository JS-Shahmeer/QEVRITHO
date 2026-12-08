import type { Finding, TestResultRecord } from '@qevritho/contracts';
import { describe, expect, it } from 'vitest';
import { filterFindings } from './findings/labels';
import { latestResults, STAGES, stageIndex } from './runs/progress';

/** Work package 14: the pure logic behind the live run screen and the findings list. */
describe('run progress', () => {
  it('maps every state to a stage, finished runs to the last', () => {
    expect(STAGES[stageIndex('exploring')]?.label).toBe('Explore');
    expect(STAGES[stageIndex('awaiting_approval')]?.label).toBe('Plan');
    expect(stageIndex('cancelled')).toBe(STAGES.length - 1);
    expect(stageIndex('queued')).toBe(0);
  });

  it('shows a paused run in the stage it paused in', () => {
    expect(STAGES[stageIndex('paused', 'execute')]?.label).toBe('Test');
    expect(STAGES[stageIndex('paused', 'investigate')]?.label).toBe('Check again');
    expect(STAGES[stageIndex('paused')]?.label).toBe('Explore');
  });

  it('keeps the latest attempt of each scenario', () => {
    const result = (scenarioId: string, attempt: number) =>
      ({ id: `${scenarioId}-${String(attempt)}`, scenarioId, attempt }) as TestResultRecord;
    const latest = latestResults([result('a', 1), result('a', 2), result('b', 1)]);
    expect(latest.get('a')?.attempt).toBe(2);
    expect(latest.get('b')?.attempt).toBe(1);
  });
});

describe('findings filter', () => {
  const finding = (id: string, status: Finding['status']) => ({ id, status }) as Finding;
  const all = [finding('1', 'open'), finding('2', 'triaged'), finding('3', 'fixed')];

  it('shows open and triaged findings by default, or one status, or all', () => {
    expect(filterFindings(all, 'unresolved').map((f) => f.id)).toEqual(['1', '2']);
    expect(filterFindings(all, 'fixed').map((f) => f.id)).toEqual(['3']);
    expect(filterFindings(all, 'all')).toHaveLength(3);
  });
});
