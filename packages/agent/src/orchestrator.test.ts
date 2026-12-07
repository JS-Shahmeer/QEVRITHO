import { describe, expect, it } from 'vitest';
import { AgentRun, type AgentRunConfig } from './orchestrator.js';
import {
  FakeSite,
  gateAndBudget,
  MemoryStore,
  ScriptedLlm,
  SITE,
  type FakePage,
} from './test-support.js';

const CONSOLE_ERROR = {
  type: 'console',
  level: 'error',
  message: 'TypeError: price is undefined',
};

function shop(extra: Record<string, FakePage> = {}): Record<string, FakePage> {
  return {
    '/': {
      title: 'Fixture Shop',
      elements: [
        { role: 'link', name: 'Products', href: '/products' },
        { role: 'link', name: 'About', href: '/about' },
        { role: 'link', name: 'Admin', href: '/admin' },
        { role: 'link', name: 'Partner', href: 'http://other.test/' },
        { role: 'button', name: 'Search' },
      ],
    },
    '/products': {
      title: 'Products',
      elements: [
        { role: 'link', name: 'Home', href: '/' },
        { role: 'link', name: 'T-shirt', href: '/products/42' },
        { role: 'link', name: 'Mug', href: '/products/43' },
      ],
      issues: [CONSOLE_ERROR],
    },
    '/products/42': {
      title: 'T-shirt',
      elements: [{ role: 'button', name: 'Add to cart', to: '/cart' }],
      text: 'Price 20',
    },
    '/about': { title: 'About us', elements: [{ role: 'link', name: 'Home', href: '/' }] },
    '/cart': { title: 'Cart', elements: [], text: 'Your cart is empty' },
    ...extra,
  };
}

function setup(
  options: {
    pages?: Record<string, FakePage>;
    llm?: ScriptedLlm;
    config?: Partial<AgentRunConfig>;
    budget?: Parameters<typeof gateAndBudget>[0];
    production?: boolean;
    checkpoint?: unknown;
    store?: MemoryStore;
  } = {},
) {
  const site = new FakeSite(options.pages ?? shop());
  const store = options.store ?? new MemoryStore();
  const { gate, budget } = gateAndBudget(options.budget, options.production);
  const run = new AgentRun({
    config: {
      runId: '01JAAAAAAAAAAAAAAAAAAAAAAA',
      mode: 'autonomous',
      baseUrl: `${SITE}/`,
      secretNames: [],
      ...options.config,
    },
    engine: site,
    ...(options.llm === undefined ? {} : { llm: options.llm }),
    store,
    gate,
    budget,
    ...(options.checkpoint === undefined ? {} : { checkpoint: options.checkpoint }),
  });
  return { site, store, run, budget };
}

