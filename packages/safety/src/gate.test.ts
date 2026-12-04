import { RunBudget } from '@qevritho/contracts';
import { describe, expect, it } from 'vitest';
import { BudgetMeter } from './budget.js';
import { classifyAction } from './classifier.js';
import { SafetyGate } from './gate.js';
import { decide, policyFor, STRICT_PERMISSIONS } from './policy.js';
import { describeAction, elementsFromSnapshot } from './snapshot.js';

const SHOP = 'https://shop.example.com';
const scope = { allowedOrigins: [SHOP], excludedPaths: ['/admin'] };

describe('environment policy', () => {
  const verdict = (name: string, isProduction: boolean, permissions = STRICT_PERMISSIONS) =>
    decide(
      classifyAction({ capability: 'browser.click', element: { role: 'button', name } }),
      policyFor(isProduction, permissions),
    ).verdict;

  it('is strict on production by default', () => {
    expect(verdict('Open menu', true)).toBe('allow');
    expect(verdict('Add to cart', true)).toBe('needs_approval');
    expect(verdict('Send message', true)).toBe('block');
    expect(verdict('Delete account', true)).toBe('block');
    expect(verdict('Place order', true)).toBe('block');
  });

  it('lets the user loosen production one level at a time, but never for payments', () => {
    const all = { allowStateChanging: true, allowSensitive: true, allowDestructive: true };
    expect(verdict('Add to cart', true, { ...STRICT_PERMISSIONS, allowStateChanging: true })).toBe(
      'allow',
    );
    expect(verdict('Send message', true, { ...STRICT_PERMISSIONS, allowSensitive: true })).toBe(
      'needs_approval',
    );
    expect(verdict('Delete account', true, all)).toBe('needs_approval');
    expect(verdict('Place order', true, all)).toBe('block');
  });

  it('is looser elsewhere but still asks before destructive steps', () => {
    expect(verdict('Add to cart', false)).toBe('allow');
    expect(verdict('Send message', false)).toBe('needs_approval');
    expect(verdict('Send message', false, { ...STRICT_PERMISSIONS, allowSensitive: true })).toBe(
      'allow',
    );
    expect(verdict('Delete account', false)).toBe('needs_approval');
    expect(verdict('Place order', false)).toBe('needs_approval');
  });
});

describe('budget meter', () => {
  it('reports the first exhausted limit in plain words', () => {
    let now = 1_000;
    const meter = new BudgetMeter(
      RunBudget.parse({ maxActions: 2, maxWallClockMinutes: 1 }),
      undefined,
      1_000,
      () => now,
    );
    expect(meter.exhausted()).toBeUndefined();
    meter.charge({ actions: 1, pages: 1, costUsd: -5 });
    expect(meter.usage).toMatchObject({ actions: 1, pages: 1, costUsd: 0 });
    meter.charge({ actions: 1 });
    expect(meter.exhausted()).toEqual({
      limit: 'actions',
      message: 'The run took its limit of 2 actions.',
    });

    const timed = new BudgetMeter(
      RunBudget.parse({ maxWallClockMinutes: 1 }),
      undefined,
      0,
      () => now,
    );
    now = 59_999;
    expect(timed.exhausted()).toBeUndefined();
    now = 60_000;
    expect(timed.exhausted()?.limit).toBe('wallClock');
  });
});

describe('snapshot elements', () => {
  const snapshot = [
    '- generic [active] [ref=e1]:',
    '  - navigation [ref=e2]:',
    '    - link "About \\"us\\"" [ref=e3] [cursor=pointer]:',
    '      - /url: /about',
    '  - main [ref=e4]:',
    '    - button "Place order" [ref=e6]',
    '    - dialog "Delete this item?" [ref=e7]:',
    '      - button "OK" [ref=e8]',
    '    - textbox "Password" [ref=e9]',
  ].join('\n');

  it('reads roles, names, links and dialogs', () => {
    const elements = elementsFromSnapshot(snapshot);
    expect(elements.get('e3')).toEqual({
      ref: 'e3',
      role: 'link',
      name: 'About "us"',
      href: '/about',
    });
    expect(elements.get('e6')).toEqual({ ref: 'e6', role: 'button', name: 'Place order' });
    expect(elements.get('e8')).toEqual({
      ref: 'e8',
      role: 'button',
      name: 'OK',
      context: 'Delete this item?',
    });
    expect(elements.get('e9')?.context).toBeUndefined();
    // After a navigation, or inside a frame, refs carry a frame prefix.
    expect(elementsFromSnapshot('- button "Pay" [ref=f15e6]').get('f15e6')?.name).toBe('Pay');
  });

  it('describes engine calls without copying typed values', () => {
    const elements = elementsFromSnapshot(snapshot);
    const fill = describeAction(
      'browser.fill',
      { target: { ref: 'e9' }, value: '{{secret:login.password}}' },
      { url: `${SHOP}/`, elements },
    );
    expect(fill).toEqual({
      capability: 'browser.fill',
      element: { ref: 'e9', role: 'textbox', name: 'Password' },
      usesSecret: true,
      pageUrl: `${SHOP}/`,
    });
    expect(
      JSON.stringify(describeAction('browser.fill', { target: { ref: 'e9' }, value: 'hunter2' })),
    ).not.toContain('hunter2');
    expect(
      describeAction('browser.click', { target: { role: 'button', name: 'Pay' } }).element,
    ).toEqual({
      role: 'button',
      name: 'Pay',
    });
    // An unknown ref is still classified, as an unnamed element.
    expect(describeAction('browser.click', { target: { ref: 'e99' } }).element).toEqual({});
  });
});

describe('safety gate', () => {
  const gate = (isProduction: boolean, budget?: BudgetMeter) =>
    new SafetyGate({
      scope,
      isProduction,
      permissions: STRICT_PERMISSIONS,
      ...(budget === undefined ? {} : { budget }),
    });

  it('blocks addresses outside the scope before looking at risk', () => {
    const g = gate(false);
    expect(
      g.check({ capability: 'browser.navigate', url: 'https://evil.example.com/' }),
    ).toMatchObject({
      verdict: 'block',
      stoppedBy: 'scope',
    });
    expect(
      g.check({
        capability: 'browser.click',
        element: { role: 'link', name: 'Admin', href: '/admin/users' },
        pageUrl: `${SHOP}/`,
      }),
    ).toMatchObject({ verdict: 'block', stoppedBy: 'scope' });
    expect(
      g.check({ capability: 'browser.navigate', url: '/about', pageUrl: `${SHOP}/` }).verdict,
    ).toBe('allow');
  });

  it('applies the environment policy and explains it', () => {
    const decision = gate(true).check({
      capability: 'browser.click',
      element: { role: 'button', name: 'Place order' },
    });
    expect(decision).toMatchObject({ verdict: 'block', risk: 'destructive', payment: true });
    expect(decision.reason).toMatch(/never submitted on production/);
    expect(decision.signals[0]).toMatch(/Place order/);
  });

  it('blocks everything once the budget is used up', () => {
    const meter = new BudgetMeter(RunBudget.parse({ maxPages: 1 }));
    meter.charge({ pages: 1 });
    expect(gate(false, meter).check({ capability: 'browser.pageModel' })).toMatchObject({
      verdict: 'block',
      stoppedBy: 'budget',
      reason: 'The run visited its limit of 1 pages.',
    });
  });
});
