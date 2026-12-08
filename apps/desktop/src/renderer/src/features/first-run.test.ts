import type { DiagnosticsReport } from '@qevritho/contracts';
import { describe, expect, it } from 'vitest';
import { firstRunComplete, firstRunSteps } from './diagnostics/first-run';

const report = (status: 'ok' | 'error'): DiagnosticsReport => ({
  checkedAt: 1,
  dataDir: '/data',
  checks: [
    { id: 'browser', status, title: 'Browser', detail: '' },
    { id: 'disk_space', status: 'warning', title: 'Disk space', detail: '' },
  ],
});

/** Work package 17: the Dashboard's first-run checklist. */
describe('first-run steps', () => {
  it('shows what is still checking, to do, or broken', () => {
    const steps = firstRunSteps({
      diagnostics: undefined,
      providers: undefined,
      projects: 0,
      runs: 0,
    });
    expect(steps.map((s) => [s.id, s.state])).toEqual([
      ['computer', 'checking'],
      ['ai', 'checking'],
      ['project', 'todo'],
      ['run', 'todo'],
    ]);
    const broken = firstRunSteps({
      diagnostics: report('error'),
      providers: 1,
      projects: 1,
      runs: 0,
    });
    expect(broken[0]).toMatchObject({ state: 'problem', hint: 'Browser needs attention.' });
    expect(firstRunComplete(broken)).toBe(false);
  });

  it('is complete once a run exists and no check fails (warnings are fine)', () => {
    const steps = firstRunSteps({ diagnostics: report('ok'), providers: 1, projects: 2, runs: 3 });
    expect(firstRunComplete(steps)).toBe(true);
  });
});
