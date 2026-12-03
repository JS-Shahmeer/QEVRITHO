import { Link } from 'react-router';
import { Page } from '../components/ui/page';
import { StatePanel } from '../components/ui/state-panel';

export function NotFoundPage() {
  return (
    <Page title="Not found">
      <StatePanel
        state="unavailable"
        title="This screen doesn't exist"
        action={
          <Link to="/" className="text-accent hover:text-accent-hover">
            Go to Dashboard
          </Link>
        }
      />
    </Page>
  );
}