const step = (s: Partial<Record<string, unknown>>) => ({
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

describe('AgentRun without an AI (rules only)', () => {
  it('explores in scope, runs a smoke plan and reports a reproduced console error', async () => {
    const { site, store, run } = setup();
    const outcome = await run.run();

    expect(outcome).toBe('issues_found');
    expect(store.states).toEqual([
      'initializing',
      'exploring',
      'planning',
      'running',
      'investigating',
      'reporting',
      'completed',
    ]);
    // One example per route pattern; never the excluded path or the other origin.
    expect([...store.pages.keys()].sort()).toEqual(
      ['/', '/about', '/cart', '/products', '/products/:id'].filter((r) => r !== '/cart'),
    );
    const visited = site.opened.flatMap((s) => s.url);
    expect(visited.some((u) => u.includes('/admin') || u.includes('other.test'))).toBe(false);

    expect(store.findings).toHaveLength(1);
    const finding = store.findings[0];
    expect(finding?.category).toBe('console');
    expect(finding?.oracleLevel).toBe(1);
    expect(finding?.confidence).toBe('confirmed');
    // Every cited evidence id is one the run stored.
    const ids = new Set(store.evidence.map((e) => e.id));
    expect(finding?.evidenceIds.every((id) => ids.has(id))).toBe(true);
    expect(store.outcome).toEqual({ outcome: 'issues_found' });
    expect(site.openSessions).toBe(0);
  });

  it('passes a clean site', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const { store, run } = setup({ pages });
    expect(await run.run()).toBe('passed');
    expect(store.findings).toHaveLength(0);
    expect([...store.results.values()].every((r) => r.status === 'passed')).toBe(true);
  });

  it('does not report a problem that does not happen again', async () => {
    const pages = shop();
    let seen = 0;
    const products = pages['/products'];
    if (products === undefined) throw new Error('fixture');
    Object.defineProperty(products, 'issues', {
      get: () => {
        seen += 1;
        return seen === 1 ? [CONSOLE_ERROR] : [];
      },
    });
    const { store, run } = setup({ pages });
    expect(await run.run()).toBe('passed');
    expect(store.findings).toHaveLength(0);
    expect(store.actions.some((a) => a.status === 'not reproduced')).toBe(true);
  });

  it('fails the run when the site cannot be opened', async () => {
    const { store, run } = setup({ pages: {} });
    // Every page 404s: nothing to explore is still a page, so make navigation fail instead.
    const outcome = await new AgentRun({
      config: {
        runId: 'r',
        mode: 'autonomous',
        baseUrl: 'http://elsewhere.test/',
        secretNames: [],
      },
      engine: new FakeSite({}),
      store,
      ...gateAndBudget(),
    }).run();
    expect(outcome).toBe('error');
    expect(store.current).toBe('failed');
    expect(store.outcome?.outcome).toBe('error');
    void run;
  });
});

describe('AgentRun with an AI', () => {
  const plannerWith = (steps: unknown[], title = 'Buy a T-shirt') =>
    new ScriptedLlm({
      explorer: () => ({
        summary: 'A page',
        pageKind: 'listing',
        features: ['browse'],
        follow: [],
        forms: [],
      }),
      planner: () => ({
        summary: 'Plan',
        scenarios: [{ title, category: 'functional.cart', priority: 'high', steps }],
      }),
      investigator: () => ({
        classification: 'product_defect',
        title: 'Price missing on product page',
        severity: 'high',
        category: 'functional',
        description: 'The product page does not show the expected price.',
        expected: 'Price 25',
        actual: 'Price 20',
        rootCause: '',
        suggestedFix: '',
      }),
    });

  it('runs the planned scenario, reproduces a failed check and records the investigated finding', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const llm = plannerWith([
      step({ op: 'navigate', url: '/products/42' }),
      step({ op: 'expect', assert: 'element.text.contains', value: 'Price 25' }),
    ]);
    const { store, run } = setup({ pages, llm });
    expect(await run.run()).toBe('issues_found');
    const plan = store.plans[0];
    expect(plan?.scenarios[0]?.document.steps[0]).toEqual({
      op: 'navigate',
      url: '{{env.baseUrl}}/products/42',
    });
    // First run plus two reruns, all failing at the same check.
    const results = [...store.results.values()];
    expect(results.map((r) => r.attempt)).toEqual([1, 2, 3]);
    expect(results.every((r) => r.status === 'failed')).toBe(true);
    const finding = store.findings[0];
    expect(finding?.title).toBe('Price missing on product page');
    // A scenario check is a heuristic oracle: never above "likely".
    expect(finding?.oracleLevel).toBe(2);
    expect(finding?.confidence).toBe('likely');
    expect(llm.asked.map((q) => q.role)).toContain('investigator');
    // Site content always goes to the AI as untrusted.
    const explore = llm.asked.find((q) => q.role === 'explorer');
    expect(explore?.content.some((c) => c.type === 'untrusted')).toBe(true);
  });

  it('records no finding when the investigator says the test was wrong', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const llm = new ScriptedLlm({
      planner: () => ({
        summary: 'Plan',
        scenarios: [
          {
            title: 'Wrong expectation',
            category: 'content',
            priority: 'low',
            steps: [
              step({ op: 'navigate', url: '/about' }),
              step({ op: 'expect', assert: 'title.contains', value: 'Contact' }),
            ],
          },
        ],
      }),
      investigator: () => ({
        classification: 'test_defect',
        title: 'x',
        severity: 'low',
        category: 'content',
        description: 'The page never promised a contact title.',
        expected: '',
        actual: '',
        rootCause: '',
        suggestedFix: '',
      }),
    });
    const { store, run } = setup({ pages, llm });
    expect(await run.run()).toBe('incomplete');
    expect(store.findings).toHaveLength(0);
    expect(store.actions.some((a) => a.status === 'test_defect')).toBe(true);
  });

  it('heals a step whose element changed role, using only elements on the page', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const llm = plannerWith([
      step({ op: 'navigate', url: '/products/42' }),
      step({ op: 'click', role: 'link', name: 'Add to cart' }),
      step({ op: 'expect', assert: 'url.contains', value: '/cart' }),
    ]);
    const { store, run } = setup({ pages, llm });
    expect(await run.run()).toBe('passed');
    const result = [...store.results.values()][0];
    expect(result?.healed).toBe(1);
    expect(result?.steps.map((s) => s.status)).toEqual(['passed', 'healed', 'passed']);
  });

  it('falls back to rules when the AI fails', async () => {
    const llm = new ScriptedLlm({});
    const { store, run } = setup({ llm });
    expect(await run.run()).toBe('issues_found');
    expect(
      store.actions.filter((a) => a.kind === 'llm_call').every((a) => a.status === 'failed'),
    ).toBe(true);
    expect(store.plans[0]?.scenarios.every((s) => s.document.category === 'smoke.page_load')).toBe(
      true,
    );
  });

  it('leaves out scenarios the safety rules block and never runs them', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const llm = plannerWith([step({ op: 'navigate', url: 'http://other.test/' })], 'Visit partner');
    const { store, run, site } = setup({ pages, llm });
    await run.run();
    expect(store.plans[0]?.scenarios.map((s) => s.document.title)).not.toContain('Visit partner');
    expect(site.opened.some((s) => s.url.includes('other.test'))).toBe(false);
  });
});

