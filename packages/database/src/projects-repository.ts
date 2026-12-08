import {
  AUTHORIZATION_STATEMENT,
  type CredentialSummary,
  type Environment,
  type EnvironmentAddInput,
  type EnvironmentDetail,
  type EnvironmentUpdateInput,
  type Project,
  type ProjectCreateInput,
  type ProjectSummary,
  type ProjectUpdateInput,
  type ScopeAttestationInput,
  type SafetyPermissionsInput,
  type TargetScope,
} from '@qevritho/contracts';
import { newId, QevError } from '@qevritho/shared';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from './database.js';
import { environmentCredentials, environments, projects, secrets, targetScopes } from './schema.js';

type ProjectRow = typeof projects.$inferSelect;
type EnvironmentRow = typeof environments.$inferSelect;
type ScopeRow = typeof targetScopes.$inferSelect;

/** The origin (`scheme://host[:port]`) of a URL, as scope rules compare them. */
export function originOf(url: string): string {
  return new URL(url).origin;
}

/**
 * Projects, their environments, target scope and test-login references (DATABASE_SCHEMA §2.2).
 * Every query is keyed by project or environment id, so one project's data never shows up in
 * another's. Deleting a project cascades to everything it owns, including its vault secrets.
 */
export class ProjectsRepository {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  // Projects ----------------------------------------------------------------------------------

  list(): ProjectSummary[] {
    const rows = this.db
      .select()
      .from(projects)
      .where(isNull(projects.archivedAt))
      .orderBy(asc(projects.name))
      .all();
    if (rows.length === 0) return [];
    const envs = this.db
      .select({
        projectId: environments.projectId,
        attested: targetScopes.authorizationAttested,
      })
      .from(environments)
      .leftJoin(targetScopes, eq(targetScopes.environmentId, environments.id))
      .where(
        inArray(
          environments.projectId,
          rows.map((r) => r.id),
        ),
      )
      .all();
    return rows.map((row) => {
      const own = envs.filter((e) => e.projectId === row.id);
      return {
        ...toProject(row),
        environmentCount: own.length,
        authorizedEnvironmentCount: own.filter((e) => e.attested === true).length,
      };
    });
  }

  get(projectId: string): { project: Project; environments: EnvironmentDetail[] } {
    const row = this.projectRow(projectId);
    const envRows = this.db
      .select()
      .from(environments)
      .where(eq(environments.projectId, projectId))
      .orderBy(asc(environments.createdAt))
      .all();
    return {
      project: toProject(row),
      environments: envRows.map((env) => ({
        ...toEnvironment(env),
        scope: this.getScope(env.id),
        credentials: this.listCredentials(env.id),
      })),
    };
  }

  create(input: ProjectCreateInput): { project: Project; environment: Environment } {
    const at = this.now();
    const id = newId();
    const envId = newId();
    return this.db.transaction((tx) => {
      tx.insert(projects)
        .values({
          id,
          name: input.name,
          description: input.description ?? null,
          projectType: input.projectType,
          platformProfile: input.platformProfile,
          // Relative to the app data folder; evidence and reports for this project live under it.
          dataDir: `projects/${id}`,
          createdAt: at,
          updatedAt: at,
        })
        .run();
      tx.insert(environments)
        .values({
          id: envId,
          projectId: id,
          name: input.environment.name,
          kind: input.environment.kind,
          baseUrl: input.environment.baseUrl,
          isProduction: input.environment.kind === 'production',
          createdAt: at,
          updatedAt: at,
        })
        .run();
      return {
        project: toProject(tx.select().from(projects).where(eq(projects.id, id)).get()),
        environment: toEnvironment(
          tx.select().from(environments).where(eq(environments.id, envId)).get(),
        ),
      };
    });
  }

  update(input: ProjectUpdateInput): Project {
    this.projectRow(input.projectId);
    const { projectId, ...changes } = input;
    this.db
      .update(projects)
      .set({ ...changes, updatedAt: this.now() })
      .where(eq(projects.id, projectId))
      .run();
    return toProject(this.projectRow(projectId));
  }

