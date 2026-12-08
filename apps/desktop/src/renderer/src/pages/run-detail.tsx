import { isTerminalRunState } from '@qevritho/contracts';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Badge } from '../components/ui/badge';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { ApprovalsCard } from '../features/runs/approvals-card';
import { ReportsCard } from '../features/reports/reports-card';
import { EvidenceList } from '../features/runs/evidence-list';
import {
  BudgetCard,
  LiveCard,
  PlanCard,
  RunFindingsCard,
  RunStepper,
  TimelineCard,
} from '../features/runs/live';
import { RunControls } from '../features/runs/start-run';
import { dateTime, RUN_OUTCOME_LABELS, RUN_STATE_LABELS } from '../features/runs/run-labels';
import { useRun, useTimeline } from '../lib/queries';

export function RunDetailPage() {
  const { projectId = '', runId = '' } = useParams();
  const query = useRun(runId);
  const timeline = useTimeline(runId);
  const back = (
    <Link
      to={`/projects/${projectId}`}
      className="-mt-4 flex items-center gap-1 text-muted hover:text-text"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to the project
    </Link>
  );

  if (query.isPending) {
    return (
      <Page title="Run">
        <StatePanel state="loading" title="Loading run…" />
      </Page>
    );
  }
  if (query.isError) {
    return (
      <Page title="Run">
        {back}
        <QueryErrorPanel error={query.error} what="This run" />
      </Page>
    );
  }

  const run = query.data;
  const state = RUN_STATE_LABELS[run.state];
  const outcome = run.outcome === undefined ? undefined : RUN_OUTCOME_LABELS[run.outcome];
  const latest = timeline.data?.at(-1);
  return (
    <Page
      title={run.objective ?? 'Autonomous run'}
      description={`Started ${dateTime.format(run.startedAt ?? run.createdAt)}`}
      actions={
        <div className="flex items-center gap-2">
          <RunControls run={run} />
          <Badge tone={state.tone}>{state.label}</Badge>
          {outcome !== undefined && <Badge tone={outcome.tone}>{outcome.label}</Badge>}
        </div>
      }
    >
      {back}
      {run.error !== undefined && (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger/10 p-3 text-danger">
          {run.error}
        </p>
      )}
      <RunStepper run={run} {...(latest === undefined ? {} : { lastPhase: latest.phase })} />
      <ApprovalsCard runId={run.id} />
      <div className="grid grid-cols-[3fr_2fr] gap-6">
        <LiveCard run={run} latest={latest} />
        <BudgetCard run={run} />
      </div>
      <RunFindingsCard run={run} />
      {isTerminalRunState(run.state) && <ReportsCard run={run} />}
      <PlanCard runId={run.id} />
      <TimelineCard query={timeline} />
      <EvidenceList runId={run.id} />
    </Page>
  );
}
