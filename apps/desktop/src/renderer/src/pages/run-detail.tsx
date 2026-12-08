import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router';
import { Badge } from '../components/ui/badge';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { ApprovalsCard } from '../features/runs/approvals-card';
import { EvidenceList } from '../features/runs/evidence-list';
import { RunControls } from '../features/runs/start-run';
import { dateTime, RUN_OUTCOME_LABELS, RUN_STATE_LABELS } from '../features/runs/run-labels';
import { useRun } from '../lib/queries';

export function RunDetailPage() {
  const { projectId = '', runId = '' } = useParams();
  const query = useRun(runId);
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
      <ApprovalsCard runId={run.id} />
      <EvidenceList runId={run.id} />
    </Page>
  );
}
