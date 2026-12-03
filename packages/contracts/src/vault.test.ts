import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS, isIpcChannel } from './ipc.js';
import { CORE_CHANNELS, isCoreChannel } from './vault.js';

describe('vault core channels', () => {
  it('are never reachable from the renderer allowlist', () => {
    for (const name of Object.keys(CORE_CHANNELS)) {
      expect(isIpcChannel(name)).toBe(false);
      expect(isCoreChannel(name)).toBe(true);
    }
    expect(Object.keys(IPC_CHANNELS).some((c) => c.startsWith('vault.'))).toBe(false);
  });

  it('store accepts base64 ciphertext only, never a plaintext value field', () => {
    const base = {
      name: 'anthropic',
      scope: 'global',
      kind: 'ai_api_key',
      ciphertext: 'AAEC',
      hint: '…a9F2',
    };
    expect(CORE_CHANNELS['vault.store'].req.safeParse(base).success).toBe(true);
    expect(CORE_CHANNELS['vault.store'].req.safeParse({ ...base, value: 'sk-plain' }).success).toBe(
      false,
    );
    expect(
      CORE_CHANNELS['vault.store'].req.safeParse({ ...base, ciphertext: 'not base64!' }).success,
    ).toBe(false);
    expect(CORE_CHANNELS['vault.store'].req.safeParse({ ...base, name: '../etc' }).success).toBe(
      false,
    );
  });
});
