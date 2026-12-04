import { Card, CardBody, CardHeader } from '../components/ui/card';
import { DetailList, Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import { useAppInfo, useSecrets } from '../lib/queries';
import { useCoreStore } from '../stores/core';

export function DiagnosticsPage() {
  const info = useAppInfo();
  const secrets = useSecrets();
  const core = useCoreStore((s) => s.core);
  const vault = secrets.data?.vault;

  return (
    <Page
      title="Diagnostics"
      description="What this installation can see about itself, for troubleshooting."
    >
      <div className="grid grid-cols-2 gap-4">
        <Card aria-labelledby="diag-system">
          <CardHeader id="diag-system" title="System" />
          <CardBody>
            {info.isPending && <StatePanel state="loading" title="Loading…" />}
            {info.isError && <QueryErrorPanel error={info.error} what="System details" />}
            {info.isSuccess && (
              <DetailList
                testId="diag-system"
                items={[
                  ['OS', `${info.data.platform} (${info.data.arch})`],
                  ['QEVRITHO', info.data.appVersion],
                  ['Electron', info.data.electronVersion],
                  ['Node.js', info.data.nodeVersion],
                  ['Data folder', info.data.dataDir],
                ]}
              />
            )}
          </CardBody>
        </Card>
        <Card aria-labelledby="diag-services">
          <CardHeader id="diag-services" title="Services" />
          <CardBody>
            <DetailList
              testId="diag-services"
              items={[
                ['Core service', core.status],
                [
                  'Database',
                  core.health === undefined
                    ? 'unknown'
                    : `ok, schema v${String(core.health.database.schemaVersion)}`,
                ],
                [
                  'Secret storage',
                  vault === undefined
                    ? secrets.isError
                      ? 'unknown'
                      : 'checking…'
                    : !vault.available
                      ? 'unavailable'
                      : vault.strong
                        ? 'system encryption'
                        : 'weak (no system keyring)',
                ],
              ]}
            />
          </CardBody>
        </Card>
      </div>
      <StatePanel state="not-implemented" title="More checks are on the way">
        Browser detection, disk space and fix-it tips are planned in work packages 10 and 17. The AI
        connection test is on the AI Models screen.
      </StatePanel>
    </Page>
  );
}
