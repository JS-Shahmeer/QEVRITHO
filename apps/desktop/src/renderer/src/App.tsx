import type { AppInfo } from '@qevritho/contracts';
import { useEffect, useState } from 'react';
import { SecretsCard } from './SecretsCard.js';
import { useCoreStatus, type CoreView } from './use-core-status.js';

type State =
  { status: 'loading' } | { status: 'ready'; info: AppInfo } | { status: 'error'; message: string };

/**
 * Work package 3 shell: proves the secure bridge works end to end. The real navigation, screens and
 * component system arrive in work package 7; nothing here pretends to be a feature that doesn't exist.
 */
function CoreBanner({ core, onDismiss }: { core: CoreView; onDismiss: () => void }) {
  if (core.status === 'restarting') {
    return (
      <div className="banner warning" role="status" data-testid="core-banner">
        The core service stopped unexpectedly. Restarting it…
      </div>
    );
  }
  if (core.status === 'failed') {
    return (
      <div className="banner danger" role="alert" data-testid="core-banner">
        The core service could not be restarted. Close and reopen QEVRITHO. If this keeps happening,
        the log file has the details.
      </div>
    );
  }
  if (core.status === 'ready' && core.recoveredFromCrash) {
    return (
      <div className="banner warning" role="status" data-testid="core-banner">
        <span>
          The core service recovered after a crash. Anything that was running at that moment needs
          to be started again.
        </span>
        <button type="button" onClick={onDismiss}>
          Dismiss
        </button>
      </div>
    );
  }
  return null;
}

const CORE_STATUS_TEXT: Record<CoreView['status'], string> = {
  starting: 'Starting…',
  ready: 'Running',
  restarting: 'Restarting…',
  failed: 'Stopped',
};

function CoreCard({ core }: { core: CoreView }) {
  const dotClass =
    core.status === 'ready' ? 'dot' : core.status === 'failed' ? 'dot error' : 'dot pending';
  return (
    <section className="card" aria-labelledby="core-heading">
      <h2 id="core-heading">
        <span className="status">
          <span className={dotClass} aria-hidden="true" />
          Core service
        </span>
      </h2>
      <dl data-testid="core-health">
        <dt>Status</dt>
        <dd data-testid="core-status">{CORE_STATUS_TEXT[core.status]}</dd>
        {core.health !== undefined && (
          <>
            <dt>Process ID</dt>
            <dd data-testid="core-pid">{core.health.pid}</dd>
            <dt>Database</dt>
            <dd data-testid="core-db">schema v{core.health.database.schemaVersion}</dd>
            <dt>Jobs</dt>
            <dd>
              {core.health.jobs.running} running, {core.health.jobs.queued} queued
            </dd>
          </>
        )}
      </dl>
      {core.error !== undefined && core.status !== 'ready' && <p className="muted">{core.error}</p>}
    </section>
  );
}

export function App() {
  const [state, setState] = useState<State>({ status: 'loading' });
  const { core, dismissCrashNotice } = useCoreStatus();

  useEffect(() => {
    let cancelled = false;
    void window.qevritho.invoke('app.info', {}).then((result) => {
      if (cancelled) return;
      setState(
        result.ok
          ? { status: 'ready', info: result.data }
          : { status: 'error', message: result.error.message },
      );
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Navigation">
        <div className="brand">
          QEVRI<span>THO</span>
        </div>
        <div className="tagline">Your Autonomous AI Quality Engineer</div>
      </aside>
      <main className="main">
        <CoreBanner core={core} onDismiss={dismissCrashNotice} />
        <h1>Desktop shell</h1>
        <p className="muted">
          Phase 1 is in progress. Projects, the AI agent and reports arrive in upcoming work
          packages.
        </p>
        <section className="card" aria-labelledby="bridge-heading">
          <h2 id="bridge-heading">
            <span className="status">
              <span className={state.status === 'error' ? 'dot error' : 'dot'} aria-hidden="true" />
              Secure bridge
            </span>
          </h2>
          {state.status === 'loading' && <p className="muted">Connecting…</p>}
          {state.status === 'error' && <p role="alert">Bridge error: {state.message}</p>}
          {state.status === 'ready' && (
            <dl data-testid="app-info">
              <dt>App version</dt>
              <dd>{state.info.appVersion}</dd>
              <dt>Electron</dt>
              <dd>{state.info.electronVersion}</dd>
              <dt>Node.js</dt>
              <dd>{state.info.nodeVersion}</dd>
              <dt>Platform</dt>
              <dd>
                {state.info.platform} ({state.info.arch})
              </dd>
              <dt>Data folder</dt>
              <dd>{state.info.dataDir}</dd>
            </dl>
          )}
        </section>
        <CoreCard core={core} />
        <SecretsCard />
      </main>
    </div>
  );
}
