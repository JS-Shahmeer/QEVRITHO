import type { EnvironmentDetail } from '@qevritho/contracts';
import { ChevronRight, History, Play } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { useRuns } from '../../lib/queries';
import { dateTime, RUN_OUTCOME_LABELS, RUN_STATE_LABELS } from './run-labels';
import { runnableEnvironments, StartRunDialog } from './start-run';

/** A project's runs, newest first, and the button that starts one. */
export function RunsCard({
  projectId,
  environments,
}: {
  projectId: string;
  environments: readonly EnvironmentDetail[];
}) {
  const query = useRuns(projectId);
  const [open, setOpen] = useState(false);
  const canStart = runnableEnvironments(environments).length > 0;
  return (
    <Card aria-labelledby="runs-heading">
      <CardHeader
        id="runs-heading"
        title="Runs"
        icon={<History className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <Button
            size="sm"
            variant="primary"
            disabled={!canStart}
            title={canStart ? undefined : 'Authorize an environment first'}
            onClick={() => {
              setOpen(true);
            }}
          >
            <Play className="size-3.5" aria-hidden="true" />
            Start run
          </Button>
        }
      />
      <CardBody>
        {query.isPending && <StatePanel state="loading" title="Loading runs…" />}
        {query.isError && <QueryErrorPanel error={query.error} what="Runs" />}
        {query.isSuccess && query.data.length === 0 && (
          <StatePanel state="empty" title="No runs yet">
            {canStart
              ? 'Start a run to let the agent test this site.'
              : 'Authorize an environment’s scope, then start a run.'}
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
      {open && (
        <StartRunDialog
          projectId={projectId}
          environments={environments}
          open={open}
          onOpenChange={setOpen}
        />
      )}
    </Card>
  );
}
