import {
  canTransitionRun,
  EMPTY_RUN_USAGE,
  RunBudget,
  STRICT_PERMISSIONS,
  type Approval,
  type EngineResult,
  type Evidence,
  type EvidenceDraft,
  type Finding,
  type RunOutcome,
  type RunState,
  type RunUsage,
  type ScenarioDocument,
  type TestPlanDetail,
} from '@qevritho/contracts';
import { BudgetMeter, SafetyGate } from '@qevritho/safety';
import type {
  ActionNote,
  AgentEngine,
  AgentEngineSession,
  AgentLlm,
  FindingDraft,
  LlmAnswer,
  LlmQuestion,
  RunStore,
  StepRecord,
} from './ports.js';

/** Test doubles for the agent's ports: a scripted website, an in-memory store and a scripted AI. */

export const SITE = 'http://shop.test';

export interface FakePage {
  title: string;
  /** Accessibility snapshot lines, without refs (added automatically). */
  elements: { role: string; name: string; href?: string; to?: string; issues?: FakeIssue[] }[];
  /** Visible text for `textVisible` checks. */
  text?: string;
  status?: number;
  issues?: FakeIssue[];
}

export interface FakeIssue {
  type: string;
  message: string;
  url?: string;
  status?: number;
  level?: string;
}

const ok = (data: unknown, evidence: EvidenceDraft[] = []): EngineResult => ({
  status: 'ok',
  data,
  evidence,
  timings: { startedAt: 0, durationMs: 1 },
});

const fail = (kind: 'target_not_found' | 'cancelled' | 'network_failure', message: string) =>
  ({ status: 'error', kind, message, retryable: false, evidence: [] }) as EngineResult;

export class FakeSite implements AgentEngine {
  readonly browser = 'chromium';
  readonly viewport = '1366x768';
  readonly opened: FakeSession[] = [];
  /** Called before every action; tests use it to pause or stop at a given point. */
  onAct: ((capability: string, count: number) => void) | undefined;
  actions = 0;

  constructor(readonly pages: Record<string, FakePage>) {}

  open(): Promise<AgentEngineSession> {
    const session = new FakeSession(this);
    this.opened.push(session);
    return Promise.resolve(session);
  }

  get openSessions(): number {
    return this.opened.filter((s) => !s.closed).length;
  }
}

export class FakeSession implements AgentEngineSession {
  url = 'about:blank';
  closed = false;
  #pending: FakeIssue[] = [];
  #shots = 0;

  constructor(private readonly site: FakeSite) {}

