import { z } from 'zod';
import { Id } from './common.js';
import { CredentialSummary } from './project.js';
import { ProviderHealth, ProviderKind } from './ai.js';
import { EvidenceKind } from './finding.js';
import { ReportFormat, ReportRecord } from './report.js';
import { RunStartInput, TestRun } from './run.js';
import { SecretKind, SecretRef, SecretScope, SecretSetInput, SecretSummary } from './ipc.js';

/**
 * Main → core channels for the secret vault (SECURITY_ARCHITECTURE §4.2). Main encrypts with the OS
 * (safeStorage) and only ever hands the core ciphertext to store; decryption happens in main, just in
 * time. These channels are NOT in `IPC_CHANNELS`, so the renderer can never call them.
 */
const Ciphertext = z.base64().max(40_000);

/** Values main decrypted for one run. Never stored by the core, never sent to the AI. */
export const RunSecrets = z
  .object({
    apiKey: z.string().min(1).max(4096).optional(),
    login: z
      .object({ username: z.string().min(1).max(256), password: z.string().min(1).max(1024) })
      .strict()
      .optional(),
  })
  .strict();
export type RunSecrets = z.infer<typeof RunSecrets>;

export const CORE_CHANNELS = {
  'vault.store': {
    req: z
      .object({
        name: SecretSetInput.shape.name,
        scope: SecretScope,
        scopeId: Id.optional(),
        kind: SecretKind,
        ciphertext: Ciphertext,
        hint: SecretRef.shape.hint,
      })
      .strict(),
    res: SecretRef,
  },
  'vault.revoke': {
    req: z.object({ secretId: Id }).strict(),
    res: z.object({ revoked: z.literal(true) }),
  },
  'vault.list': {
    req: z.object({}).strict(),
    res: z.array(SecretSummary),
  },
  'vault.ciphertext': {
    req: z.object({ secretId: Id }).strict(),
    res: z.object({ ciphertext: Ciphertext, kind: SecretKind }),
  },
  /** Links a test login to the two vault secrets main just stored for it. */
  'credentials.link': {
    req: z
      .object({
        credentialId: Id,
        environmentId: Id,
        label: z.string().trim().min(1).max(60),
        usernameSecretId: Id,
        passwordSecretId: Id,
      })
      .strict(),
    res: CredentialSummary,
  },
  /** Which vault secret holds a provider's API key, so main can decrypt it for one use. */
  'providers.secretOf': {
    req: z.object({ providerId: Id }).strict(),
    res: z.object({ secretId: Id.nullable(), kind: ProviderKind }),
  },
  /**
   * Runs a provider connection test with a key main decrypted just for this call. The core keeps the
   * key only for the duration of the test and masks it in logs meanwhile.
   */
  'providers.runTest': {
    req: z.object({ providerId: Id, apiKey: z.string().min(1).max(4096) }).strict(),
    res: ProviderHealth,
  },
  /**
   * Where an evidence file is on disk, for main's `qev-evidence://` handler. The core resolves the
   * id through the database and checks the path stays inside the project's evidence folder.
   */
  'evidence.locate': {
    req: z.object({ evidenceId: Id }).strict(),
    res: z.object({ path: z.string().min(1), mime: z.string(), kind: EvidenceKind }),
  },
  /**
   * Which vault secrets a run on this environment needs: the AI provider's key (for the default
   * role) and the first usable test login. Main decrypts them and passes them to `runs.begin`.
   */
  'runs.secretsFor': {
    req: z.object({ environmentId: Id }).strict(),
    res: z.object({
      provider: z.object({ providerId: Id, kind: ProviderKind, secretId: Id }).nullable(),
      login: z.object({ usernameSecretId: Id, passwordSecretId: Id }).nullable(),
    }),
  },
  /** Starts a run with the secrets main just decrypted. The core keeps them only while it runs. */
  'runs.begin': {
    req: z.object({ input: RunStartInput, secrets: RunSecrets }).strict(),
    res: TestRun,
  },
  /** Resumes a paused run, or one the app was closed during, with freshly decrypted secrets. */
  'runs.resume': {
    req: z.object({ runId: Id, secrets: RunSecrets }).strict(),
    res: TestRun,
  },
  /**
   * Builds a run report from the database. `knownSecrets` are this environment's test login and the
   * AI key, which main decrypted for this call only: they are masked wherever they appear, and the
   * core refuses to write a report that still contains one.
   */
  'reports.create': {
    req: z
      .object({
        runId: Id,
        format: z.enum(['html', 'json']),
        appVersion: z.string().max(50),
        knownSecrets: z.array(z.string().min(1).max(4096)).max(16),
      })
      .strict(),
    res: ReportRecord,
  },
  /** Stores the PDF main printed from an HTML report of the same run. */
  'reports.savePdf': {
    req: z
      .object({
        runId: Id,
        base64: z
          .string()
          .min(1)
          .max(200 * 1024 * 1024),
      })
      .strict(),
    res: ReportRecord,
  },
  /** Where a report file is on disk; the core checks it is inside the project's reports folder. */
  'reports.locate': {
    req: z.object({ reportId: Id }).strict(),
    res: z.object({ path: z.string().min(1), format: ReportFormat }),
  },
} as const;

export type CoreChannel = keyof typeof CORE_CHANNELS;
export type CoreRequest<C extends CoreChannel> = z.output<(typeof CORE_CHANNELS)[C]['req']>;
export type CoreResponse<C extends CoreChannel> = z.output<(typeof CORE_CHANNELS)[C]['res']>;

export function isCoreChannel(name: unknown): name is CoreChannel {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(CORE_CHANNELS, name);
}
