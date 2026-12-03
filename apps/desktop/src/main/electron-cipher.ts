import { safeStorage } from 'electron';
import type { SecretCipher } from './secret-vault.js';

/**
 * Electron `safeStorage` (async API): DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux.
 * On Linux without a keyring Chromium falls back to `basic_text`, which works but uses a fixed key;
 * that is reported as weak so the UI can warn (SECURITY_ARCHITECTURE §6).
 */
export const electronCipher: SecretCipher = {
  isAvailable: () => safeStorage.isAsyncEncryptionAvailable(),
  isStrong: () =>
    process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text',
  encrypt: (plaintext) => safeStorage.encryptStringAsync(plaintext),
  decrypt: async (ciphertext) => (await safeStorage.decryptStringAsync(ciphertext)).result,
};
