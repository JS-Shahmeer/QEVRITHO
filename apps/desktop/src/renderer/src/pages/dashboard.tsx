import { Cpu, History, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { StatusDot } from '../components/ui/badge';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { DetailList, Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useAppInfo, useRecentRuns } from '../lib/queries';
import { GetStartedCard } from '../features/diagnostics/get-started-card';
import { RunTable } from './runs';
import { useCoreStore, type CoreStatus } from '../stores/core';

const CORE_STATUS_TEXT: Record<CoreStatus, string> = {
  starting: 'Starting…',
  ready: 'Running',
  restarting: 'Restarting…',
  failed: 'Stopped',
};

function BridgeCard() {
  const info = useAppInfo();
  return (
    <Card aria-labelledby="bridge-heading">
      <CardHeader
        id="bridge-heading"
        title="Secure bridge"
        icon={<ShieldCheck className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <StatusDot
            tone={info.isError ? 'danger' : info.isPending ? 'warning' : 'success'}
            label={info.isError ? 'Error' : info.isPending ? 'Connecting' : 'Connected'}
          />
        }
      />
      <CardBody>
        {info.isPending && <StatePanel state="loading" title="Connecting…" />}
        {info.isError && <QueryErrorPanel error={info.error} what="App details" />}
        {info.isSuccess && (
          <DetailList
            testId="app-info"
            items={[
              ['App version', info.data.appVersion],
              ['Electron', info.data.electronVersion],
              ['Node.js', info.data.nodeVersion],
              ['Platform', `${info.data.platform} (${info.data.arch})`],
              ['Data folder', info.data.dataDir],
            ]}
          />
        )}
      </CardBody>
    </Card>
  );
}

function CoreCard() {
  const core = useCoreStore((s) => s.core);
  const tone =
    core.status === 'ready' ? 'success' : core.status === 'failed' ? 'danger' : 'warning';
  return (
    <Card aria-labelledby="core-heading">
      <CardHeader
        id="core-heading"
        title="Core service"
        icon={<Cpu className="size-4 text-muted" aria-hidden="true" />}
        actions={<StatusDot tone={tone} label={CORE_STATUS_TEXT[core.status]} />}
      />
      <CardBody>
        <DetailList
          testId="core-health"
          items={[
            ['Status', CORE_STATUS_TEXT[core.status], 'core-status'],
            ...(core.health === undefined
              ? []
              : ([
                  ['Process ID', core.health.pid, 'core-pid'],
                  ['Database', `schema v${String(core.health.database.schemaVersion)}`, 'core-db'],
                  [
                    'Jobs',
                    `${String(core.health.jobs.running)} running, ${String(core.health.jobs.queued)} queued`,
                  ],
                ] as const)),
          ]}
        />
        {core.error !== undefined && core.status !== 'ready' && (
          <p className="mt-3 text-muted">{core.error}</p>
        )}
      </CardBody>
    </Card>
  );
}

function RecentRunsCard() {
  const runs = useRecentRuns();
  const latest = (runs.data ?? []).slice(0, 5);
  return (
    <Card aria-labelledby="recent-heading">
      <CardHeader
        id="recent-heading"
        title="Recent runs"
        icon={<History className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <Link to="/runs" className="text-xs text-accent hover:underline">
            All runs
          </Link>
        }
      />
      <CardBody>
        {runs.isPending && <StatePanel state="loading" title="Loading runs…" />}
        {runs.isError && <QueryErrorPanel error={runs.error} what="Runs" />}
        {runs.isSuccess && latest.length === 0 && (
          <StatePanel state="empty" title="No test activity yet">
            Start a run from the AI Agent screen once a project exists.
          </StatePanel>
        )}
        {latest.length > 0 && <RunTable runs={latest} />}
      </CardBody>
    </Card>
  );
}

export function DashboardPage() {
  return (
    <Page title="Dashboard" description="Health of this installation and the latest test runs.">
      <GetStartedCard />
      <div className="grid grid-cols-2 gap-4">
        <BridgeCard />
        <CoreCard />
      </div>
      <RecentRunsCard />
    </Page>
  );
}
