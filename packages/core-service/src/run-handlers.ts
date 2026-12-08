import {
  AgentRepository,
  FindingsRepository,
  ProjectsRepository,
  RunsRepository,
  type Db,
} from '@qevritho/database';
import { QevError } from '@qevritho/shared';
import type { CoreHandlers } from './handler-types.js';
import type { RunManager } from './run-manager.js';
import type { InternalHandlers } from './vault-handlers.js';

/**
 * Run control (work package 13). Starting and resuming need secrets that only main can decrypt, so
 * main calls the internal `runs.begin` / `runs.resume`; the renderer's `runs.start` never reaches
 * here directly. Pause and stop need no secrets.
 */
export function createRunHandlers(options: { db: Db; now: () => number; manager: RunManager }): {
  handlers: CoreHandlers;
  internal: Pick<InternalHandlers, 'runs.secretsFor' | 'runs.begin' | 'runs.resume'>;
} {
  const { manager } = options;
  const findings = new FindingsRepository(options.db, options.now);
  const projects = new ProjectsRepository(options.db, options.now);
  const runs = new RunsRepository(options.db, options.now);
  const agent = new AgentRepository(options.db, options.now);

  const handlers: CoreHandlers = {
    'runs.start': ({ projectId, environmentId }) => {
      // The scope gate answers first, so a direct call still learns why it may not run.
      projects.requireRunnable(projectId, environmentId);
      return Promise.reject(new QevError('validation', 'Runs are started through the app window.'));
    },
    'runs.control': async ({ runId, action }) => {
      switch (action) {
        case 'pause':
          return manager.pause(runId);
        case 'stop':
          return manager.stop(runId);
        case 'resume':
          if (!manager.isLive(runId)) {
            throw new QevError('validation', 'Runs are resumed through the app window.');
          }
          return manager.resume(runId, {});
      }
    },
    'runs.recent': ({ limit }) => Promise.resolve(runs.recent(limit)),
    'runs.timeline': ({ runId, afterSeq }) => {
      runs.get(runId);
      return Promise.resolve(agent.listActions(runId, afterSeq));
    },
    'runs.plan': ({ runId }) => {
      runs.get(runId);
      return Promise.resolve(agent.planOf(runId) ?? null);
    },
    'runs.results': ({ runId }) => {
      runs.get(runId);
      return Promise.resolve(agent.listResults(runId));
    },
    'findings.get': ({ findingId }) => Promise.resolve(findings.get(findingId)),
    'findings.list': ({ projectId, runId }) => Promise.resolve(findings.list(projectId, runId)),
    'findings.setStatus': ({ findingId, status }) =>
      Promise.resolve(findings.setStatus(findingId, status)),
  };

  const internal: Pick<InternalHandlers, 'runs.secretsFor' | 'runs.begin' | 'runs.resume'> = {
    'runs.secretsFor': ({ environmentId }) => Promise.resolve(manager.secretsFor(environmentId)),
    'runs.begin': ({ input, secrets }) => Promise.resolve(manager.begin(input, secrets)),
    'runs.resume': ({ runId, secrets }) => Promise.resolve(manager.resume(runId, secrets)),
  };

  return { handlers, internal };
}
