import { describe, expect, it } from 'vitest';
import { describeStep, planStep, resolveTemplates } from './dsl.js';
import { signalsFrom } from './oracles.js';
import { portableUrl, scenariosFromPlanner, smokePlan } from './plan.js';
import { fingerprint, normalizeUrl, routePattern } from './routes.js';

const ctx = { env: { baseUrl: 'http://shop.test' }, seed: '01JAAAAAAAAAAAAAAAAAAABCDEF' };

describe('routes', () => {
  it('groups pages by route pattern', () => {
    expect(routePattern('http://shop.test/products/42?x=1')).toBe('/products/:id');
    expect(routePattern('http://shop.test/Users/0f8fad5b-d9cb-469f-a165-70867728950e/orders')).toBe(
      '/users/:id/orders',
    );
    expect(routePattern('http://shop.test/')).toBe('/');
  });

  it('normalises addresses and refuses other schemes', () => {
    expect(normalizeUrl('/about#team', 'http://shop.test/')).toBe('http://shop.test/about');
    expect(normalizeUrl('javascript:alert(1)')).toBeUndefined();
    expect(normalizeUrl('mailto:a@b.c')).toBeUndefined();
  });

  it('fingerprints are stable and distinct', () => {
    expect(fingerprint(['a', 'b'])).toBe(fingerprint(['a', 'b']));
    expect(fingerprint(['a', 'b'])).not.toBe(fingerprint(['ab']));
    expect(fingerprint(['x'])).toHaveLength(32);
  });
});

describe('dsl', () => {
  it('fills in environment values and test data, and keeps secrets as references', () => {
    expect(resolveTemplates('{{env.baseUrl}}/login', ctx)).toBe('http://shop.test/login');
    expect(resolveTemplates('{{fake.email}}', ctx)).toBe('qevritho.test+abcdef@example.com');
    expect(resolveTemplates('{{ secret:login.password }}', ctx)).toBe('{{secret:login.password}}');
    expect(() => resolveTemplates('pre-{{secret:login.password}}', ctx)).toThrow(/whole value/);
    expect(() => resolveTemplates('{{env.missing}}', ctx)).toThrow(/Unknown/);
  });

  it('maps steps to engine calls', () => {
    expect(planStep({ op: 'navigate', url: '{{env.baseUrl}}/' }, ctx)).toEqual({
      kind: 'engine',
      capability: 'browser.navigate',
      input: { url: 'http://shop.test/' },
    });
    expect(
      planStep({ op: 'select', target: { role: 'combobox', name: 'Size' }, value: 'm' }, ctx),
    ).toMatchObject({ capability: 'browser.select', input: { values: ['m'] } });
    expect(
      planStep({ op: 'expect', assert: 'element.text.contains', value: 'Thanks' }, ctx),
    ).toMatchObject({
      capability: 'browser.expect',
      input: { kind: 'textVisible', value: 'Thanks' },
    });
    expect(planStep({ op: 'expect', assert: 'no.console.errors' }, ctx)).toEqual({
      kind: 'issues',
      check: 'console',
    });
    expect(planStep({ op: 'wait', for: 'load', timeoutMs: 1000 }, ctx)).toEqual({ kind: 'noop' });
    expect(planStep({ op: 'click', target: { css: '#buy' } }, ctx).kind).toBe('unsupported');
    expect(
      planStep({ op: 'expect', assert: 'element.count.eq', target: { role: 'row' }, value: 3 }, ctx)
        .kind,
    ).toBe('unsupported');
  });

  it('describes steps without typed values', () => {
    expect(
      describeStep({ op: 'fill', target: { role: 'textbox', name: 'Email' }, value: 'x@y.z' }),
    ).toBe('Type test data into the "Email" textbox');
    expect(
      describeStep({
        op: 'fill',
        target: { role: 'textbox', name: 'Password' },
        value: '{{secret:login.password}}',
      }),
    ).toBe('Type the saved password into the "Password" textbox');
  });
});

