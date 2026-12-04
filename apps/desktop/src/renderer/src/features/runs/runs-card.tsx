import { ChevronRight, History } from 'lucide-react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { useRuns } from '../../lib/queries';
import { dateTime, RUN_OUTCOME_LABELS, RUN_STATE_LABELS } from './run-labels';

/** A project's runs, newest first. Starting runs arrives with the agent (work package 13). */
export function RunsCard({ projectId }: { projectId: string }) {
  const query = useRuns(projectId);
  return (
    <Card aria-labelledby="runs-heading">
      <CardHeader
        id="runs-heading"
        title="Runs"
        icon={<History className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody>
        {query.isPending && <StatePanel state="loading" title="Loading runs…" />}
        {query.isError && <QueryErrorPanel error={query.error} what="Runs" />}
        {query.isSuccess && query.data.length === 0 && (
          <StatePanel state="empty" title="No runs yet">
            Starting a test run is planned in work package 13.
          </StatePanel>
        )}
        {query.isSuccess && query.data.length > 0 && (
          <ul className="divide-y divide-border">
            {query.data.map((run) => {
              const state = RUN_STATE_LABELS[run.state];
              const outcome =
                run.outcome === undefined ? undefined : RUN_OUTCOME_LABELS[run.outcome];
              return (
                <li key={run.id}>
                  <Link
                    to={`/projects/${projectId}/runs/${run.id}`}
                    className="flex items-center gap-3 py-2.5 hover:text-text"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {run.objective ?? 'Autonomous run'}
                      </span>
                      <span className="text-xs text-muted">{dateTime.format(run.createdAt)}</span>
                    </span>
                    <Badge tone={state.tone}>{state.label}</Badge>
                    {outcome !== undefined && <Badge tone={outcome.tone}>{outcome.label}</Badge>}
                    <ChevronRight className="size-4 text-faint" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