  /**
   * Deletes a project and everything it owns. The caller must repeat the project's name, so a
   * stray click or a confused request can't wipe a project. Returns its data folder (relative).
   */
  delete(projectId: string, confirmName: string): { dataDir: string; name: string } {
    const row = this.projectRow(projectId);
    if (confirmName.trim() !== row.name) {
      throw new QevError('validation', 'Type the project name exactly to confirm deletion.');
    }
    this.db.delete(projects).where(eq(projects.id, projectId)).run();
    return { dataDir: row.dataDir, name: row.name };
  }

  // Environments ------------------------------------------------------------------------------

  addEnvironment(input: EnvironmentAddInput): Environment {
    this.projectRow(input.projectId);
    const at = this.now();
    const id = newId();
    this.uniqueName(() =>
      this.db
        .insert(environments)
        .values({
          id,
          projectId: input.projectId,
          name: input.name,
          kind: input.kind,
          baseUrl: input.baseUrl,
          isProduction: input.kind === 'production',
          createdAt: at,
          updatedAt: at,
        })
        .run(),
    );
    return toEnvironment(this.environmentRow(id));
  }

  /**
   * Changing the base URL to an origin the scope doesn't cover withdraws the authorization: the
   * user attested a specific site, not whatever the environment points at later.
   */
  updateEnvironment(input: EnvironmentUpdateInput): Environment {
    const env = this.environmentRow(input.environmentId);
    const at = this.now();
    this.db.transaction((tx) => {
      const { environmentId, ...changes } = input;
      this.uniqueName(() =>
        tx
          .update(environments)
          .set({
            ...changes,
            ...(changes.kind === undefined ? {} : { isProduction: changes.kind === 'production' }),
            updatedAt: at,
          })
          .where(eq(environments.id, environmentId))
          .run(),
      );
      if (changes.baseUrl !== undefined && originOf(changes.baseUrl) !== originOf(env.baseUrl)) {
        const scope = tx
          .select()
          .from(targetScopes)
          .where(eq(targetScopes.environmentId, environmentId))
          .get();
        if (
          scope !== undefined &&
          !parseList(scope.allowedOriginsJson).includes(originOf(changes.baseUrl))
        ) {
          tx.update(targetScopes)
            .set({ authorizationAttested: false, attestedAt: null, updatedAt: at })
            .where(eq(targetScopes.id, scope.id))
            .run();
        }
      }
    });
    return toEnvironment(this.environmentRow(input.environmentId));
  }

  deleteEnvironment(environmentId: string, confirmName: string): void {
    const env = this.environmentRow(environmentId);
    if (confirmName.trim() !== env.name) {
      throw new QevError('validation', 'Type the environment name exactly to confirm deletion.');
    }
    const siblings = this.db
      .select({ id: environments.id })
      .from(environments)
      .where(eq(environments.projectId, env.projectId))
      .all();
    if (siblings.length <= 1) {
      throw new QevError(
        'conflict',
        'A project needs at least one environment. Delete the project instead.',
      );
    }
    this.db.delete(environments).where(eq(environments.id, environmentId)).run();
  }

  // Scope -------------------------------------------------------------------------------------

  getScope(environmentId: string): TargetScope | null {
    this.environmentRow(environmentId);
    const row = this.db
      .select()
      .from(targetScopes)
      .where(eq(targetScopes.environmentId, environmentId))
      .get();
    return row === undefined ? null : toScope(row);
  }

  /** Records the allowlist and the user's authorization statement for an environment. */
  attestScope(input: ScopeAttestationInput): TargetScope {
    const env = this.environmentRow(input.environmentId);
    const allowed = [...new Set(input.allowedOrigins.map((o) => originOf(o)))];
    if (!allowed.includes(originOf(env.baseUrl))) {
      throw new QevError(
        'validation',
        `The allowed sites must include the environment's own address (${originOf(env.baseUrl)}).`,
      );
    }
    const excluded = [
      ...new Set(input.excludedPaths.map((p) => p.trim()).filter((p) => p !== '/')),
    ];
    const at = this.now();
    const values = {
      allowedOriginsJson: JSON.stringify(allowed),
      excludedPathsJson: JSON.stringify(excluded),
      authorizationAttested: true,
      attestedAt: at,
      attestationText: AUTHORIZATION_STATEMENT,
      updatedAt: at,
    };
    this.db
      .insert(targetScopes)
      .values({ id: newId(), environmentId: input.environmentId, ...values })
      .onConflictDoUpdate({ target: targetScopes.environmentId, set: values })
      .run();
    const scope = this.getScope(input.environmentId);
    if (scope === null) throw new QevError('internal', 'Scope was not saved.');
    return scope;
  }

