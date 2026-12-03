import { isRouteErrorResponse, useNavigate, useRouteError } from 'react-router';
import { Button } from '../ui/button';
import { StatePanel } from '../ui/state-panel';

/**
 * Error boundary for every route: a crash in one screen shows this panel instead of a blank
 * window, and the rest of the shell keeps working.
 */
export function RouteError() {
  const error = useRouteError();
  const navigate = useNavigate();
  const message = isRouteErrorResponse(error)
    ? `${String(error.status)} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'Unknown error';

  return (
    <div className="p-8" data-testid="route-error">
      <StatePanel
        state="error"
        title="This screen hit an unexpected error"
        action={
          <Button
            onClick={() => {
              void navigate('/');
            }}
          >
            Back to Dashboard
          </Button>
        }
      >
        <p>{message}</p>
      </StatePanel>
    </div>
  );
}
