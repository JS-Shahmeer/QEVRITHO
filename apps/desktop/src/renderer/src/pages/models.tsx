import { ConnectionCard } from '../features/models/connection-card';
import { RolesCard } from '../features/models/roles-card';
import { UsageCard } from '../features/models/usage-card';
import { Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useProviders } from '../lib/queries';

export function ModelsPage() {
  const providers = useProviders();
  const claude = providers.data?.find((p) => p.kind === 'anthropic');
  return (
    <Page
      title="AI Models"
      description="Connect Claude, choose a model per role, and see usage and cost."
    >
      {providers.isPending && <StatePanel state="loading" title="Loading providers…" />}
      {providers.isError && <QueryErrorPanel error={providers.error} what="AI providers" />}
      {providers.isSuccess && (
        <>
          <ConnectionCard provider={claude} />
          {claude === undefined ? (
            <StatePanel state="empty" title="Save a Claude API key to choose models" />
          ) : (
            <RolesCard provider={claude} />
          )}
          <UsageCard />
        </>
      )}
    </Page>
  );
}
