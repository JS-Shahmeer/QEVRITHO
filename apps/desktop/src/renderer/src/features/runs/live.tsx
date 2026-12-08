import {
  isActiveRunState,
  isTerminalRunState,
  type AgentActionRecord,
  type Finding,
  type StepStatus,
  type TestResultRecord,
  type TestResultStatus,
  type TestRun,
} from '@qevritho/contracts';
import { Bug, ChevronRight, ListChecks, ListTree, MonitorPlay, Gauge } from 'lucide-react';
import { Link } from 'react-router';
import { Badge, StatusDot, type Tone } from '../../components/ui/badge';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { cn } from '../../lib/cn';
import type { useTimeline } from '../../lib/queries';
import { useFindings, useRunPlan, useRunResults, useScreencast } from '../../lib/queries';
import { FINDING_STATUS_LABELS, SEVERITY_LABELS } from '../findings/labels';
import { latestResults, STAGES, stageIndex } from './progress';

export function RunStepper({
  run,
  lastPhase,
}: {
  run: TestRun;
  lastPhase?: AgentActionRecord['phase'];
}) {
  const current = stageIndex(run.state, lastPhase);
  const finished = isTerminalRunState(run.state);
  return (
    <ol className="flex items-center gap-1" aria-label="Run progress" data-testid="run-stepper">
      {STAGES.map((stage, i) => {
        const done = i < current || (finished && i === current);
        const active = i === current && !finished;
        return (
          <li
            key={stage.label}
            aria-current={active ? 'step' : undefined}
            className={cn(
              'flex-1 rounded-md border px-2 py-1.5 text-center text-xs',
              done && 'border-success/30 bg-success/10 text-success',
              active && 'border-agent/40 bg-agent/10 font-semibold text-agent',
              !done && !active && 'border-border text-faint',
            )}
          >
            {stage.label}
          </li>
        );
      })}
    </ol>
  );
}

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });
const count = new Intl.NumberFormat();

function Meter({
  label,
  used,
  max,
  format,
}: {
  label: string;
  used: number;
  max: number;
  format: (n: number) => string;
}) {
  const ratio = max > 0 ? Math.min(1, used / max) : 0;
  const tone = ratio >= 0.9 ? 'bg-danger' : ratio >= 0.7 ? 'bg-warning' : 'bg-accent';
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-muted">{label}</span>
        <span className="tabular-nums">
          {format(used)} / {format(max)}
        </span>
      </div>
      <div
        className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={used}
      >
        <div
          className={cn('h-full rounded-full', tone)}
          style={{ width: `${String(ratio * 100)}%` }}
        />
      </div>
    </div>
  );
}