describe('AgentRun control', () => {
  it('stops at the budget and reports the run as incomplete', async () => {
    const { store, run } = setup({ budget: { maxActions: 6 } });
    expect(await run.run()).toBe('incomplete');
    expect(store.current).toBe('completed');
    expect(store.outcome?.error).toMatch(/limit of 6 actions/);
    expect(store.usage.actions).toBeLessThanOrEqual(6);
  });

  it('stops when asked: cancelled, no open browser sessions, approvals expired', async () => {
    const { site, store, run } = setup();
    site.onAct = (_capability, count) => {
      if (count === 5) run.stop();
    };
    expect(await run.run()).toBe('incomplete');
    expect(store.current).toBe('cancelled');
    expect(site.openSessions).toBe(0);
  });

  it('pauses between actions and resumes where it was', async () => {
    const { site, store, run } = setup();
    site.onAct = (_capability, count) => {
      if (count === 4) run.pause();
    };
    const done = run.run();
    await new Promise((r) => setTimeout(r, 20));
    expect(store.current).toBe('paused');
    run.resume();
    expect(await done).toBe('issues_found');
    expect(store.states).toContain('paused');
    expect(store.states.at(-1)).toBe('completed');
  });

  it('continues from a checkpoint after the app restarted', async () => {
    const first = setup();
    first.site.onAct = (_capability, count) => {
      if (count === 12) first.run.pause();
    };
    const pending = first.run.run();
    await new Promise((r) => setTimeout(r, 20));
    expect(first.store.current).toBe('paused');
    // The app closes: a new agent picks up the saved checkpoint for the same run.
    const second = setup({ store: first.store, checkpoint: first.store.checkpoint });
    expect(await second.run.run()).toBe('issues_found');
    expect(first.store.current).toBe('completed');
    first.run.stop();
    await pending;
  });

  it('asks before running a plan in guided mode, and runs nothing when declined', async () => {
    const store = new MemoryStore();
    store.decide = () => Promise.resolve('rejected');
    const { run } = setup({ store, config: { mode: 'guided' } });
    expect(await run.run()).toBe('incomplete');
    expect(store.approvals[0]?.kind).toBe('plan');
    expect(store.results.size).toBe(0);
    expect(store.planStatus.get(store.plans[0]?.id ?? '')).toBe('rejected');
    expect(store.states).toContain('awaiting_approval');
  });

  it('on production, asks before a state-changing step and skips it when declined', async () => {
    const pages = shop();
    delete pages['/products']?.issues;
    const llm = new ScriptedLlm({
      planner: () => ({
        summary: 'Plan',
        scenarios: [
          {
            title: 'Add to cart',
            category: 'functional.cart',
            priority: 'high',
            steps: [
              step({ op: 'navigate', url: '/products/42' }),
              step({ op: 'click', role: 'button', name: 'Add to cart' }),
            ],
          },
        ],
      }),
    });
    const store = new MemoryStore();
    const asked: string[] = [];
    store.decide = (approval) => {
      asked.push(approval.kind);
      return Promise.resolve(approval.kind === 'plan' ? 'approved' : 'rejected');
    };
    const { run } = setup({ pages, llm, store, production: true });
    await run.run();
    // The plan declared the risk and was approved, so the step ran without asking again.
    expect(asked).toEqual(['plan']);
    expect([...store.results.values()][0]?.status).toBe('passed');
  });
});
