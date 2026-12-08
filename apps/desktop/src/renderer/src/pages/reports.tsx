import { isTerminalRunState } from '@qevritho/contracts';
import { useState } from 'react';
import { Field, Select } from '../components/ui/field';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { ReportsCard } from '../features/reports/reports-card';
import { dateTime } from '../features/runs/run-labels';
import { useProjects, useRuns } from '../lib/queries';

/** Pick a project and one of its finished runs, then export or reopen its reports. */
export function ReportsPage() {
  const projects = useProjects();
  const list = projects.data ?? [];
  const [chosenProject, setChosenProject] = useState<string>();
  const projectId = chosenProject ?? list[0]?.id;
  const runs = useRuns(projectId ?? '');
  const finished = (runs.data ?? []).filter((r) => isTerminalRunState(r.state));
  const [chosenRun, setChosenRun] = useState<string>();
  const run = finished.find((r) => r.id === chosenRun) ?? finished[0];
  return (
    <Page title="Reports" description="Generate HTML, PDF and JSON reports for a finished run.">
      {projects.isPending && <StatePanel state="loading" title="Loading…" />}
      {projects.isError && <QueryErrorPanel error={projects.error} what="Projects" />}
      {projects.isSuccess && list.length === 0 && (
        <StatePanel state="empty" title="Create a project first">
          Reports belong to a project.
        </StatePanel>
      )}
      {projects.isSuccess && list.length > 0 && (
        <>
          <div className="flex gap-4">
            <Field label="Project">
              <Select
                name="project"
                value={projectId ?? ''}
                onChange={(e) => {
                  setChosenProject(e.target.value);
                  setChosenRun(undefined);
                }}
              >
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            {finished.length > 0 && (
              <Field label="Run">
                <Select
                  name="run"
                  value={run?.id ?? ''}
                  onChange={(e) => {
                    setChosenRun(e.target.value);
                  }}
                >
                  {finished.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.objective ?? 'Autonomous run'} ({dateTime.format(r.createdAt)})
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>
          {runs.isPending && <StatePanel state="loading" title="Loading runs…" />}
          {runs.isError && <QueryErrorPanel error={runs.error} what="Runs" />}
          {runs.isSuccess && run === undefined && (
            <StatePanel state="empty" title="No finished runs yet">
              A report can be made once a run of this project has finished.
            </StatePanel>
          )}
          {run !== undefined && <ReportsCard run={run} />}
        </>
      )}
    </Page>
  );
}
