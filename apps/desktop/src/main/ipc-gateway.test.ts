import { createLogger, QevError } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createInvokeHandler, type IpcHandlers } from './ipc-gateway.js';

const TRUSTED = { senderFrame: { url: 'app://qevritho/index.html' } };

function silentLogger() {
  const lines: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  return { logger: createLogger({ name: 'test', destination }), lines };
}

function gateway(handlers: IpcHandlers) {
  const { logger, lines } = silentLogger();
  const handle = createInvokeHandler({
    handlers,
    logger,
    isTrustedSender: (url) => url?.startsWith('app://qevritho/') === true,
    plannedIn: { 'projects.list': 'work package 8' },
  });
  return { handle, lines };
}

const appInfo = {
  appVersion: '0.1.0',
  electronVersion: '45.0.0',
  nodeVersion: '24.0.0',
  platform: 'win32' as const,
  arch: 'x64',
  dataDir: 'C:\\Users\\me\\AppData\\Roaming\\QEVRITHO',
};

describe('IPC gateway', () => {
  it('serves a valid request from the app UI', async () => {
    const { handle } = gateway({ 'app.info': () => Promise.resolve(appInfo) });
    expect(await handle(TRUSTED, { channel: 'app.info', payload: {} })).toEqual({
      ok: true,
      data: appInfo,
    });
  });

  it('rejects requests from any other frame', async () => {
    const { handle, lines } = gateway({ 'app.info': () => Promise.resolve(appInfo) });
    for (const senderFrame of [
      { url: 'https://evil.example.com' },
      { url: 'file:///x.html' },
      null,
      undefined,
    ]) {
      const result = await handle({ senderFrame }, { channel: 'app.info', payload: {} });
      expect(result).toMatchObject({ ok: false, error: { kind: 'permission_denied' } });
    }
    expect(lines.length).toBeGreaterThan(0);
  });

  it('rejects unknown channels and malformed envelopes', async () => {
    const { handle } = gateway({});
    for (const raw of [
      { channel: 'shell.exec', payload: { cmd: 'calc' } },
      { channel: 'constructor' },
      null,
      'app.info',
      42,
    ]) {
      const result = await handle(TRUSTED, raw);
      expect(result).toMatchObject({ ok: false, error: { kind: 'validation' } });
    }
  });

  it('rejects invalid payloads with the validation issues', async () => {
    const { handle } = gateway({});
    const result = await handle(TRUSTED, {
      channel: 'runs.control',
      payload: { runId: '01JDZK6R9V5Q8X2M4N7P3T1W0A', action: 'format-disk' },
    });
    expect(result).toMatchObject({
      ok: false,
      error: { kind: 'validation', details: [expect.stringMatching(/^action:/)] },
    });
  });

  it('says honestly when a channel is not implemented yet', async () => {
    const { handle } = gateway({});
    expect(await handle(TRUSTED, { channel: 'projects.list', payload: {} })).toEqual({
      ok: false,
      error: { kind: 'unavailable', message: 'Not implemented yet (planned in work package 8).' },
    });
  });

  it('rejects handler responses that break the contract', async () => {
    const { handle } = gateway({
      'app.info': () =>
        Promise.resolve({ ...appInfo, platform: 'beos' } as unknown as typeof appInfo),
    });
    expect(await handle(TRUSTED, { channel: 'app.info', payload: {} })).toMatchObject({
      ok: false,
      error: { kind: 'internal' },
    });
  });

  it('returns redacted errors and never leaks internals', async () => {
    const { handle, lines } = gateway({
      'app.info': () =>
        Promise.reject(
          new Error('db at C:\\secret\\path failed with key sk-ant-api03-LEAKleakLEAK123456'),
        ),
    });
    const result = await handle(TRUSTED, { channel: 'app.info', payload: {} });
    expect(result).toEqual({
      ok: false,
      error: {
        kind: 'internal',
        message: 'An unexpected error occurred. See the log for details.',
      },
    });
    expect(lines.join('')).not.toContain('LEAKleak');
  });

  it('passes through QevError kinds with redacted messages', async () => {
    const { handle } = gateway({
      'app.info': () => Promise.reject(new QevError('not_found', 'project missing')),
    });
    expect(await handle(TRUSTED, { channel: 'app.info', payload: {} })).toEqual({
      ok: false,
      error: { kind: 'not_found', message: 'project missing' },
    });
  });
});
