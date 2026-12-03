import type {
  CredentialSummary,
  SecretRef,
  SecretSetInput,
  SecretSummary,
  SecretKind,
  TestLoginSetInput,
  VaultStatus,
} from '@qevritho/contracts';
import { defaultRedactor, newId, QevError, type Redactor } from '@qevritho/shared';

/** OS encryption as main sees it (Electron `safeStorage` in the app; a fake in tests). */
export interface SecretCipher {
  isAvailable(): Promise<boolean>;
  /** False for Linux's plain-text fallback, where "encryption" uses a hard-coded key. */
  isStrong(): boolean;
  encrypt(plaintext: string): Promise<Buffer>;
  decrypt(ciphertext: Buffer): Promise<string>;
}

export interface CoreRequester {
  request(channel: string, payload: unknown): Promise<unknown>;
}

/** A decrypted secret for one use. Call `release()` as soon as the value has been used. */
export interface RevealedSecret {
  readonly value: string;
  readonly kind: SecretKind;
  release(): void;
}

const HINT_MIN_LENGTH = 16;

/**
 * Show the last 4 characters only for long machine-generated keys, where that tells keys apart
 * without weakening them. Passwords and short values never reveal any characters.
 */
export function hintFor(kind: SecretKind, value: string): string {
  const longKey = (kind === 'ai_api_key' || kind === 'token') && value.length >= HINT_MIN_LENGTH;
  return longKey ? `…${value.slice(-4)}` : '••••';
}

/**
 * The secret vault (SECURITY_ARCHITECTURE §4.2). Lives in main: encryption and decryption happen
 * here, the core only stores ciphertext, and the renderer can set, list (metadata) and revoke, but
 * never read a value back.
 */
export class SecretVault {
  constructor(
    private readonly cipher: SecretCipher,
    private readonly core: CoreRequester,
    private readonly redactor: Redactor = defaultRedactor,
  ) {}

  async status(): Promise<VaultStatus> {
    const available = await this.cipher.isAvailable();
    return { available, strong: available && this.cipher.isStrong() };
  }

  async set(input: SecretSetInput): Promise<SecretRef> {
    if (!(await this.cipher.isAvailable())) {
      throw new QevError(
        'unavailable',
        'Secure storage is not available on this computer, so the secret was not saved.',
      );
    }
    // Mask the value in any log line written while this request is in flight.
    const unregister = this.redactor.addSecret(input.value);
    try {
      const ciphertext = (await this.cipher.encrypt(input.value)).toString('base64');
      return (await this.core.request('vault.store', {
        name: input.name,
        scope: input.scope,
        ...(input.scopeId === undefined ? {} : { scopeId: input.scopeId }),
        kind: input.kind,
        ciphertext,
        hint: hintFor(input.kind, input.value),
      })) as SecretRef;
    } finally {
      unregister();
    }
  }

  /**
   * Saves a test login: username and password become two environment-scoped vault secrets, then
   * the core links them to the environment. If linking fails, the fresh secrets are revoked.
   */
  async setTestLogin(input: TestLoginSetInput): Promise<CredentialSummary> {
    const credentialId = newId();
    const base = { scope: 'environment' as const, scopeId: input.environmentId };
    const username = await this.set({
      ...base,
      name: `cred.${credentialId}.username`,
      kind: 'target_username',
      value: input.username,
    });
    let password: SecretRef | undefined;
    try {
      password = await this.set({
        ...base,
        name: `cred.${credentialId}.password`,
        kind: 'target_password',
        value: input.password,
      });
      return (await this.core.request('credentials.link', {
        credentialId,
        environmentId: input.environmentId,
        label: input.label,
        usernameSecretId: username.id,
        passwordSecretId: password.id,
      })) as CredentialSummary;
    } catch (error) {
      for (const ref of [username, password]) {
        if (ref !== undefined) await this.revoke(ref.id).catch(() => undefined);
      }
      throw error;
    }
  }

  async revoke(secretId: string): Promise<{ revoked: true }> {
    return (await this.core.request('vault.revoke', { secretId })) as { revoked: true };
  }

  async list(): Promise<{ vault: VaultStatus; secrets: SecretSummary[] }> {
    const secrets = (await this.core.request('vault.list', {})) as SecretSummary[];
    return { vault: await this.status(), secrets };
  }

  /**
   * Main-internal: decrypt a secret just in time for one use (an engine login, an AI call). The value
   * is registered with the redactor until released, so it cannot leak into logs meanwhile.
   */
  async reveal(secretId: string): Promise<RevealedSecret> {
    const { ciphertext, kind } = (await this.core.request('vault.ciphertext', { secretId })) as {
      ciphertext: string;
      kind: SecretKind;
    };
    let value: string;
    try {
      value = await this.cipher.decrypt(Buffer.from(ciphertext, 'base64'));
    } catch (error) {
      throw new QevError(
        'internal',
        'This secret could not be decrypted on this computer. Enter it again to replace it.',
        { cause: error },
      );
    }
    const unregister = this.redactor.addSecret(value);
    return { value, kind, release: unregister };
  }
}
