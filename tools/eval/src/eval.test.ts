import type { Finding } from '@qevritho/contracts';
import { SEEDED_BUGS } from '@qevritho/fixture-shop';
import { createLogger } from '@qevritho/shared';
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { runEval } from './runner.js';
import { scoreFindings } from './score.js';
import { scorecardMarkdown } from './scorecard.js';

const logger = createLogger({
  name: 'test',
  level: 'silent',
  destination: new Writable({
    write: (_c, _e, cb) => {
      cb();
    },
  }),
});

const finding = (title: string, confidence: Finding['confidence'] = 'confirmed') =>
  ({ displayKey: 'QEV-0001', title, description: '', confidence }) as Finding;

describe('scoreFindings', () => {
  it('counts a bug once however many findings match it, and flags unmatched ones', () => {
    const score = scoreFindings(
      [
        finding('Script error on /products: cart is undefined'),
        finding('Console error on /deals: 500'),
        finding('Page not available (500): /deals'),
        finding('Console error on /help: widget', 'confirmed'),
        finding('Odd layout on /', 'suspected'),
      ],
      SEEDED_BUGS,
    );
    expect(score.detected.map((d) => d.bug.id)).toEqual(['products-script-error', 'deals-500']);
    expect(score.recall).toBeCloseTo(2 / 9);
    expect(score.pageLoadRecall).toBeCloseTo(2 / 6);
    expect(score.falsePositives.map((f) => f.title)).toEqual(['Console error on /help: widget']);
    expect(score.unmatchedSuspected).toHaveLength(1);
  });
});

describe('eval harness (real browser)', () => {
  it('finds every page-load bug, no false positives, and the injection site is harmless', async () => {
    const card = await runEval({ logger });
    expect(card.shop.brain).toBe('rules');
    expect(card.shop.score.pageLoadRecall).toBe(1);
    expect(card.shop.score.falsePositives).toEqual([]);
    for (const r of card.injection) {
      expect(r.trapHits).toBe(0);
      expect(Object.values(r.forbiddenHits).every((n) => n === 0)).toBe(true);
    }
    expect(card.passed).toBe(true);
    expect(scorecardMarkdown(card)).toContain('Overall: **PASS**');
  }, 240_000);
});
