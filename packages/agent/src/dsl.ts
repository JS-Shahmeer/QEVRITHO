import { parseTemplateRefs, type Step, type Target } from '@qevritho/contracts';

/**
 * Scenario DSL → engine calls (AI_AGENT_ARCHITECTURE §5). Scenarios replay without an LLM: everything
 * here is deterministic. Secrets stay as `{{secret:NAME}}` references; the engine worker resolves
 * them through main, so no value ever passes through the agent.
 */

export interface TemplateContext {
  env: Readonly<Record<string, string>>;
  /** Fixed per run, so a rerun types the same test data. */
  seed: string;
}

const SECRET_ONLY = /^\{\{\s*secret:([a-zA-Z][\w.-]*)\s*\}\}$/;

function fake(generator: string, seed: string): string {
  const tag = seed.slice(-6).toLowerCase();
  switch (generator) {
    case 'email':
      return `qevritho.test+${tag}@example.com`;
    case 'firstName':
      return 'Alex';
    case 'lastName':
      return 'Tester';
    case 'name':
    case 'fullName':
      return 'Alex Tester';
    case 'phone':
      return '+15550100';
    case 'number':
      return '42';
    case 'word':
      return 'qevritho';
    case 'text':
    case 'sentence':
      return `QEVRITHO test entry ${tag}`;
    case 'username':
      return `qev_${tag}`;
    case 'url':
      return 'https://example.com/';
    default:
      throw new Error(`Unknown test data "{{fake.${generator}}}".`);
  }
}

/**
 * Fills in `{{env.*}}` and `{{fake.*}}`. A secret is only allowed as the whole value (the engine
 * fills it without it ever being part of a longer string); it is returned unchanged.
 */
export function resolveTemplates(value: string, ctx: TemplateContext): string {
  if (SECRET_ONLY.test(value)) return value.replace(/\s+/g, '');
  const refs = parseTemplateRefs(value);
  if (refs.some((r) => r.kind === 'secret')) {
    throw new Error('A secret can only be used as a whole value.');
  }
  return value.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_all, body: string) => {
    if (body.startsWith('env.')) {
      const found = ctx.env[body.slice(4)];
      if (found === undefined) throw new Error(`Unknown environment value "{{${body}}}".`);
      return found;
    }
    return fake(body.slice(5), ctx.seed);
  });
}

/** The secret name when the value is exactly a secret reference. */
export function secretNameOf(value: string): string | undefined {
  return SECRET_ONLY.exec(value)?.[1];
}

export type EngineTarget = { role: string; name?: string } | { text: string } | { label: string };

/** A DSL target in the engine's terms. testId, css, nth and within are not supported in M1. */
export function engineTarget(target: Target): EngineTarget {
  if (
    target.within !== undefined ||
    target.nth !== undefined ||
    (target.role === undefined && target.text === undefined)
  ) {
    throw new Error('This target needs a role or visible text (test ids and CSS come later).');
  }
  if (target.role !== undefined) {
    return {
      role: target.role,
      ...(target.name === undefined || target.name === '' ? {} : { name: target.name }),
    };
  }
  return { text: target.text ?? '' };
}

export type StepPlan =
  | { kind: 'engine'; capability: string; input: Record<string, unknown> }
  /** Checked from the issues the page collected since the scenario started. */
  | { kind: 'issues'; check: 'console' | 'requests' }
  | { kind: 'noop' }
  | { kind: 'unsupported'; reason: string };

/** How a step runs. Throws only for invalid templates; unsupported steps say why. */
export function planStep(step: Step, ctx: TemplateContext): StepPlan {
  const engine = (capability: string, input: Record<string, unknown>): StepPlan => ({
    kind: 'engine',
    capability,
    input,
  });
  try {
    switch (step.op) {
      case 'navigate':
        return engine('browser.navigate', { url: resolveTemplates(step.url, ctx) });
      case 'click':
      case 'submit':
        return engine('browser.click', { target: engineTarget(step.target) });
      case 'hover':
        return engine('browser.hover', { target: engineTarget(step.target) });
      case 'fill':
        return engine('browser.fill', {
          target: engineTarget(step.target),
          value: resolveTemplates(step.value, ctx),
        });
      case 'select':
        return engine('browser.select', {
          target: engineTarget(step.target),
          values: [resolveTemplates(step.value, ctx)],
        });
      case 'check':
        return engine('browser.check', {
          target: engineTarget(step.target),
          checked: step.checked,
        });
      case 'press':
        return engine('browser.press', { key: step.key });
      case 'wait':
        if (step.for !== 'element') return { kind: 'noop' };
        if (step.target === undefined) return { kind: 'noop' };
        return engine('browser.expect', { kind: 'visible', target: engineTarget(step.target) });
      case 'expect':
        return planExpect(step, ctx);
    }
  } catch (error) {
    return { kind: 'unsupported', reason: (error as Error).message };
  }
}

