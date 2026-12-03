import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useProviders } from '../lib/queries';

export function ModelsPage() {
  const providers = useProviders();
  return (
    <Page
      title="AI Models"
      description="Connect Claude, choose a model per role, and see usage and cost."
    >
      {providers.isPending && <StatePanel state="loading" title="Loading providers…" />}
      {providers.isError && <QueryErrorPanel error={providers.error} what="AI providers" />}
      {providers.isSuccess && providers.data.length === 0 && (
        <StatePanel state="empty" title="No AI provider connected" />
      )}
      {providers.isSuccess && providers.data.length > 0 && (
        <ul className="divide-y divide-border rounded-card border border-border bg-surface-2">
          {providers.data.map((p) => (
            <li key={p.id} className="px-5 py-3 font-medium">
              {p.displayName}
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
