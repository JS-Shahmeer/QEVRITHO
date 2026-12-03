import { ChevronRight, Plus, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../components/ui/button';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { NewProjectWizard } from '../features/projects/new-project-wizard';
import { useProjects } from '../lib/queries';

export function ProjectsPage() {
  const projects = useProjects();
  const [wizardOpen, setWizardOpen] = useState(false);
  const newButton = (
    <Button
      variant="primary"
      onClick={() => {
        setWizardOpen(true);
      }}
    >
      <Plus className="size-4" aria-hidden="true" />
      New project
    </Button>
  );

  return (
    <Page
      title="Projects"
      description="Websites you're authorized to test, with their scope and environments."
      actions={projects.isSuccess && projects.data.length > 0 ? newButton : undefined}
    >
      {projects.isPending && <StatePanel state="loading" title="Loading projects…" />}
      {projects.isError && <QueryErrorPanel error={projects.error} what="Projects" />}
      {projects.isSuccess && projects.data.length === 0 && (
        <StatePanel state="empty" title="No projects yet" action={newButton}>
          A project holds one website, its environments and the scope the agent may test.
        </StatePanel>
      )}
      {projects.isSuccess && projects.data.length > 0 && (
        <ul
          className="divide-y divide-border rounded-card border border-border bg-surface-2"
          data-testid="project-list"
        >
          {projects.data.map((p) => {
            const allAuthorized = p.authorizedEnvironmentCount === p.environmentCount;
            return (
              <li key={p.id}>
                <Link
                  to={`/projects/${p.id}`}
                  className="flex items-center gap-4 px-5 py-3 hover:bg-surface-3"
                >
                  <span className="flex-1">
                    <span className="block font-medium">{p.name}</span>
                    <span className="text-muted">
                      {p.environmentCount === 1
                        ? '1 environment'
                        : `${String(p.environmentCount)} environments`}
                    </span>
                  </span>
                  <span
                    className={`flex items-center gap-1.5 text-xs ${allAuthorized ? 'text-success' : 'text-warning'}`}
                  >
                    {allAuthorized ? (
                      <ShieldCheck className="size-4" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="size-4" aria-hidden="true" />
                    )}
                    {allAuthorized
                      ? 'Authorized'
                      : `${String(p.authorizedEnvironmentCount)} of ${String(p.environmentCount)} authorized`}
                  </span>
                  <ChevronRight className="size-4 text-faint" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      <NewProjectWizard open={wizardOpen} onOpenChange={setWizardOpen} />
    </Page>
  );
}
