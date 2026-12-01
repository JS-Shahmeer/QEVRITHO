import { z } from 'zod';
import { Id, RiskClass, Timestamp } from './common.js';

/**
 * Scenario DSL v1 (AI_AGENT_ARCHITECTURE §5, ADR-009).
 *
 * Scenarios are deterministic and replay without an LLM. Targets are semantic (ARIA role + accessible
 * name) with optional fallbacks, so they survive cosmetic page changes.
 */
export const SCENARIO_DSL_VERSION = 'qev-scenario/1' as const;

export const AriaRole = z.enum([
  'button',
  'link',
  'textbox',
  'searchbox',
  'checkbox',
  'radio',
  'combobox',
  'listbox',
  'option',
  'menu',
  'menuitem',
  'tab',
  'tabpanel',
  'dialog',
  'heading',
  'img',
  'list',
  'listitem',
  'navigation',
  'main',
  'form',
  'table',
  'row',
  'cell',
  'alert',
  'status',
  'region',
  'switch',
  'slider',
  'spinbutton',
]);
export type AriaRole = z.infer<typeof AriaRole>;

const BaseTarget = z.object({
  role: AriaRole.optional(),
  name: z.string().max(300).optional(),
  /** Match visible text when there is no usable role/name. */
  text: z.string().max(300).optional(),
  testId: z.string().max(200).optional(),
  /** Last-resort fallback. Never the only locator the agent produces when a role/name exists. */
  css: z.string().max(500).optional(),
  /** 0-based index when several elements match. */
  nth: z.number().int().nonnegative().optional(),
});

export type Target = z.infer<typeof BaseTarget> & { within?: Target | undefined };

export const Target: z.ZodType<Target> = BaseTarget.extend({
  within: z.lazy(() => Target).optional(),
}).refine(
  (t) =>
    t.role !== undefined || t.text !== undefined || t.testId !== undefined || t.css !== undefined,
  { error: 'a target needs at least one of role, text, testId or css' },
);

/**
 * Template references allowed inside step values:
 * - `{{env.baseUrl}}` and other environment variables
 * - `{{secret:name}}` resolved only inside the engine worker; never sent to the LLM
 * - `{{fake.email}}` and other generated test data
 */
export const TEMPLATE_PATTERN =
  /\{\{\s*(env\.[a-zA-Z][\w.]*|secret:[a-zA-Z][\w.-]*|fake\.[a-zA-Z][\w.]*)\s*\}\}/g;
const ANY_TEMPLATE = /\{\{[^}]*\}\}/g;

export type TemplateRef =
  | { kind: 'env'; key: string }
  | { kind: 'secret'; name: string }
  | { kind: 'fake'; generator: string };

/** Parse all template references in a value. Throws on malformed `{{...}}` placeholders. */
export function parseTemplateRefs(value: string): TemplateRef[] {
  const all = value.match(ANY_TEMPLATE) ?? [];
  const refs: TemplateRef[] = [];
  for (const placeholder of all) {
    const match = new RegExp(TEMPLATE_PATTERN.source).exec(placeholder);
    const body = match?.[1];
    if (body === undefined) {
      throw new Error(`invalid template placeholder: ${placeholder}`);
    }
    if (body.startsWith('env.')) refs.push({ kind: 'env', key: body.slice(4) });
    else if (body.startsWith('secret:')) refs.push({ kind: 'secret', name: body.slice(7) });
    else refs.push({ kind: 'fake', generator: body.slice(5) });
  }
  return refs;
}

const TemplatedString = z
  .string()
  .max(5000)
  .superRefine((value, ctx) => {
    try {
      parseTemplateRefs(value);
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: (error as Error).message });
    }
  });

export const ExpectAssertion = z.enum([
  'url.equals',
  'url.contains',
  'title.contains',
  'element.visible',
  'element.hidden',
  'element.enabled',
  'element.text.contains',
  'element.count.gte',
  'element.count.eq',
  'no.console.errors',
  'no.failed.requests',
]);
export type ExpectAssertion = z.infer<typeof ExpectAssertion>;

const StepCommon = {
  /** Optional human description shown in reports. */
  note: z.string().max(300).optional(),
};

export const Step = z.discriminatedUnion('op', [
  z.object({ op: z.literal('navigate'), url: TemplatedString, ...StepCommon }),
  z.object({ op: z.literal('click'), target: Target, ...StepCommon }),
  z.object({ op: z.literal('hover'), target: Target, ...StepCommon }),
  z.object({ op: z.literal('fill'), target: Target, value: TemplatedString, ...StepCommon }),
  z.object({ op: z.literal('select'), target: Target, value: TemplatedString, ...StepCommon }),
  z.object({ op: z.literal('check'), target: Target, checked: z.boolean(), ...StepCommon }),
  z.object({ op: z.literal('press'), key: z.string().min(1).max(40), ...StepCommon }),
  z.object({ op: z.literal('submit'), target: Target, ...StepCommon }),
  z.object({
    op: z.literal('wait'),
    for: z.enum(['load', 'networkidle', 'element']),
    target: Target.optional(),
    timeoutMs: z.number().int().positive().max(120_000).default(15_000),
    ...StepCommon,
  }),
  z.object({
    op: z.literal('expect'),
    assert: ExpectAssertion,
    target: Target.optional(),
    value: z.union([z.string().max(2000), z.number()]).optional(),
    ...StepCommon,
  }),
]);
export type Step = z.infer<typeof Step>;
export type StepOp = Step['op'];

export const ScenarioPriority = z.enum(['critical', 'high', 'medium', 'low']);
export type ScenarioPriority = z.infer<typeof ScenarioPriority>;

/** The portable, versioned scenario document (what the agent writes and the runner replays). */
export const ScenarioDocument = z.object({
  dsl: z.literal(SCENARIO_DSL_VERSION),
  title: z.string().trim().min(1).max(200),
  category: z
    .string()
    .regex(/^[a-z_]+(\.[a-z_]+)*$/, 'dotted lowercase category, e.g. functional.search'),
  priority: ScenarioPriority,
  risk: RiskClass,
  steps: z.array(Step).min(1).max(200),
  tags: z.array(z.string().max(50)).max(20).default([]),
});
export type ScenarioDocument = z.infer<typeof ScenarioDocument>;

export const TestScenario = z.object({
  id: Id,
  projectId: Id,
  planId: Id.optional(),
  source: z.enum(['agent', 'user', 'imported']),
  status: z.enum(['active', 'archived']),
  document: ScenarioDocument,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type TestScenario = z.infer<typeof TestScenario>;

/** All secret names referenced by a scenario (used to check they exist before a run starts). */
export function secretRefsInScenario(doc: ScenarioDocument): string[] {
  const names = new Set<string>();
  for (const step of doc.steps) {
    const values: string[] = [];
    if (step.op === 'navigate') values.push(step.url);
    if (step.op === 'fill' || step.op === 'select') values.push(step.value);
    for (const value of values) {
      for (const ref of parseTemplateRefs(value)) {
        if (ref.kind === 'secret') names.add(ref.name);
      }
    }
  }
  return [...names].sort();
}
