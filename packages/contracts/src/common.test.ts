import { describe, expect, it } from 'vitest';
import { capConfidence, HttpUrl, Id, riskAtMost } from './common.js';

describe('Id', () => {
  it('accepts ULIDs and rejects other strings', () => {
    expect(Id.safeParse('01JDZK6R9V5Q8X2M4N7P3T1W0A').success).toBe(true);
    expect(Id.safeParse('not-an-id').success).toBe(false);
  });
});

describe('HttpUrl', () => {
  it('accepts http and https', () => {
    expect(HttpUrl.safeParse('https://shop.example.com/cart').success).toBe(true);
    expect(HttpUrl.safeParse('http://localhost:3000').success).toBe(true);
  });

  it('rejects other schemes', () => {
    for (const url of [
      'javascript:alert(1)',
      'file:///C:/Windows',
      'data:text/html,hi',
      'ftp://x.y',
    ]) {
      expect(HttpUrl.safeParse(url).success, url).toBe(false);
    }
  });
});

describe('capConfidence', () => {
  it('caps AI-only judgements (oracle level 4) at suspected', () => {
    expect(capConfidence('confirmed', 4)).toBe('suspected');
    expect(capConfidence('likely', 4)).toBe('suspected');
  });

  it('caps heuristic oracles at likely', () => {
    expect(capConfidence('confirmed', 2)).toBe('likely');
    expect(capConfidence('suspected', 2)).toBe('suspected');
  });

  it('lets universal and requirement oracles confirm', () => {
    expect(capConfidence('confirmed', 1)).toBe('confirmed');
    expect(capConfidence('confirmed', 3)).toBe('confirmed');
  });
});

describe('riskAtMost', () => {
  it('orders risk classes from safe to destructive', () => {
    expect(riskAtMost('safe', 'safe')).toBe(true);
    expect(riskAtMost('state_changing', 'safe')).toBe(false);
    expect(riskAtMost('sensitive', 'destructive')).toBe(true);
    expect(riskAtMost('destructive', 'sensitive')).toBe(false);
  });
});
