import {
  FindingCategory,
  SCENARIO_DSL_VERSION,
  ScenarioDocument,
  Step,
  type RiskClass,
} from '@qevritho/contracts';
import { secretNameOf } from './dsl.js';
import { PlannerStep, type MapPage, type PlannerAnswer } from './llm.js';
import { trimBaseUrl } from './routes.js';

/**
 * Turns the planner's answer into validated scenario documents, and builds the rule-based smoke plan
 * used when no AI is available or its plan is unusable.
 */

export interface PlanContext {
  baseUrl: string;
  secretNames: readonly string[];
  maxScenarios: number;
  maxSteps: number;
}

const CATEGORY = /^[a-z_]+(\.[a-z_]+)*$/;

function category(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z_.]+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._]+|[._]+$/g, '');
  return CATEGORY.test(cleaned) ? cleaned : 'functional';
}

/** A path or address from the planner as a portable `{{env.baseUrl}}…` URL when it is on the site. */
export function portableUrl(raw: string, baseUrl: string): string {
  const base = trimBaseUrl(baseUrl);
  const value = raw.trim();
  if (value === '' || value === '/') return '{{env.baseUrl}}/';
  if (value.startsWith('{{env.baseUrl}}')) return value;
  let url: URL;
  try {
    url = new URL(value, `${base}/`);
  } catch {
    return '{{env.baseUrl}}/';
  }
  const baseUrlObj = new URL(`${base}/`);
  if (url.origin !== baseUrlObj.origin) return url.href;
  const basePath = baseUrlObj.pathname.replace(/\/$/, '');
  const path = `${url.pathname}${url.search}`;
  return path.startsWith(basePath)
    ? `{{env.baseUrl}}${path.slice(basePath.length) || '/'}`
    : `${url.origin}${path}`;
}

function toStep(raw: PlannerStep, ctx: PlanContext): Step | undefined {
  const target =
    raw.role !== ''
      ? { role: raw.role, ...(raw.name === '' ? {} : { name: raw.name }) }
      : raw.text !== ''
        ? { text: raw.text }
        : undefined;
  let candidate: unknown;
  switch (raw.op) {
    case 'navigate':
      candidate = { op: 'navigate', url: portableUrl(raw.url, ctx.baseUrl) };
      break;
    case 'click':
    case 'hover':
      candidate = { op: raw.op, target };
      break;
    case 'fill': {
      const secret = secretNameOf(raw.value);
      if (secret !== undefined && !ctx.secretNames.includes(secret)) return undefined;
      if (secret === undefined && raw.value.includes('{{secret:')) return undefined;
      candidate = { op: 'fill', target, value: raw.value };
      break;
    }
    case 'select':
      candidate = { op: 'select', target, value: raw.value };
      break;
    case 'check':
      candidate = { op: 'check', target, checked: raw.checked };
      break;
    case 'press':
      candidate = { op: 'press', key: raw.key === '' ? 'Enter' : raw.key };
      break;
    case 'expect':
      if (raw.assert === '') return undefined;
      candidate = {
        op: 'expect',
        assert: raw.assert,
        ...(target === undefined ? {} : { target }),
        ...(raw.value === '' ? {} : { value: raw.value }),
      };
      break;
    default:
      return undefined;
  }
  const parsed = Step.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Validates every scenario. A scenario with an action step that can't be used is left out (running
 * half of it would test something else); an unusable check is only dropped. Risk is set later, by
 * the safety rules.
 */
export function scenariosFromPlanner(
  answer: PlannerAnswer,
  ctx: PlanContext,
): { scenarios: ScenarioDocument[]; dropped: string[] } {
  const scenarios: ScenarioDocument[] = [];
  const dropped: string[] = [];
  for (const raw of answer.scenarios) {
    if (scenarios.length >= ctx.maxScenarios) {
      dropped.push(`${raw.title} (over the limit of ${String(ctx.maxScenarios)} scenarios)`);
      continue;
    }
    const steps: Step[] = [];
    let broken = false;
    for (const rawStep of raw.steps.slice(0, ctx.maxSteps)) {
      const parsedRaw = PlannerStep.safeParse(rawStep);
      if (!parsedRaw.success) {
        broken = true;
        break;
      }
      const step = toStep(parsedRaw.data, ctx);
      if (step === undefined) {
        if (parsedRaw.data.op === 'expect') continue;
        broken = true;
        break;
      }
      steps.push(step);
    }
    if (broken || steps.length === 0) {
      dropped.push(`${raw.title || 'Untitled scenario'} (a step could not be used)`);
      continue;
    }
    if (steps[0]?.op !== 'navigate') steps.unshift({ op: 'navigate', url: '{{env.baseUrl}}/' });
    const doc = ScenarioDocument.safeParse({
      dsl: SCENARIO_DSL_VERSION,
      title: raw.title.trim() === '' ? 'Untitled scenario' : raw.title.trim(),
      category: category(raw.category),
      priority: raw.priority,
      risk: 'safe',
      steps,
      tags: ['agent'],
    });
    if (doc.success) scenarios.push(doc.data);
    else dropped.push(`${raw.title} (invalid)`);
  }
  return { scenarios, dropped };
}

/** One "page loads cleanly" scenario per explored page: no AI needed. */
export function smokePlan(pages: readonly MapPage[], ctx: PlanContext): ScenarioDocument[] {
  return pages.slice(0, ctx.maxScenarios).map((page) => {
    const steps: Step[] = [{ op: 'navigate', url: portableUrl(page.url, ctx.baseUrl) }];
    if (page.title.trim() !== '') {
      steps.push({ op: 'expect', assert: 'title.contains', value: page.title.trim().slice(0, 80) });
    }
    steps.push({ op: 'expect', assert: 'no.console.errors' });
    steps.push({ op: 'expect', assert: 'no.failed.requests' });
    return ScenarioDocument.parse({
      dsl: SCENARIO_DSL_VERSION,
      title: `Page loads cleanly: ${page.route}`,
      category: 'smoke.page_load',
      priority: page.route === '/' ? 'high' : 'medium',
      risk: 'safe',
      steps,
      tags: ['agent', 'smoke'],
    });
  });
}

/** The finding category for a scenario's category, e.g. `forms.validation` → `forms`. */
export function findingCategoryOf(scenarioCategory: string): FindingCategory {
  const head = scenarioCategory.split('.')[0] ?? '';
  const parsed = FindingCategory.safeParse(head);
  return parsed.success ? parsed.data : 'functional';
}

export function withRisk(doc: ScenarioDocument, risk: RiskClass): ScenarioDocument {
  return { ...doc, risk };
}
