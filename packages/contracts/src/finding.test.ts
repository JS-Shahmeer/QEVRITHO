import { describe, expect, it } from 'vitest';
import { Evidence, Finding, formatFindingKey } from './finding.js';

const id = '01JDZK6R9V5Q8X2M4N7P3T1W0A';

const evidence = {
  id,
  projectId: id,
  runId: id,
  kind: 'screenshot',
  storagePath: 'evidence/ab/abcdef.png',
  sha256: 'a'.repeat(64),
  sizeBytes: 1024,
  mime: 'image/png',
  redactionState: 'not_needed',
  createdAt: 1,
};

describe('Evidence', () => {
  it('accepts a relative storage path', () => {
    expect(Evidence.safeParse(evidence).success).toBe(true);
  });

  it('rejects absolute and traversing paths', () => {
    for (const storagePath of [
      '/etc/passwd',
      'C:\\Windows\\win.ini',
      'evidence/../../secrets.db',
      '..\\outside.png',
    ]) {
      expect(Evidence.safeParse({ ...evidence, storagePath }).success, storagePath).toBe(false);
    }
  });
});

describe('Finding', () => {
  const finding = {
    id,
    projectId: id,
    displayKey: 'QEV-0001',
    fingerprint: 'console:/cart:TypeError',
    title: 'Cart update throws TypeError',
    category: 'console',
    severity: 'high',
    confidence: 'confirmed',
    oracleLevel: 1,
    status: 'open',
    description: 'Uncaught TypeError when changing quantity.',
    reproSteps: [{ order: 1, description: 'Open /cart and change quantity to 2' }],
    evidenceIds: [id],
    firstSeenRunId: id,
    lastSeenRunId: id,
    createdAt: 1,
    updatedAt: 1,
  };

  it('accepts a finding backed by evidence', () => {
    expect(Finding.safeParse(finding).success).toBe(true);
  });

  it('rejects a finding without evidence', () => {
    expect(Finding.safeParse({ ...finding, evidenceIds: [] }).success).toBe(false);
  });
});

describe('formatFindingKey', () => {
  it('pads to four digits and grows beyond', () => {
    expect(formatFindingKey(42)).toBe('QEV-0042');
    expect(formatFindingKey(12345)).toBe('QEV-12345');
  });

  it('rejects invalid sequences', () => {
    expect(() => formatFindingKey(0)).toThrow(RangeError);
    expect(() => formatFindingKey(1.5)).toThrow(RangeError);
  });
});
