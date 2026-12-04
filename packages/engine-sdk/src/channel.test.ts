import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { ChannelError, createChannel } from './channel.js';

function pair() {
  const aToB = new PassThrough();
  const bToA = new PassThrough();
  const events: [string, unknown][] = [];
  let malformed = 0;
  const a = createChannel({
    input: bToA,
    output: aToB,
    onRequest: () => Promise.reject(new Error('a serves nothing')),
    onEvent: (n, d) => events.push([n, d]),
    onMalformed: () => (malformed += 1),
  });
  const b = createChannel({
    input: aToB,
    output: bToA,
    onRequest: (method, params) =>
      method === 'add'
        ? Promise.resolve((params as number[]).reduce((x, y) => x + y, 0))
        : Promise.reject(new ChannelError('not_found', 'nope')),
  });
  return { a, b, bToA, events, malformed: () => malformed };
}

describe('line channel', () => {
  it('answers requests both ways and carries events', async () => {
    const { a, b, events } = pair();
    await expect(a.request('add', [1, 2, 3])).resolves.toBe(6);
    await expect(a.request('missing', {})).rejects.toMatchObject({ kind: 'not_found' });
    await expect(b.request('anything', {})).rejects.toMatchObject({ kind: 'internal' });
    b.emit('progress', { pct: 50 });
    await new Promise((r) => setTimeout(r, 10));
    expect(events).toEqual([['progress', { pct: 50 }]]);
  });

  it('ignores malformed lines and times out unanswered requests', async () => {
    const { a, bToA, malformed } = pair();
    bToA.write('not json\n{"t":"res"}\n');
    await new Promise((r) => setTimeout(r, 10));
    expect(malformed()).toBe(2);
    const silent = createChannel({
      input: new PassThrough(),
      output: new PassThrough(),
      onRequest: () => Promise.resolve(null),
    });
    await expect(silent.request('x', {}, { timeoutMs: 20 })).rejects.toMatchObject({
      kind: 'timeout',
    });
    await expect(a.request('add', [2])).resolves.toBe(2);
  });

  it('fails pending requests when the other side goes away', async () => {
    const input = new PassThrough();
    const channel = createChannel({
      input,
      output: new PassThrough(),
      onRequest: () => Promise.resolve(null),
    });
    const pending = channel.request('x', {});
    input.end();
    await expect(pending).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
