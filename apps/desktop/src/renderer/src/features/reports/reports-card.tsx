import { isTerminalRunState, type ReportFormat, type TestRun } from '@qevritho/contracts';
import { FileCode2, FileJson, FileText, FolderOpen } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { invoke } from '../../lib/ipc';
import { useExportReport, useReports } from '../../lib/queries';
import { dateTime } from '../runs/run-labels';

const FORMATS: readonly { format: ReportFormat; label: string; icon: typeof FileText }[] = [
  { format: 'html', label: 'HTML', icon: FileCode2 },
  { format: 'pdf', label: 'PDF', icon: FileText },
  { format: 'json', label: 'JSON', icon: FileJson },
];

/** Export a finished run as HTML, PDF or JSON, and find the files again. */
export function ReportsCard({ run }: { run: TestRun }) {
  const reports = useReports(run.projectId, run.id);
  const exporter = useExportReport();
  const finished = isTerminalRunState(run.state);
  return (
    <Card aria-labelledby="reports-heading">
      <CardHeader
        id="reports-heading"
        title="Reports"
        icon={<FileText className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <div className="flex gap-2">
            {FORMATS.map(({ format, label, icon: Icon }) => (
              <Button
                key={format}
                size="sm"
                disabled={!finished || exporter.isPending}
                title={finished ? undefined : 'Reports are available once the run has finished'}
                onClick={() => {
                  exporter.mutate({ runId: run.id, format });
                }}
              >
                <Icon className="size-3.5" aria-hidden="true" />
                Export {label}
              </Button>
            ))}
          </div>
        }
      />
      <CardBody className="space-y-3">
        {exporter.isPending && <StatePanel state="loading" title="Writing the report…" />}
        {exporter.error !== null && (
          <p role="alert" className="text-danger">
            {exporter.error.message}
          </p>
        )}
        {reports.isError && <QueryErrorPanel error={reports.error} what="Reports" />}
        {reports.isSuccess && reports.data.length === 0 && !exporter.isPending && (
          <p className="text-sm text-muted">
            {finished
              ? 'No report yet. Reports are built from what this run stored, with secrets removed, and open without a network.'
              : 'Reports are available once the run has finished.'}
          </p>
        )}
        {reports.isSuccess && reports.data.length > 0 && (
          <ul className="divide-y divide-border" data-testid="report-files">
            {reports.data.map((report) => (
              <li key={report.id} className="flex items-center gap-3 py-2">
                <Badge>{report.format.toUpperCase()}</Badge>
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]">
                  {report.fileName}
                </span>
                <span className="text-xs text-muted">{dateTime.format(report.createdAt)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    void invoke('reports.show', { reportId: report.id });
                  }}
                >
                  <FolderOpen className="size-3.5" aria-hidden="true" />
                  Show in folder
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