  #page(): FakePage | undefined {
    return this.site.pages[new URL(this.url).pathname];
  }

  #goto(url: string): EngineResult {
    const parsed = new URL(url);
    this.url = parsed.href;
    const page = this.site.pages[parsed.pathname];
    if (page === undefined) {
      this.#pending.push({ type: 'http_error', message: 'Not Found', url, status: 404 });
      return ok({ url, status: 404, title: 'Not found' });
    }
    this.#pending.push(...(page.issues ?? []));
    return ok({ url, status: page.status ?? 200, title: page.title });
  }

  snapshot(page: FakePage | undefined): string {
    if (page === undefined) return '- heading "Not found" [level=1] [ref=e1]';
    return page.elements
      .map((e, i) => {
        const line = `- ${e.role} "${e.name}" [ref=e${String(i + 1)}]`;
        return e.href === undefined ? line : `${line}:\n  - /url: ${e.href}`;
      })
      .join('\n');
  }

  act(capability: string, input: unknown, signal: AbortSignal): Promise<EngineResult> {
    this.site.actions += 1;
    this.site.onAct?.(capability, this.site.actions);
    if (signal.aborted) return Promise.resolve(fail('cancelled', 'Cancelled.'));
    const args = input as Record<string, unknown>;
    const page = this.#page.bind(this);
    const target = args['target'] as { role?: string; name?: string; text?: string } | undefined;
    const find = () =>
      page()?.elements.find((e) =>
        target?.role === undefined
          ? e.name === target?.text
          : e.role === target.role && (target.name === undefined || e.name === target.name),
      );
    switch (capability) {
      case 'browser.navigate':
        return Promise.resolve(this.#goto(String(args['url'])));
      case 'browser.pageModel': {
        const issues = this.#pending;
        this.#pending = [];
        return Promise.resolve(
          ok({
            url: this.url,
            title: page()?.title ?? '',
            status: 200,
            snapshot: this.snapshot(page()),
            issues,
          }),
        );
      }
      case 'browser.screenshot':
        this.#shots += 1;
        return Promise.resolve(
          ok({}, [
            { kind: 'screenshot', localPath: `shot-${String(this.#shots)}.png`, mime: 'image/png' },
          ]),
        );
      case 'browser.click': {
        const element = find();
        if (element === undefined) return Promise.resolve(fail('target_not_found', 'No element.'));
        this.#pending.push(...(element.issues ?? []));
        const to = element.to ?? element.href;
        if (to !== undefined) return Promise.resolve(this.#goto(new URL(to, this.url).href));
        return Promise.resolve(ok({}));
      }
      case 'browser.fill':
      case 'browser.select':
      case 'browser.check':
      case 'browser.hover':
        return Promise.resolve(
          find() === undefined ? fail('target_not_found', 'No element.') : ok({}),
        );
      case 'browser.press':
        return Promise.resolve(ok({}));
      case 'browser.expect': {
        const kind = String(args['kind']);
        const value = typeof args['value'] === 'string' ? args['value'] : '';
        const p = page();
        const passed =
          kind === 'titleContains'
            ? (p?.title ?? '').includes(value)
            : kind === 'urlContains'
              ? this.url.includes(value)
              : kind === 'textVisible'
                ? (p?.text ?? '').includes(value) ||
                  (p?.elements ?? []).some((e) => e.name.includes(value))
                : kind === 'visible'
                  ? find() !== undefined
                  : find() === undefined;
        return Promise.resolve(
          passed
            ? ok({})
            : {
                status: 'assertion_failed',
                data: {},
                message: `Expected ${kind} ${value}`.trim(),
                evidence: [],
                timings: { startedAt: 0, durationMs: 1 },
              },
        );
      }
      default:
        return Promise.resolve(ok({}));
    }
  }

  close(): Promise<void> {
    this.closed = true;
    return Promise.resolve();
  }
}

export class MemoryStore implements RunStore {
  current: RunState = 'queued';
  readonly states: RunState[] = [];
  checkpoint: unknown;
  usage: RunUsage = EMPTY_RUN_USAGE;
  outcome: { outcome: RunOutcome; error?: string } | undefined;
  readonly actions: ActionNote[] = [];
  readonly evidence: Evidence[] = [];
  readonly pages = new Map<string, string>();
  readonly plans: TestPlanDetail[] = [];
  readonly planStatus = new Map<string, string>();
  readonly results = new Map<
    string,
    { scenarioId: string; attempt: number; steps: StepRecord[]; status?: string; healed?: number }
  >();
  readonly findings: Finding[] = [];
  readonly approvals: Approval[] = [];
  /** How approvals are answered; default approves everything. */
  decide: (approval: Approval) => Promise<'approved' | 'rejected' | 'expired'> = () =>
    Promise.resolve('approved');
  #ids = 0;

  #id(prefix: string): string {
    this.#ids += 1;
    return `${prefix}${String(this.#ids)}`;
  }

  state(): RunState {
    return this.current;
  }
  transition(to: RunState): void {
    if (!canTransitionRun(this.current, to)) {
      throw new Error(`bad transition ${this.current} → ${to}`);
    }
    this.current = to;
    this.states.push(to);
  }
  saveCheckpoint(checkpoint: unknown): void {
    this.checkpoint = JSON.parse(JSON.stringify(checkpoint)) as unknown;
  }
  setUsage(usage: RunUsage): void {
    this.usage = usage;
  }
  setOutcome(outcome: RunOutcome, error?: string): void {
    this.outcome = { outcome, ...(error === undefined ? {} : { error }) };
  }
  action(note: ActionNote): void {
    this.actions.push(note);
  }
  ingest(drafts: readonly EvidenceDraft[]): Promise<Evidence[]> {
    const stored = drafts.map((d) => this.#evidence(d.kind));
    return Promise.resolve(stored);
  }
  #evidence(kind: Evidence['kind']): Evidence {
    const e = { id: this.#id('ev'), kind } as Evidence;
    this.evidence.push(e);
    return e;
  }
  saveText(kind: Evidence['kind']): Promise<Evidence> {
    return Promise.resolve(this.#evidence(kind));
  }
  upsertPage(page: { routePattern: string }): string {
    const existing = this.pages.get(page.routePattern);
    if (existing !== undefined) return existing;
    const id = this.#id('page');
    this.pages.set(page.routePattern, id);
    return id;
  }
  addEdge(): void {
    // not needed by the tests
  }
  createPlan(summary: string, scenarios: readonly ScenarioDocument[]): TestPlanDetail {
    const id = this.#id('plan');
    const plan = {
      id,
      runId: 'run',
      status: 'draft',
      summary,
      createdAt: 0,
      scenarios: scenarios.map((document) => ({
        id: this.#id('sc'),
        projectId: 'p',
        planId: id,
        source: 'agent',
        status: 'active',
        document,
        createdAt: 0,
        updatedAt: 0,
      })),
    } as TestPlanDetail;
    this.plans.push(plan);
    return plan;
  }
  setPlanStatus(planId: string, status: string): void {
    this.planStatus.set(planId, status);
  }
  startResult(scenarioId: string, attempt: number): string {
    const id = this.#id('tr');
    this.results.set(id, { scenarioId, attempt, steps: [] });
    return id;
  }
  recordStep(testResultId: string, step: StepRecord): string {
    this.results.get(testResultId)?.steps.push(step);
    return this.#id('step');
  }
  finishResult(testResultId: string, result: { status: string; healedSteps: number }): void {
    const r = this.results.get(testResultId);
    if (r !== undefined) {
      r.status = result.status;
      r.healed = result.healedSteps;
    }
  }
  recordFinding(draft: FindingDraft): { finding: Finding; created: boolean } {
    const known = new Set(this.evidence.map((e) => e.id));
    if (draft.evidenceIds.length === 0 || draft.evidenceIds.some((id) => !known.has(id))) {
      throw new Error('finding cites unknown evidence');
    }
    const existing = this.findings.find((f) => f.fingerprint === draft.fingerprint);
    if (existing !== undefined) return { finding: existing, created: false };
    const finding = {
      ...draft,
      id: this.#id('f'),
      displayKey: `QEV-${String(this.findings.length + 1).padStart(4, '0')}`,
      reproSteps: draft.reproSteps.map((description, i) => ({ order: i + 1, description })),
      evidenceIds: [...draft.evidenceIds],
    } as unknown as Finding;
    this.findings.push(finding);
    return { finding, created: true };
  }
  requestApproval(input: {
    kind: Approval['kind'];
    risk: Approval['risk'];
    summary: string;
    reasons: readonly string[];
  }): Approval {
    const approval = {
      id: this.#id('ap'),
      runId: 'run',
      ...input,
      reasons: [...input.reasons],
      status: 'pending',
      createdAt: 0,
    } as Approval;
    this.approvals.push(approval);
    return approval;
  }
  waitForDecision(
    approvalId: string,
    signal: AbortSignal,
  ): Promise<'approved' | 'rejected' | 'expired'> {
    const approval = this.approvals.find((a) => a.id === approvalId);
    if (approval === undefined) return Promise.resolve('expired');
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => {
        reject(new Error('aborted'));
      });
      void this.decide(approval).then(resolve);
    });
  }
  expirePendingApprovals(): void {
    for (const a of this.approvals) if (a.status === 'pending') a.status = 'expired';
  }
}

/** An AI that answers by role from a script; unscripted roles fail (the agent then uses rules). */
export class ScriptedLlm implements AgentLlm {
  readonly asked: LlmQuestion[] = [];
  constructor(private readonly answers: Partial<Record<string, (q: LlmQuestion) => unknown>>) {}

  ask(question: LlmQuestion): Promise<LlmAnswer> {
    this.asked.push(question);
    const answer = this.answers[question.role];
    if (answer === undefined) return Promise.reject(new Error('no answer scripted'));
    return Promise.resolve({
      value: answer(question),
      usage: { inputTokens: 100, outputTokens: 50, costUsd: 0.001 },
    });
  }
}

export function gateAndBudget(
  overrides: Partial<RunBudget> = {},
  isProduction = false,
): { gate: SafetyGate; budget: BudgetMeter } {
  const budget = new BudgetMeter(RunBudget.parse(overrides));
  const gate = new SafetyGate({
    scope: { allowedOrigins: [SITE], excludedPaths: ['/admin'] },
    isProduction,
    permissions: STRICT_PERMISSIONS,
    budget,
  });
  return { gate, budget };
}
