import { isTerminalRunState, type RunListItem } from '@qevritho/contracts';
import { Play } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Field, Select } from '../components/ui/field';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { dateTime, RUN_OUTCOME_LABELS, RUN_STATE_LABELS } from '../features/runs/run-labels';
import { runnableEnvironments, StartRunDialog } from '../features/runs/start-run';
import { useProject, useProjects, useRecentRuns } from '../lib/queries';

const usd = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' });

/** Runs across all projects, newest first. */
export function RunTable({ runs }: { runs: readonly RunListItem[] }) {
  return (
    <table className="w-full text-left text-sm" data-testid="run-table">
      <thead className="text-xs text-muted">
        <tr className="border-b border-border">
          <th className="py-2 pr-3 font-medium">Run</th>
          <th className="py-2 pr-3 font-medium">Project</th>
          <th className="py-2 pr-3 font-medium">Status</th>
          <th className="py-2 pr-3 text-right font-medium">Findings</th>
          <th className="py-2 pr-3 text-right font-medium">AI cost</th>
          <th className="py-2 font-medium">Started</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-border">
        {runs.map((run) => {
          const state = RUN_STATE_LABELS[run.state];
          const outcome = run.outcome === undefined ? undefined : RUN_OUTCOME_LABELS[run.outcome];
          return (
            <tr key={run.id}>
              <td className="max-w-[320px] py-2.5 pr-3">
                <Link
                  to={`/projects/${run.projectId}/runs/${run.id}`}
                  className="block truncate font-medium text-accent hover:underline"
                >
                  {run.objective ?? 'Autonomous run'}
                </Link>
              </td>
              <td className="py-2.5 pr-3 text-muted">{run.projectName}</td>
              <td className="py-2.5 pr-3">
                <span className="flex flex-wrap gap-1">
                  <Badge tone={state.tone}>{state.label}</Badge>
                  {outcome !== undefined && <Badge tone={outcome.tone}>{outcome.label}</Badge>}
                </span>
              </td>
              <td className="py-2.5 pr-3 text-right tabular-nums">{run.findingCount}</td>
              <td className="py-2.5 pr-3 text-right tabular-nums">
                {usd.format(run.usage.costUsd)}
              </td>
              <td className="py-2.5 text-muted">
                {dateTime.format(run.startedAt ?? run.createdAt)}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Shared frame for screens that need a project to exist first. */
function NeedsProjects({
  what,
  hasRuns = false,
  children,
}: {
  what: string;
  /** Runs exist, so a project does too, whatever a stale project list says. */
  hasRuns?: boolean;
  children: ReactNode;
}) {
  const projects = useProjects();
  if (hasRuns) return <>{children}</>;
  if (projects.isPending) return <StatePanel state="loading" title="Loading…" />;
  if (projects.isError) return <QueryErrorPanel error={projects.error} what="Projects" />;
  if (projects.data.length === 0) {
    return (
      <StatePanel state="empty" title="Create a project first">
        {what} belong to a project.
      </StatePanel>
    );
  }
  return <>{children}</>;
}

export function RunsPage() {
  const runs = useRecentRuns();
  return (
    <Page title="Test Runs" description="Every run with its outcome, counts, cost and evidence.">
      <NeedsProjects what="Test runs" hasRuns={(runs.data?.length ?? 0) > 0}>
        {runs.isPending && <StatePanel state="loading" title="Loading runs…" />}
        {runs.isError && <QueryErrorPanel error={runs.error} what="Runs" />}
        {runs.isSuccess && runs.data.length === 0 && (
          <StatePanel state="empty" title="No runs yet">
            Start a run from the AI Agent screen or a project.
          </StatePanel>
        )}
        {runs.isSuccess && runs.data.length > 0 && (
          <Card>
            <CardBody>
              <RunTable runs={runs.data} />
            </CardBody>
          </Card>
        )}
      </NeedsProjects>
    </Page>
  );
}

function StartRunCard() {
  const projects = useProjects();
  const list = projects.data ?? [];
  const [chosen, setChosen] = useState<string>();
  const projectId = chosen ?? list.find((p) => p.authorizedEnvironmentCount > 0)?.id ?? list[0]?.id;
  const project = useProject(projectId ?? '');
  const environments = projectId === undefined ? [] : (project.data?.environments ?? []);
  const canStart = runnableEnvironments(environments).length > 0;
  const [open, setOpen] = useState(false);
  return (
    <Card aria-labelledby="start-heading">
      <CardHeader id="start-heading" title="Start a run" />
      <CardBody className="flex items-end gap-4">
        <Field label="Project">
          <Select
            name="project"
            value={projectId ?? ''}
            onChange={(e) => {
              setChosen(e.target.value);
            }}
          >
            {list.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Button
          variant="primary"
          disabled={!canStart}
          title={canStart ? undefined : 'Authorize an environment of this project first'}
          onClick={() => {
            setOpen(true);
          }}
        >
          <Play className="size-4" aria-hidden="true" />
          Start run
        </Button>
        {project.isSuccess && !canStart && (
          <p className="pb-2 text-xs text-warning">
            Confirm an environment’s scope on the{' '}
            <Link to={`/projects/${project.data.project.id}`} className="underline">
              project page
            </Link>{' '}
            first.
          </p>
        )}
      </CardBody>
      {open && projectId !== undefined && (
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

export function AgentPage() {
  const runs = useRecentRuns();
  const active = (runs.data ?? []).filter((r) => !isTerminalRunState(r.state));
  return (
    <Page
      title="AI Agent"
      description="Watch the agent explore, plan and test a project live, and approve risky steps."
    >
      <NeedsProjects what="Agent runs">
        <StartRunCard />
        <Card aria-labelledby="active-heading">
          <CardHeader id="active-heading" title="Active runs" />
          <CardBody>
            {runs.isPending && <StatePanel state="loading" title="Loading runs…" />}
            {runs.isError && <QueryErrorPanel error={runs.error} what="Runs" />}
            {runs.isSuccess && active.length === 0 && (
              <StatePanel state="empty" title="No run is active">
                Start a run to watch the agent work.
              </StatePanel>
            )}
            {active.length > 0 && <RunTable runs={active} />}
          </CardBody>
        </Card>
      </NeedsProjects>
    </Page>
  );
}
