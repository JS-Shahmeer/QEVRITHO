import type { ProviderHealth } from '@qevritho/contracts';
import type { SecretVault } from './secret-vault.js';

export interface ProviderCore {
  request(channel: string, payload: unknown, options?: { timeoutMs?: number }): Promise<unknown>;
}

/** The core may take up to 60 s for the test; allow a little more for the round trip. */
const TEST_TIMEOUT_MS = 75_000;

/**
 * `providers.test`: main decrypts the provider's API key just for this call and hands it to the core,
 * which runs the test and forgets it. The key never reaches the renderer and is released (and
 * unmasked from logs) as soon as the test ends.
 */
export async function testProvider(
  core: ProviderCore,
  vault: Pick<SecretVault, 'reveal'>,
  providerId: string,
): Promise<ProviderHealth> {
  const { secretId } = (await core.request('providers.secretOf', { providerId })) as {
    secretId: string | null;
  };
  if (secretId === null) {
    return {
      ok: false,
      errorKind: 'authentication',
      message: 'No API key is saved for this provider. Add one, then test again.',
    };
  }
  const key = await vault.reveal(secretId);
  try {
    return (await core.request(
      'providers.runTest',
      { providerId, apiKey: key.value },
      { timeoutMs: TEST_TIMEOUT_MS },
    )) as ProviderHealth;
  } finally {
    key.release();
  }
}