describe('oracles', () => {
  const page = 'http://shop.test/products/1';

  it('turns console errors, script errors and HTTP errors into signals', () => {
    const signals = signalsFrom(
      [
        { type: 'console', level: 'error', message: 'Boom at line 12' },
        { type: 'console', level: 'warning', message: 'Deprecated' },
        { type: 'page_error', message: 'TypeError: x is undefined' },
        { type: 'http_error', message: 'Internal', url: 'http://shop.test/api/cart', status: 500 },
        { type: 'http_error', message: 'Not Found', url: page, status: 404 },
        { type: 'request_failed', message: 'net::ERR_ABORTED', url: 'http://shop.test/x' },
        { type: 'blocked', message: 'out of scope' },
      ],
      page,
    );
    expect(signals.map((s) => [s.category, s.severity])).toEqual([
      ['console', 'low'],
      ['functional', 'medium'],
      ['network', 'high'],
      ['navigation', 'medium'],
    ]);
  });

  it('gives the same key to the same problem on another example of the route', () => {
    const a = signalsFrom([{ type: 'console', level: 'error', message: 'Bad id 12' }], page);
    const b = signalsFrom(
      [{ type: 'console', level: 'error', message: 'Bad id 97' }],
      'http://shop.test/products/2',
    );
    expect(a[0]?.key).toBe(b[0]?.key);
  });
});

describe('plan', () => {
  const planCtx = {
    baseUrl: 'http://shop.test/',
    secretNames: ['login.username'],
    maxScenarios: 2,
    maxSteps: 5,
  };
  const step = (s: Record<string, unknown>) => ({
    op: 'navigate',
    url: '',
    role: '',
    name: '',
    text: '',
    value: '',
    key: '',
    assert: '',
    checked: false,
    ...s,
  });

  it('keeps addresses on the site portable', () => {
    expect(portableUrl('/cart', 'http://shop.test/')).toBe('{{env.baseUrl}}/cart');
    expect(portableUrl('http://shop.test/a?b=1', 'http://shop.test')).toBe('{{env.baseUrl}}/a?b=1');
    expect(portableUrl('http://other.test/', 'http://shop.test/')).toBe('http://other.test/');
  });

  it('validates planner scenarios and drops unusable ones', () => {
    const { scenarios, dropped } = scenariosFromPlanner(
      {
        summary: 's',
        scenarios: [
          {
            title: 'Good',
            category: 'Functional Search',
            priority: 'high',
            steps: [
              step({ op: 'click', role: 'button', name: 'Search' }),
              step({ op: 'expect', assert: '' }),
              step({
                op: 'fill',
                role: 'textbox',
                name: 'User',
                value: '{{secret:login.username}}',
              }),
            ],
          },
          {
            title: 'Unknown secret',
            category: 'auth',
            priority: 'high',
            steps: [step({ op: 'fill', role: 'textbox', name: 'P', value: '{{secret:other}}' })],
          },
          { title: 'Bad step', category: 'x', priority: 'low', steps: [{ op: 'explode' }] },
          { title: 'Over limit', category: 'x', priority: 'low', steps: [step({ url: '/' })] },
        ],
      },
      planCtx,
    );
    expect(scenarios).toHaveLength(2);
    expect(scenarios[0]?.category).toBe('functional_search');
    // A navigate step is added first when the plan forgot it; the empty check is dropped.
    expect(scenarios[0]?.steps.map((s) => s.op)).toEqual(['navigate', 'click', 'fill']);
    expect(dropped).toHaveLength(2);
  });

  it('builds a smoke plan from the explored pages', () => {
    const docs = smokePlan(
      [
        {
          route: '/',
          url: 'http://shop.test/',
          title: 'Home',
          kind: 'home',
          features: [],
          forms: [],
          elements: [],
        },
      ],
      planCtx,
    );
    expect(docs[0]?.steps.map((s) => s.op)).toEqual(['navigate', 'expect', 'expect', 'expect']);
    expect(docs[0]?.priority).toBe('high');
  });
});
