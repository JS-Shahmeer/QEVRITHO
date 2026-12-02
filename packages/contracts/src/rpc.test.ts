import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from './ipc.js';
import { CoreHealth, RpcControlMessage, RpcRequestMessage, RpcResponseMessage } from './rpc.js';

describe('RPC wire messages', () => {
  it('accepts a well-formed request and response', () => {
    expect(
      RpcRequestMessage.safeParse({ type: 'req', id: 1, channel: 'core.health', payload: {} })
        .success,
    ).toBe(true);
    expect(
      RpcResponseMessage.safeParse({ type: 'res', id: 1, ok: true, data: { a: 1 } }).success,
    ).toBe(true);
    expect(
      RpcResponseMessage.safeParse({
        type: 'res',
        id: 1,
        ok: false,
        error: { kind: 'internal', message: 'x' },
      }).success,
    ).toBe(true);
  });

  it.each([
    { type: 'req', id: -1, channel: 'core.health', payload: {} },
    { type: 'req', id: 1.5, channel: 'core.health', payload: {} },
    { type: 'req', id: 1, channel: '', payload: {} },
    { type: 'req', id: 1, channel: 'x'.repeat(101), payload: {} },
    { type: 'res', id: 1, ok: true, data: {} },
  ])('rejects a malformed request %#', (message) => {
    expect(RpcRequestMessage.safeParse(message).success).toBe(false);
  });

  it('rejects a failed response without an error', () => {
    expect(RpcResponseMessage.safeParse({ type: 'res', id: 1, ok: false }).success).toBe(false);
  });

  it('only allows known control actions', () => {
    expect(RpcControlMessage.safeParse({ type: 'ctl', action: 'shutdown' }).success).toBe(true);
    expect(RpcControlMessage.safeParse({ type: 'ctl', action: 'eval' }).success).toBe(false);
  });
});

describe('core.health channel', () => {
  it('is on the allowlist with a strict empty request', () => {
    expect(IPC_CHANNELS['core.health'].req.safeParse({}).success).toBe(true);
    expect(IPC_CHANNELS['core.health'].req.safeParse({ extra: 1 }).success).toBe(false);
  });

  it('validates the health snapshot', () => {
    const health = {
      status: 'ready',
      pid: 4242,
      version: '0.1.0',
      startedAt: 1_700_000_000_000,
      uptimeMs: 12,
      jobs: { queued: 0, running: 0 },
      database: { schemaVersion: 1, firstStartedAt: 1_700_000_000_000 },
    };
    expect(CoreHealth.safeParse(health).success).toBe(true);
    expect(CoreHealth.safeParse({ ...health, pid: 0 }).success).toBe(false);
  });
});
