import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * DESIGN_SYSTEM §2: every text/background pair the UI uses meets WCAG 2.2 AA (≥ 4.5:1 for body
 * text). Reads the real token file, so changing a color without passing this check fails CI.
 */
const css = readFileSync(
  join(import.meta.dirname, 'renderer', 'src', 'styles', 'tokens.css'),
  'utf8',
);

function token(name: string): string {
  const match = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})\\b`).exec(css);
  if (match?.[1] === undefined)
    throw new Error(`Token --${name} is missing or not a #rrggbb color`);
  return match[1];
}

function luminance(hex: string): number {
  const channel = (offset: number) => {
    const c = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ['bg', 'surface-1', 'surface-2', 'surface-3'];
const TEXT_ON_SURFACES = [
  'text',
  'text-muted',
  'text-faint',
  'accent',
  'agent',
  'success',
  'warning',
  'danger',
  'severity-critical',
  'severity-high',
  'severity-medium',
  'severity-low',
  'severity-info',
];

describe('design token contrast (WCAG 2.2 AA)', () => {
  it('computes known ratios correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  for (const fg of TEXT_ON_SURFACES) {
    for (const bg of SURFACES) {
      it(`--${fg} on --${bg} is at least 4.5:1`, () => {
        expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5);
      });
    }
  }

  for (const bg of ['accent', 'accent-hover']) {
    it(`--accent-contrast on --${bg} (primary buttons) is at least 4.5:1`, () => {
      expect(contrast(token('accent-contrast'), token(bg))).toBeGreaterThanOrEqual(4.5);
    });
  }
});
