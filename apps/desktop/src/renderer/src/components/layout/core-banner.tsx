import { useCoreStore } from '../../stores/core';
import { Button } from '../ui/button';

/** Shown above every page while the core service is down or has just recovered from a crash. */
export function CoreBanner() {
  const core = useCoreStore((s) => s.core);
  const dismiss = useCoreStore((s) => s.dismissCrashNotice);
  const base = 'flex items-center justify-between gap-4 border-b px-6 py-2.5';

  if (core.status === 'restarting') {
    return (
      <div
        className={`${base} border-warning/30 bg-warning/10 text-warning`}
        role="status"
        data-testid="core-banner"
      >
        The core service stopped unexpectedly. Restarting it…
      </div>
    );
  }
  if (core.status === 'failed') {
    return (
      <div
        className={`${base} border-danger/30 bg-danger/10 text-danger`}
        role="alert"
        data-testid="core-banner"
      >
        The core service could not be restarted. Close and reopen QEVRITHO. If this keeps happening,
        the log file has the details.
      </div>
    );
  }
  if (core.status === 'ready' && core.recoveredFromCrash) {
    return (
      <div
        className={`${base} border-warning/30 bg-warning/10 text-warning`}
        role="status"
        data-testid="core-banner"
      >
        <span>
          The core service recovered after a crash. Anything that was running at that moment needs
          to be started again.
        </span>
        <Button size="sm" variant="ghost" onClick={dismiss}>
          Dismiss
        </Button>
      </div>
    );
  }
  return null;
}