  /** Sets the environment's safety switches. The scope must have been confirmed first. */
  setPermissions(input: SafetyPermissionsInput): TargetScope {
    this.environmentRow(input.environmentId);
    const [row] = this.db
      .update(targetScopes)
      .set({
        allowStateChanging: input.allowStateChanging,
        allowSensitive: input.allowSensitive,
        allowDestructive: input.allowDestructive,
        updatedAt: this.now(),
      })
      .where(eq(targetScopes.environmentId, input.environmentId))
      .returning()
      .all();
    if (row === undefined) {
      throw new QevError(
        'validation',
        'Confirm the testing scope before changing safety settings.',
      );
    }
    return toScope(row);
  }

  /**
   * The gate every run passes (WP8 "cannot start a run without attestation"): the environment must
   * belong to the project and its scope must be attested.
   */
  requireRunnable(projectId: string, environmentId: string): TargetScope {
    const env = this.environmentRow(environmentId);
    if (env.projectId !== projectId) {
      throw new QevError('not_found', 'That environment does not belong to this project.');
    }
    const scope = this.getScope(environmentId);
    if (scope?.authorizationAttested !== true) {
      throw new QevError(
        'permission_denied',
        `Confirm you're authorized to test "${env.name}" and set its allowed sites before starting a run.`,
      );
    }
    return scope;
  }

  // Test logins -------------------------------------------------------------------------------

  listCredentials(environmentId: string): CredentialSummary[] {
    const rows = this.db
      .select()
      .from(environmentCredentials)
      .where(eq(environmentCredentials.environmentId, environmentId))
      .orderBy(asc(environmentCredentials.label))
      .all();
    const ids = rows.flatMap((r) =>
      [r.usernameSecretId, r.passwordSecretId].filter((v): v is string => v !== null),
    );
    const active = new Set(
      ids.length === 0
        ? []
        : this.db
            .select({ id: secrets.id })
            .from(secrets)
            .where(and(inArray(secrets.id, ids), isNull(secrets.revokedAt)))
            .all()
            .map((s) => s.id),
    );
    return rows.map((r) => ({
      id: r.id,
      environmentId: r.environmentId,
      label: r.label,
      usable:
        r.usernameSecretId !== null &&
        r.passwordSecretId !== null &&
        active.has(r.usernameSecretId) &&
        active.has(r.passwordSecretId),
      createdAt: r.createdAt,
    }));
  }

  /** The vault secrets of the first usable test login, for main to decrypt when a run starts. */
  loginSecretsOf(
    environmentId: string,
  ): { usernameSecretId: string; passwordSecretId: string } | null {
    const usable = this.listCredentials(environmentId).find((c) => c.usable);
    if (usable === undefined) return null;
    const row = this.db
      .select()
      .from(environmentCredentials)
      .where(eq(environmentCredentials.id, usable.id))
      .get();
    if (row?.usernameSecretId == null || row.passwordSecretId == null) return null;
    return { usernameSecretId: row.usernameSecretId, passwordSecretId: row.passwordSecretId };
  }

