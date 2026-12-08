import type { DiagnosticCheck, DiagnosticStatus } from '@qevritho/contracts';
import { RefreshCw, Stethoscope } from 'lucide-react';
import { StatusDot, type Tone } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { useDiagnostics } from '../../lib/queries';

const STATUS: Record<DiagnosticStatus, { tone: Tone; label: string }> = {
  ok: { tone: 'success', label: 'OK' },
  warning: { tone: 'warning', label: 'Check' },
  error: { tone: 'danger', label: 'Needs attention' },
};

/** One check with what was found and, when it isn't ok, what to do. */
export function CheckRow({ check }: { check: DiagnosticCheck }) {
  const status = STATUS[check.status];
  return (
    <li className="flex items-start justify-between gap-4 py-3" data-check={check.id}>
      <div className="min-w-0">
        <p className="font-medium">{check.title}</p>
        <p className="text-muted">{check.detail}</p>
        {check.remediation !== undefined && (
          <p className="mt-1 text-sm" data-testid={`fix-${check.id}`}>
            {check.remediation}
          </p>
        )}
      </div>
      <StatusDot tone={status.tone} label={status.label} />
    </li>
  );
}

/** Browser, data folder, disk space and database checks, with a button to run them again. */
export function ChecksCard() {
  const diagnostics = useDiagnostics();
  return (
    <Card aria-labelledby="checks-heading">
      <CardHeader
        id="checks-heading"
        title="Checks"
        icon={<Stethoscope className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <Button
            size="sm"
            onClick={() => void diagnostics.refetch()}
            disabled={diagnostics.isFetching}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {diagnostics.isFetching ? 'Checking…' : 'Check again'}
          </Button>
        }
      />
      <CardBody>
        {diagnostics.isPending && (
          <StatePanel state="loading" title="Checking this computer…">
            Starting the browser takes a few seconds.
          </StatePanel>
        )}
        {diagnostics.isError && <QueryErrorPanel error={diagnostics.error} what="Checks" />}
        {diagnostics.isSuccess && (
          <ul className="divide-y divide-border" data-testid="diag-checks">
            {diagnostics.data.checks.map((check) => (
              <CheckRow key={check.id} check={check} />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
