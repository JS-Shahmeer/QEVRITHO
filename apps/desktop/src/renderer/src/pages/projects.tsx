import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useProjects } from '../lib/queries';

export function ProjectsPage() {
  const projects = useProjects();
  return (
    <Page
      title="Projects"
      description="Websites you're authorized to test, with their scope and environments."
    >
      {projects.isPending && <StatePanel state="loading" title="Loading projects…" />}
      {projects.isError && <QueryErrorPanel error={projects.error} what="Projects" />}
      {projects.isSuccess && projects.data.length === 0 && (
        <StatePanel state="empty" title="No projects yet">
          A project holds one website, its environments and the scope the agent may test.
        </StatePanel>
      )}
      {projects.isSuccess && projects.data.length > 0 && (
        <ul className="divide-y divide-border rounded-card border border-border bg-surface-2">
          {projects.data.map((p) => (
            <li key={p.id} className="px-5 py-3">
              <p className="font-medium">{p.name}</p>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
