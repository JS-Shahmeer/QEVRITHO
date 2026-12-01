import { describe, expect, it } from 'vitest';
import { parseTemplateRefs, ScenarioDocument, secretRefsInScenario, Target } from './scenario.js';

const searchScenario = {
  dsl: 'qev-scenario/1',
  title: 'Search returns results for a known product',
  category: 'functional.search',
  priority: 'high',
  risk: 'safe',
  steps: [
    { op: 'navigate', url: '{{env.baseUrl}}/' },
    { op: 'fill', target: { role: 'searchbox', name: 'Search' }, value: 'lamp' },
    { op: 'press', key: 'Enter' },
    { op: 'expect', assert: 'url.contains', value: 'search' },
    {
      op: 'expect',
      assert: 'element.count.gte',
      target: { role: 'listitem', within: { role: 'list', name: 'Results' } },
      value: 1,
    },
  ],
};

describe('ScenarioDocument', () => {
  it('parses the reference scenario from AI_AGENT_ARCHITECTURE §5', () => {
    const parsed = ScenarioDocument.parse(searchScenario);
    expect(parsed.steps).toHaveLength(5);
    expect(parsed.tags).toEqual([]);
  });

  it('rejects an unknown DSL version', () => {
    expect(ScenarioDocument.safeParse({ ...searchScenario, dsl: 'qev-scenario/2' }).success).toBe(
      false,
    );
  });

  it('rejects unknown step operations', () => {
    const bad = { ...searchScenario, steps: [{ op: 'executeScript', code: 'alert(1)' }] };
    expect(ScenarioDocument.safeParse(bad).success).toBe(false);
  });

  it('rejects malformed template placeholders', () => {
    const bad = { ...searchScenario, steps: [{ op: 'navigate', url: '{{process.env.HOME}}' }] };
    expect(ScenarioDocument.safeParse(bad).success).toBe(false);
  });

  it('rejects an empty scenario', () => {
    expect(ScenarioDocument.safeParse({ ...searchScenario, steps: [] }).success).toBe(false);
  });
});

describe('Target', () => {
  it('requires at least one locator', () => {
    expect(Target.safeParse({ name: 'Search' }).success).toBe(false);
    expect(Target.safeParse({ role: 'button', name: 'Add to cart' }).success).toBe(true);
  });

  it('validates nested within targets', () => {
    expect(Target.safeParse({ role: 'button', within: { name: 'no locator' } }).success).toBe(
      false,
    );
  });
});

describe('template references', () => {
  it('parses env, secret and fake references', () => {
    expect(
      parseTemplateRefs('{{env.baseUrl}}/login?u={{secret:login.user}}&e={{fake.email}}'),
    ).toEqual([
      { kind: 'env', key: 'baseUrl' },
      { kind: 'secret', name: 'login.user' },
      { kind: 'fake', generator: 'email' },
    ]);
  });

  it('returns nothing for plain text', () => {
    expect(parseTemplateRefs('just a lamp')).toEqual([]);
  });

  it('lists the secrets a scenario needs', () => {
    const login = ScenarioDocument.parse({
      ...searchScenario,
      title: 'Login',
      category: 'functional.auth',
      risk: 'sensitive',
      steps: [
        { op: 'navigate', url: '{{env.baseUrl}}/login' },
        {
          op: 'fill',
          target: { role: 'textbox', name: 'Email' },
          value: '{{secret:customer.email}}',
        },
        {
          op: 'fill',
          target: { role: 'textbox', name: 'Password' },
          value: '{{secret:customer.password}}',
        },
        { op: 'submit', target: { role: 'button', name: 'Sign in' } },
      ],
    });
    expect(secretRefsInScenario(login)).toEqual(['customer.email', 'customer.password']);
  });
});