/** What the run has used against its limits. The orchestrator stops the run at any limit. */
export function BudgetCard({ run }: { run: TestRun }) {
  const { usage, budget } = run;
  return (
    <Card aria-labelledby="budget-heading">
      <CardHeader
        id="budget-heading"
        title="Budget"
        icon={<Gauge className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody className="grid grid-cols-2 gap-x-6 gap-y-3">
        <Meter
          label="AI cost"
          used={usage.costUsd}
          max={budget.maxCostUsd}
          format={(n) => usd.format(n)}
        />
        <Meter
          label="AI calls"
          used={usage.llmCalls}
          max={budget.maxLlmCalls}
          format={(n) => count.format(n)}
        />
        <Meter
          label="Pages"
          used={usage.pages}
          max={budget.maxPages}
          format={(n) => count.format(n)}
        />
        <Meter
          label="Actions"
          used={usage.actions}
          max={budget.maxActions}
          format={(n) => count.format(n)}
        />
        <Meter
          label="Input tokens"
          used={usage.inputTokens}
          max={budget.maxInputTokens}
          format={(n) => count.format(n)}
        />
        <Meter
          label="Output tokens"
          used={usage.outputTokens}
          max={budget.maxOutputTokens}
          format={(n) => count.format(n)}
        />
      </CardBody>
    </Card>
  );
}

/** The agent's latest action and, while the browser is open, what it sees. */
export function LiveCard({ run, latest }: { run: TestRun; latest: AgentActionRecord | undefined }) {
  const frame = useScreencast(run.id);
  const active = isActiveRunState(run.state);
  return (
    <Card aria-labelledby="live-heading">
      <CardHeader
        id="live-heading"
        title="Live view"
        icon={<MonitorPlay className="size-4 text-muted" aria-hidden="true" />}
        actions={
          active ? (
            <StatusDot tone="agent" label="Agent working" pulse />
          ) : (
            <StatusDot tone="neutral" label={run.state === 'paused' ? 'Paused' : 'Not running'} />
          )
        }
      />
      <CardBody className="space-y-3">
        <p className="text-sm" data-testid="current-action">
          <span className="text-muted">{active ? 'Now: ' : 'Last: '}</span>
          {latest?.summary ?? 'Nothing yet.'}
        </p>
        {frame !== undefined && active && (
          <img
            src={frame}
            alt="What the agent's browser shows right now"
            className="w-full rounded-card border border-border"
          />
        )}
        {frame === undefined && active && (
          <div className="flex aspect-video items-center justify-center rounded-card border border-dashed border-border text-sm text-faint">
            Waiting for the browser picture…
          </div>
        )}
        {!active && (
          <p className="text-xs text-faint">
            The browser is closed. The screenshots it took are under Evidence.
          </p>
        )}
      </CardBody>
    </Card>
  );
}

const RESULT_LABELS: Record<TestResultStatus, { label: string; tone: Tone }> = {
  passed: { label: 'Passed', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  blocked: { label: 'Blocked', tone: 'warning' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  error: { label: 'Error', tone: 'danger' },
  unsupported: { label: 'Unsupported', tone: 'neutral' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

const STEP_LABELS: Record<StepStatus, { label: string; tone: Tone }> = {
  passed: { label: 'Passed', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  healed: { label: 'Healed', tone: 'agent' },
  skipped: { label: 'Skipped', tone: 'neutral' },
  error: { label: 'Error', tone: 'danger' },
};

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** The test plan with each scenario's result, and the steps of every attempt. */
export function PlanCard({ runId }: { runId: string }) {
  const plan = useRunPlan(runId);
  const results = useRunResults(runId);
  const latest = latestResults(results.data ?? []);
  return (
    <Card aria-labelledby="plan-heading">
      <CardHeader
        id="plan-heading"
        title="Test plan and results"
        icon={<ListChecks className="size-4 text-muted" aria-hidden="true" />}
        actions={plan.data != null && <Badge>{plan.data.status}</Badge>}
      />
      <CardBody className="space-y-3">
        {plan.isPending && <StatePanel state="loading" title="Loading the plan…" />}
        {plan.isError && <QueryErrorPanel error={plan.error} what="The plan" />}
        {plan.isSuccess && plan.data === null && (
          <StatePanel state="empty" title="No plan yet">
            The agent plans its tests after it explores the site.
          </StatePanel>
        )}
        {plan.data != null && (
          <>
            {plan.data.summary !== '' && <p className="text-muted">{plan.data.summary}</p>}
            <ul className="divide-y divide-border" data-testid="plan-scenarios">
              {plan.data.scenarios.map((scenario) => {
                const result = latest.get(scenario.id);
                const label = result === undefined ? undefined : RESULT_LABELS[result.status];
                return (
                  <li key={scenario.id} className="py-2">
                    <details>
                      <summary className="flex cursor-pointer items-center gap-3">
                        <span className="min-w-0 flex-1 truncate font-medium">
                          {scenario.document.title}
                        </span>
                        <span className="text-xs text-faint">{scenario.document.category}</span>
                        {label === undefined ? (
                          <Badge>Not run</Badge>
                        ) : (
                          <Badge tone={label.tone}>{label.label}</Badge>
                        )}
                      </summary>
                      {result === undefined ? (
                        <p className="mt-2 text-sm text-faint">This scenario has not run.</p>
                      ) : (
                        <ResultSteps result={result} />
                      )}
                    </details>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function ResultSteps({ result }: { result: TestResultRecord }) {
  return (
    <div className="mt-2 space-y-2 rounded-md bg-surface-3 p-3 text-sm">
      <p className="text-xs text-muted">
        Attempt {result.attempt} · {seconds(result.durationMs)}
        {result.healedSteps > 0 && ` · ${String(result.healedSteps)} step(s) healed`}
      </p>
      {result.summary !== undefined && <p>{result.summary}</p>}
      <ol className="space-y-1">
        {result.steps.map((step) => {
          const label = STEP_LABELS[step.status];
          return (
            <li key={step.id} className="flex items-start gap-2">
              <span className="w-6 shrink-0 text-right text-faint tabular-nums">
                {step.stepIndex + 1}.
              </span>
              <span className="min-w-0 flex-1">
                <span className="font-mono text-[12px]">{step.op}</span>
                {step.targetDesc !== undefined && (
                  <span className="text-muted"> {step.targetDesc}</span>
                )}
                {step.error !== undefined && (
                  <span className="block text-danger">{step.error}</span>
                )}
                {step.status === 'failed' && step.expected !== undefined && (
                  <span className="block text-xs text-muted">
                    Expected {step.expected}
                    {step.actual !== undefined && `, got ${step.actual}`}
                  </span>
                )}
              </span>
              <Badge tone={label.tone}>{label.label}</Badge>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Problems this run found or saw again. */
export function RunFindingsCard({ run }: { run: TestRun }) {
  const query = useFindings(run.projectId, run.id);
  return (
    <Card aria-labelledby="run-findings-heading">
      <CardHeader
        id="run-findings-heading"
        title="Findings"
        icon={<Bug className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody>
        {query.isPending && <StatePanel state="loading" title="Loading findings…" />}
        {query.isError && <QueryErrorPanel error={query.error} what="Findings" />}
        {query.isSuccess && query.data.length === 0 && (
          <StatePanel state="empty" title="No findings in this run" />
        )}
        {query.isSuccess && query.data.length > 0 && <FindingRows findings={query.data} />}
      </CardBody>
    </Card>
  );
}

export function FindingRows({ findings }: { findings: readonly Finding[] }) {
  return (
    <ul className="divide-y divide-border" data-testid="finding-rows">
      {findings.map((finding) => {
        const severity = SEVERITY_LABELS[finding.severity];
        const status = FINDING_STATUS_LABELS[finding.status];
        return (
          <li key={finding.id}>
            <Link
              to={`/findings/${finding.id}`}
              className="flex items-center gap-3 py-2.5 hover:text-text"
            >
              <span className="font-mono text-[12px] text-muted">{finding.displayKey}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{finding.title}</span>
              <Badge tone={severity.tone}>{severity.label}</Badge>
              <Badge tone={status.tone}>{status.label}</Badge>
              <ChevronRight className="size-4 text-faint" aria-hidden="true" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

/** Everything the agent did, oldest first. */
export function TimelineCard({ query }: { query: ReturnType<typeof useTimeline> }) {
  return (
    <Card aria-labelledby="timeline-heading">
      <CardHeader
        id="timeline-heading"
        title="Timeline"
        icon={<ListTree className="size-4 text-muted" aria-hidden="true" />}
        actions={
          query.data !== undefined && (
            <span className="text-xs text-muted">{query.data.length} actions</span>
          )
        }
      />
      <CardBody>
        {query.isPending && <StatePanel state="loading" title="Loading the timeline…" />}
        {query.isError && <QueryErrorPanel error={query.error} what="The timeline" />}
        {query.isSuccess && query.data.length === 0 && (
          <StatePanel state="empty" title="Nothing has happened yet" />
        )}
        {query.isSuccess && query.data.length > 0 && (
          <ol className="max-h-[420px] space-y-1 overflow-y-auto text-sm" data-testid="timeline">
            {query.data.map((action) => (
              <li key={action.id} className="flex items-start gap-3">
                <span className="w-20 shrink-0 text-xs text-faint tabular-nums">
                  {time.format(new Date(action.startedAt))}
                </span>
                <span className="w-24 shrink-0 text-xs text-muted">{action.phase}</span>
                <span className="min-w-0 flex-1">{action.summary}</span>
                {action.risk !== undefined && action.risk !== 'safe' && (
                  <Badge tone="warning">{action.risk}</Badge>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}
