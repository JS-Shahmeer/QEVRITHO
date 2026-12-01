import type { AppInfo } from '@qevritho/contracts';
import { useEffect, useState } from 'react';

type State =
  { status: 'loading' } | { status: 'ready'; info: AppInfo } | { status: 'error'; message: string };

/**
 * Work package 3 shell: proves the secure bridge works end to end. The real navigation, screens and
 * component system arrive in work package 7; nothing here pretends to be a feature that doesn't exist.
 */
export function App() {
  const [state, setState] = useState<State>({ status: 'loading' });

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
      </main>
    </div>
  );
}
