import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS, isIpcEventTopic, validateIpcRequest } from './ipc.js';
import { ScopeAttestationInput } from './project.js';

const id = '01JDZK6R9V5Q8X2M4N7P3T1W0A';

describe('validateIpcRequest', () => {
  it('rejects channels that are not on the allowlist', () => {
    expect(validateIpcRequest('fs.readFile', { path: 'C:\\' })).toEqual({
      ok: false,
      error: 'unknown_channel',
    });
    expect(validateIpcRequest('__proto__', {})).toEqual({ ok: false, error: 'unknown_channel' });
    expect(validateIpcRequest(42, {})).toEqual({ ok: false, error: 'unknown_channel' });
  });

  it('rejects invalid payloads with readable issues', () => {
    const result = validateIpcRequest('runs.control', { runId: id, action: 'delete-everything' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('invalid_payload');
      expect(result.issues?.[0]).toMatch(/^action:/);
    }
  });

  it('rejects unexpected keys on empty requests', () => {
    expect(validateIpcRequest('projects.list', { extra: true }).ok).toBe(false);
  });

  it('accepts and normalizes a valid payload', () => {
    const result = validateIpcRequest('projects.create', {
      name: '  Demo shop  ',
      environment: { name: 'Staging', kind: 'staging', baseUrl: 'https://staging.example.com' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.payload).toMatchObject({
        name: 'Demo shop',
        projectType: 'website',
        platformProfile: 'generic',
      });
    }
  });

  it('never exposes a channel that reads secrets back', () => {
    const secretChannels = Object.keys(IPC_CHANNELS).filter((c) => c.startsWith('secrets.'));
    expect(secretChannels.sort()).toEqual(['secrets.list', 'secrets.revoke', 'secrets.set']);
    // Listing returns metadata only: the summary schema is strict and has no value field.
    const listed = IPC_CHANNELS['secrets.list'].res.safeParse({
      vault: { available: true, strong: true },
      secrets: [
        {
          id: '01J00000000000000000000001',
          name: 'k',
          hint: '…abcd',
          createdAt: 1,
          scope: 'global',
          kind: 'token',
          value: 'leak',
        },
      ],
    });
    expect(listed.success).toBe(false);
  });
});

describe('scope attestation', () => {
  it('requires explicit confirmation of authorization', () => {
    const base = { environmentId: id, allowedOrigins: ['https://shop.example.com'] };
    expect(ScopeAttestationInput.safeParse(base).success).toBe(false);
    expect(ScopeAttestationInput.safeParse({ ...base, confirmAuthorized: false }).success).toBe(
      false,
    );
    expect(ScopeAttestationInput.safeParse({ ...base, confirmAuthorized: true }).success).toBe(
      true,
    );
  });

  it('only accepts bare origins', () => {
    const base = { environmentId: id, confirmAuthorized: true };
    expect(
      ScopeAttestationInput.safeParse({ ...base, allowedOrigins: ['https://x.com/path'] }).success,
    ).toBe(false);
    expect(
      ScopeAttestationInput.safeParse({ ...base, allowedOrigins: ['https://x.com:8443'] }).success,
    ).toBe(true);
  });
});

describe('event topics', () => {
  it('recognizes only allowlisted topics', () => {
    expect(isIpcEventTopic('run.state')).toBe(true);
    expect(isIpcEventTopic('shell.exec')).toBe(false);
  });
});