  /**
   * Saves a test login that points at two vault secrets. A login with the same label in the same
   * environment is replaced; the secret ids it used are returned so the caller can revoke them.
   */
  linkCredential(input: {
    credentialId: string;
    environmentId: string;
    label: string;
    usernameSecretId: string;
    passwordSecretId: string;
  }): { credential: CredentialSummary; replacedSecretIds: string[] } {
    this.environmentRow(input.environmentId);
    for (const secretId of [input.usernameSecretId, input.passwordSecretId]) {
      const secret = this.db
        .select({ environmentId: secrets.environmentId })
        .from(secrets)
        .where(eq(secrets.id, secretId))
        .get();
      if (secret?.environmentId !== input.environmentId) {
        throw new QevError(
          'validation',
          'A test login can only use secrets of its own environment.',
        );
      }
    }
    const replaced = this.db.transaction((tx) => {
      const previous = tx
        .select()
        .from(environmentCredentials)
        .where(
          and(
            eq(environmentCredentials.environmentId, input.environmentId),
            eq(environmentCredentials.label, input.label),
          ),
        )
        .all();
      if (previous.length > 0) {
        tx.delete(environmentCredentials)
          .where(
            inArray(
              environmentCredentials.id,
              previous.map((p) => p.id),
            ),
          )
          .run();
      }
      tx.insert(environmentCredentials)
        .values({
          id: input.credentialId,
          environmentId: input.environmentId,
          label: input.label,
          usernameSecretId: input.usernameSecretId,
          passwordSecretId: input.passwordSecretId,
          createdAt: this.now(),
        })
        .run();
      return previous
        .flatMap((p) => [p.usernameSecretId, p.passwordSecretId])
        .filter(
          (v): v is string =>
            v !== null && v !== input.usernameSecretId && v !== input.passwordSecretId,
        );
    });
    const credential = this.listCredentials(input.environmentId).find(
      (c) => c.id === input.credentialId,
    );
    if (credential === undefined) throw new QevError('internal', 'Test login was not saved.');
    return { credential, replacedSecretIds: replaced };
  }

  /** Removes a test login and returns its secret ids so the caller can revoke them. */
  deleteCredential(credentialId: string): string[] {
    const row = this.db
      .select()
      .from(environmentCredentials)
      .where(eq(environmentCredentials.id, credentialId))
      .get();
    if (row === undefined) throw new QevError('not_found', 'That test login no longer exists.');
    this.db.delete(environmentCredentials).where(eq(environmentCredentials.id, credentialId)).run();
    return [row.usernameSecretId, row.passwordSecretId].filter((v): v is string => v !== null);
  }

  // Helpers -----------------------------------------------------------------------------------

  private projectRow(projectId: string): ProjectRow {
    const row = this.db.select().from(projects).where(eq(projects.id, projectId)).get();
    if (row === undefined) throw new QevError('not_found', 'That project no longer exists.');
    return row;
  }

  private environmentRow(environmentId: string): EnvironmentRow {
    const row = this.db.select().from(environments).where(eq(environments.id, environmentId)).get();
    if (row === undefined) throw new QevError('not_found', 'That environment no longer exists.');
    return row;
  }

  private uniqueName(write: () => unknown): void {
    try {
      write();
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        throw new QevError('conflict', 'This project already has an environment with that name.', {
          cause: error,
        });
      }
      throw error;
    }
  }
}

function toProject(row: ProjectRow | undefined): Project {
  if (row === undefined) throw new QevError('internal', 'Project row missing.');
  return {
    id: row.id,
    name: row.name,
    ...(row.description === null ? {} : { description: row.description }),
    projectType: row.projectType as Project['projectType'],
    platformProfile: (row.platformProfile ?? 'generic') as Project['platformProfile'],
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.archivedAt === null ? {} : { archivedAt: row.archivedAt }),
  };
}

function toEnvironment(row: EnvironmentRow | undefined): Environment {
  if (row === undefined) throw new QevError('internal', 'Environment row missing.');
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    kind: row.kind,
    baseUrl: row.baseUrl,
    isProduction: row.isProduction,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toScope(row: ScopeRow): TargetScope {
  return {
    environmentId: row.environmentId,
    allowedOrigins: parseList(row.allowedOriginsJson),
    excludedPaths: parseList(row.excludedPathsJson),
    authorizationAttested: row.authorizationAttested,
    ...(row.attestedAt === null ? {} : { attestedAt: row.attestedAt }),
    allowStateChanging: row.allowStateChanging,
    allowSensitive: row.allowSensitive,
    allowDestructive: row.allowDestructive,
  };
}

function parseList(json: string): string[] {
  const value: unknown = JSON.parse(json);
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}
