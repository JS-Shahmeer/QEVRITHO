import {
  ProjectsRepository,
  SecretsRepository,
  AuditRepository,
  type Db,
} from '@qevritho/database';
import { QevError, type QevLogger } from '@qevritho/shared';
import { rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import type { CoreHandlers } from './handler-types.js';
import type { InternalHandlers } from './vault-handlers.js';

export interface ProjectHandlerOptions {
  db: Db;
  now: () => number;
  logger: QevLogger;
  /** App data folder; project folders live under `<dataDir>/projects/<id>`. Absent in tests. */
  dataDir: string | undefined;
}

/**
 * Projects, environments, scope and test logins (work package 8). Every change is audited with
 * metadata only. `runs.start` is gated here on the scope attestation even though runs themselves
 * arrive in work package 13, so the rule exists before anything can bypass it.
 */
export function createProjectHandlers(options: ProjectHandlerOptions): {
  handlers: CoreHandlers;
  internal: Pick<InternalHandlers, 'credentials.link'>;
} {
  const { db, now, logger, dataDir } = options;
  const repo = new ProjectsRepository(db, now);
  const vault = new SecretsRepository(db, now);
  const audit = new AuditRepository(db, undefined, now);
  const record = (action: string, targetType: string, targetId: string, details = {}) => {
    audit.append({ actor: 'user', action, targetType, targetId, details });
  };
  const revokeAll = (secretIds: readonly string[]) => {
    for (const id of secretIds) {
      try {
        vault.revoke(id);
      } catch (error) {
        // Already gone (e.g. revoked from Settings): nothing left to wipe.
        if (!(error instanceof QevError && error.kind === 'not_found')) throw error;
      }
    }
  };

  const handlers: CoreHandlers = {
    'projects.list': () => Promise.resolve(repo.list()),
    'projects.get': ({ projectId }) => Promise.resolve(repo.get(projectId)),
    'projects.create': (input) => {
      const created = repo.create(input);
      record('project.created', 'project', created.project.id, {
        name: created.project.name,
        baseUrl: created.environment.baseUrl,
      });
      return Promise.resolve(created);
    },
    'projects.update': (input) => {
      const project = repo.update(input);
      record('project.updated', 'project', project.id, { fields: Object.keys(input) });
      return Promise.resolve(project);
    },
    'projects.delete': ({ projectId, confirmName }) => {
      const { dataDir: relative, name } = repo.delete(projectId, confirmName);
      record('project.deleted', 'project', projectId, { name });
      if (dataDir !== undefined) removeProjectFolder(dataDir, relative, logger);
      return Promise.resolve({ deleted: true as const });
    },

    'environments.create': (input) => {
      const env = repo.addEnvironment(input);
      record('environment.created', 'environment', env.id, { baseUrl: env.baseUrl });
      return Promise.resolve(env);
    },
    'environments.update': (input) => {
      const env = repo.updateEnvironment(input);
      record('environment.updated', 'environment', env.id, { fields: Object.keys(input) });
      return Promise.resolve(env);
    },
    'environments.delete': ({ environmentId, confirmName }) => {
      repo.deleteEnvironment(environmentId, confirmName);
      record('environment.deleted', 'environment', environmentId);
      return Promise.resolve({ deleted: true as const });
    },

    'scope.get': ({ environmentId }) => Promise.resolve(repo.getScope(environmentId)),
    'scope.attest': (input) => {
      const scope = repo.attestScope(input);
      record('scope.attested', 'environment', input.environmentId, {
        allowedOrigins: scope.allowedOrigins,
        excludedPaths: scope.excludedPaths,
      });
      return Promise.resolve(scope);
    },

    'credentials.delete': ({ credentialId }) => {
      revokeAll(repo.deleteCredential(credentialId));
      record('credential.deleted', 'credential', credentialId);
      return Promise.resolve({ deleted: true as const });
    },

    'runs.start': ({ projectId, environmentId }) => {
      repo.requireRunnable(projectId, environmentId);
      return Promise.reject(
        new QevError('unavailable', 'Not implemented yet (planned in work package 13).'),
      );
    },
  };

  const internal: Pick<InternalHandlers, 'credentials.link'> = {
    'credentials.link': (input) => {
      const { credential, replacedSecretIds } = repo.linkCredential(input);
      revokeAll(replacedSecretIds);
      record('credential.saved', 'credential', credential.id, {
        environmentId: credential.environmentId,
        label: credential.label,
      });
      return Promise.resolve(credential);
    },
  };

  return { handlers, internal };
}

/** Deletes `<dataDir>/projects/<id>`, refusing anything that would resolve outside `projects/`. */
function removeProjectFolder(dataDir: string, relative: string, logger: QevLogger): void {
  const root = resolve(dataDir, 'projects');
  const target = resolve(dataDir, relative);
  if (!target.startsWith(root + sep)) {
    logger.error({ relative }, 'core: refused to delete a project folder outside projects/');
    return;
  }
  rmSync(join(target), { recursive: true, force: true });
}
