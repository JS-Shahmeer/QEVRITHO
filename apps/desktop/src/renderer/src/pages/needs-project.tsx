import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useProjects } from '../lib/queries';

/**
 * Screens whose data belongs to a project (agent, runs, findings, reports). They read the real
 * projects query, so they report exactly what exists: no projects feature yet, no projects, or a
 * screen that is still to be built.
 */
export function ProjectScopedPage({
  title,
  description,
  what,
  plannedIn,
}: {
  title: string;
  description: string;
  what: string;
  plannedIn: string;
}) {
  const projects = useProjects();
  return (
    <Page title={title} description={description}>
      {projects.isPending && <StatePanel state="loading" title="Loading…" />}
      {projects.isError && <QueryErrorPanel error={projects.error} what="Projects" />}
      {projects.isSuccess && projects.data.length === 0 && (
        <StatePanel state="empty" title="Create a project first">
          {what} belong to a project.
        </StatePanel>
      )}
      {projects.isSuccess && projects.data.length > 0 && (
        <StatePanel state="not-implemented" title={`${what} aren't available yet`}>
          Not implemented yet (planned in {plannedIn}).
        </StatePanel>
      )}
      {projects.isError && (
        <p className="text-center text-faint">
          {what} themselves are planned in {plannedIn}.
        </p>
      )}
    </Page>
  );
}

export function AgentPage() {
  return (
    <ProjectScopedPage
      title="AI Agent"
      description="Watch the agent explore, plan and test a project live, and approve risky steps."
      what="Agent runs"
      plannedIn="work packages 13 and 14"
    />
  );
}

export function RunsPage() {
  return (
    <ProjectScopedPage
      title="Test Runs"
      description="Every run with its outcome, counts, cost and evidence."
      what="Test runs"
      plannedIn="work packages 13 and 14"
    />
  );
}

export function FindingsPage() {
  return (
    <ProjectScopedPage
      title="Findings"
      description="Bugs the agent confirmed, with reproduction steps and evidence."
      what="Findings"
      plannedIn="work package 14"
    />
  );
}

export function ReportsPage() {
  return (
    <ProjectScopedPage
      title="Reports"
      description="Generate HTML, PDF and JSON reports for a finished run."
      what="Reports"
      plannedIn="work package 15"
    />
  );
}
