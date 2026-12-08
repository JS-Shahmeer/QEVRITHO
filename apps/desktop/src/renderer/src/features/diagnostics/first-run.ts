import type { DiagnosticsReport } from '@qevritho/contracts';

export type StepState = 'done' | 'todo' | 'problem' | 'checking';

export interface FirstRunStep {
  id: 'computer' | 'ai' | 'project' | 'run';
  title: string;
  /** What to do next, or what is done. */
  hint: string;
  state: StepState;
  to: string;
  action: string;
}

export interface FirstRunInput {
  /** Undefined while the checks run. */
  diagnostics: DiagnosticsReport | undefined;
  providers: number | undefined;
  projects: number | undefined;
  runs: number | undefined;
}

const count = (n: number | undefined, done: boolean): StepState =>
  n === undefined ? 'checking' : done ? 'done' : 'todo';

/** The Dashboard's "Get started" list (work package 17): one step per thing a first run needs. */
export function firstRunSteps(input: FirstRunInput): FirstRunStep[] {
  const failing = input.diagnostics?.checks.filter((c) => c.status === 'error') ?? [];
  const computer: StepState =
    input.diagnostics === undefined ? 'checking' : failing.length > 0 ? 'problem' : 'done';
  return [
    {
      id: 'computer',
      title: 'Check this computer',
      hint:
        computer === 'problem'
          ? `${failing.map((c) => c.title).join(', ')} needs attention.`
          : computer === 'done'
            ? 'A browser starts and data can be saved.'
            : 'Looking for a browser and checking the data folder…',
      state: computer,
      to: '/diagnostics',
      action: 'Diagnostics',
    },
    {
      id: 'ai',
      title: 'Connect Claude',
      hint: 'Add your Anthropic API key. It is stored encrypted on this computer.',
      state: count(input.providers, (input.providers ?? 0) > 0),
      to: '/models',
      action: 'AI Models',
    },
    {
      id: 'project',
      title: 'Add a website to test',
      hint: 'Create a project with the address and what the agent may do there.',
      state: count(input.projects, (input.projects ?? 0) > 0),
      to: '/projects',
      action: 'Projects',
    },
    {
      id: 'run',
      title: 'Start the first test run',
      hint: 'Pick a project and let the agent explore it.',
      state: count(input.runs, (input.runs ?? 0) > 0),
      to: '/agent',
      action: 'AI Agent',
    },
  ];
}

/** Hide the list once everything is done. */
export function firstRunComplete(steps: readonly FirstRunStep[]): boolean {
  return steps.every((s) => s.state === 'done');
}
