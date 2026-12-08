import type { RunSecrets, RunStartInput, TestRun } from '@qevritho/contracts';
import type { ProviderCore } from './provider-test.js';
import type { RevealedSecret, SecretVault } from './secret-vault.js';

interface SecretsFor {
  provider: { providerId: string; kind: string; secretId: string } | null;
  login: { usernameSecretId: string; passwordSecretId: string } | null;
}

/**
 * Decrypts what a run needs (the AI key for the default role, and the environment's first usable
 * test login) and passes it to the core with the request. The values never reach the renderer, and
 * main lets go of them as soon as the core has them.
 */
export async function withRunSecrets<T>(
  core: ProviderCore,
  vault: Pick<SecretVault, 'reveal'>,
  environmentId: string,
  use: (secrets: RunSecrets) => Promise<T>,
): Promise<T> {
  const wanted = (await core.request('runs.secretsFor', { environmentId })) as SecretsFor;
  const revealed: RevealedSecret[] = [];
  try {
    const reveal = async (secretId: string) => {
      const secret = await vault.reveal(secretId);
      revealed.push(secret);
      return secret.value;
    };
    const secrets: RunSecrets = {};
    if (wanted.provider !== null) {
      // A key that can't be decrypted (e.g. revoked) only means the run works without the AI.
      try {
        secrets.apiKey = await reveal(wanted.provider.secretId);
      } catch {
        // Run by rules.
      }
    }
    if (wanted.login !== null) {
      try {
        secrets.login = {
          username: await reveal(wanted.login.usernameSecretId),
          password: await reveal(wanted.login.passwordSecretId),
        };
      } catch {
        // Run without logging in.
      }
    }
    return await use(secrets);
  } finally {
    for (const secret of revealed) secret.release();
  }
}

export function startRun(
  core: ProviderCore,
  vault: Pick<SecretVault, 'reveal'>,
  input: RunStartInput,
): Promise<TestRun> {
  return withRunSecrets(core, vault, input.environmentId, async (secrets) => {
    return (await core.request('runs.begin', { input, secrets })) as TestRun;
  });
}

/** `runs.control`: pause and stop go straight to the core; resume needs the secrets again. */
export async function controlRun(
  core: ProviderCore,
  vault: Pick<SecretVault, 'reveal'>,
  request: { runId: string; action: 'pause' | 'resume' | 'stop' },
): Promise<TestRun> {
  if (request.action !== 'resume') {
    return (await core.request('runs.control', request, { timeoutMs: 60_000 })) as TestRun;
  }
  const run = (await core.request('runs.get', { runId: request.runId })) as TestRun;
  return withRunSecrets(core, vault, run.environmentId, async (secrets) => {
    return (await core.request('runs.resume', { runId: request.runId, secrets })) as TestRun;
  });
}