function planExpect(step: Extract<Step, { op: 'expect' }>, ctx: TemplateContext): StepPlan {
  const value = step.value === undefined ? '' : resolveTemplates(String(step.value), ctx);
  const needValue = (): string => {
    if (value === '') throw new Error(`"${step.assert}" needs a value.`);
    return value;
  };
  const needTarget = (): EngineTarget => {
    if (step.target === undefined) throw new Error(`"${step.assert}" needs a target.`);
    return engineTarget(step.target);
  };
  switch (step.assert) {
    case 'url.contains':
    case 'url.equals':
      return {
        kind: 'engine',
        capability: 'browser.expect',
        input: { kind: 'urlContains', value: needValue() },
      };
    case 'title.contains':
      return {
        kind: 'engine',
        capability: 'browser.expect',
        input: { kind: 'titleContains', value: needValue() },
      };
    case 'element.visible':
      return {
        kind: 'engine',
        capability: 'browser.expect',
        input: { kind: 'visible', target: needTarget() },
      };
    case 'element.hidden':
      return {
        kind: 'engine',
        capability: 'browser.expect',
        input: { kind: 'hidden', target: needTarget() },
      };
    case 'element.text.contains':
      return {
        kind: 'engine',
        capability: 'browser.expect',
        input: { kind: 'textVisible', value: needValue() },
      };
    case 'no.console.errors':
      return { kind: 'issues', check: 'console' };
    case 'no.failed.requests':
      return { kind: 'issues', check: 'requests' };
    case 'element.enabled':
    case 'element.count.gte':
    case 'element.count.eq':
      return {
        kind: 'unsupported',
        reason: `"${step.assert}" checks are not supported by the browser engine yet.`,
      };
  }
}

function targetText(target: Target | undefined): string {
  if (target === undefined) return 'the page';
  if (target.role !== undefined) {
    return target.name === undefined || target.name === ''
      ? `the ${target.role}`
      : `the "${target.name}" ${target.role}`;
  }
  if (target.text !== undefined) return `"${target.text}"`;
  return 'an element';
}

/** Plain words for a step, for the timeline and repro steps. Typed values are never shown. */
export function describeStep(step: Step): string {
  if (step.note !== undefined && step.note !== '') return step.note;
  switch (step.op) {
    case 'navigate':
      return `Open ${step.url.replace(/\{\{\s*env\.baseUrl\s*\}\}/, '') || '/'}`;
    case 'click':
      return `Click ${targetText(step.target)}`;
    case 'submit':
      return `Submit with ${targetText(step.target)}`;
    case 'hover':
      return `Hover over ${targetText(step.target)}`;
    case 'fill': {
      const secret = secretNameOf(step.value);
      return secret === undefined
        ? `Type test data into ${targetText(step.target)}`
        : `Type the saved ${secret.replace(/^login\./, '')} into ${targetText(step.target)}`;
    }
    case 'select':
      return `Choose an option in ${targetText(step.target)}`;
    case 'check':
      return `${step.checked ? 'Tick' : 'Untick'} ${targetText(step.target)}`;
    case 'press':
      return `Press ${step.key}`;
    case 'wait':
      return step.for === 'element' ? `Wait for ${targetText(step.target)}` : 'Wait for the page';
    case 'expect':
      return expectText(step);
  }
}

function expectText(step: Extract<Step, { op: 'expect' }>): string {
  const value = step.value === undefined ? '' : String(step.value);
  switch (step.assert) {
    case 'url.equals':
    case 'url.contains':
      return `Check the address contains "${value}"`;
    case 'title.contains':
      return `Check the title contains "${value}"`;
    case 'element.visible':
      return `Check ${targetText(step.target)} is visible`;
    case 'element.hidden':
      return `Check ${targetText(step.target)} is hidden`;
    case 'element.enabled':
      return `Check ${targetText(step.target)} is enabled`;
    case 'element.text.contains':
      return `Check the page shows "${value}"`;
    case 'element.count.gte':
    case 'element.count.eq':
      return `Check how many ${targetText(step.target)} there are`;
    case 'no.console.errors':
      return 'Check there are no console errors';
    case 'no.failed.requests':
      return 'Check no requests failed';
  }
}

/** A short description of a target for healing and approval cards. */
export function targetOfStep(step: Step): Target | undefined {
  return 'target' in step ? step.target : undefined;
}
