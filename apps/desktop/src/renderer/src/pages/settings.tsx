import { Page } from '../components/ui/page';
import { SecretsCard } from '../features/secrets/secrets-card';

export function SettingsPage() {
  return (
    <Page title="Settings" description="Secrets and preferences stored on this computer.">
      <SecretsCard />
    </Page>
  );
}
