import type { AgentActionRecord, RunState, TestResultRecord } from '@qevritho/contracts';

export const STAGES: readonly { label: string; states: readonly RunState[] }[] = [
  { label: 'Start', states: ['queued', 'initializing'] },
  { label: 'Explore', states: ['exploring'] },
  { label: 'Plan', states: ['planning', 'awaiting_approval'] },
  { label: 'Test', states: ['running'] },
  { label: 'Check again', states: ['investigating'] },
  { label: 'Report', states: ['reporting'] },
  { label: 'Done', states: ['completed', 'failed', 'cancelled'] },
];

/** Which stage a run is in. A paused run shows the stage it paused in (from its last action). */
export function stageIndex(state: RunState, lastPhase?: AgentActionRecord['phase']): number {
  if (state === 'paused') {
    if (lastPhase === 'investigate') return 4;
    if (lastPhase === 'execute' || lastPhase === 'heal') return 3;
    return 1;
  }
  return STAGES.findIndex((s) => s.states.includes(state));
}

/** The latest attempt of each scenario. */
export function latestResults(results: readonly TestResultRecord[]): Map<string, TestResultRecord> {
  const byScenario = new Map<string, TestResultRecord>();
  for (const r of results) {
    const seen = byScenario.get(r.scenarioId);
    if (seen === undefined || r.attempt > seen.attempt) byScenario.set(r.scenarioId, r);
  }
  return byScenario;
}
