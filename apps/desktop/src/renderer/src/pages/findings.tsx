import { FindingStatus } from '@qevritho/contracts';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Badge } from '../components/ui/badge';
import { Card, CardBody, CardHeader } from '../components/ui/card';
import { Field, Select } from '../components/ui/field';
import { DetailList, Page } from '../components/ui/page';
import { QueryErrorPanel, StatePanel } from '../components/ui/state-panel';
import {
  CATEGORY_LABELS,
  CONFIDENCE_LABELS,
  FINDING_STATUS_LABELS,
  filterFindings,
  ORACLE_LABELS,
  SEVERITY_LABELS,
  type StatusFilter,
} from '../features/findings/labels';
import { EvidenceList } from '../features/runs/evidence-list';
import { FindingRows } from '../features/runs/live';
import { useFinding, useFindings, useProjects, useSetFindingStatus } from '../lib/queries';

export function FindingsPage() {
  const projects = useProjects();
  const list = projects.data ?? [];
  const [chosen, setChosen] = useState<string>();
  const projectId = chosen ?? list[0]?.id;
  const [filter, setFilter] = useState<StatusFilter>('unresolved');
  const findings = useFindings(projectId);
  const shown = filterFindings(findings.data ?? [], filter);
  return (
    <Page
      title="Findings"
      description="Bugs the agent confirmed, with reproduction steps and evidence."
    >
      {projects.isPending && <StatePanel state="loading" title="Loading…" />}
      {projects.isError && <QueryErrorPanel error={projects.error} what="Projects" />}
      {projects.isSuccess && list.length === 0 && (
        <StatePanel state="empty" title="Create a project first">
          Findings belong to a project.
        </StatePanel>
      )}
      {projects.isSuccess && list.length > 0 && (
        <>
          <div className="flex gap-4">
            <Field label="Project">
              <Select
                name="project"
                value={projectId ?? ''}
                onChange={(e) => {
                  setChosen(e.target.value);
                }}
              >
                {list.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select
                name="status"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as StatusFilter);
                }}
              >
                <option value="unresolved">Open or triaged</option>
                <option value="all">All</option>
                {FindingStatus.options.map((s) => (
                  <option key={s} value={s}>
                    {FINDING_STATUS_LABELS[s].label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {findings.isPending && <StatePanel state="loading" title="Loading findings…" />}
          {findings.isError && <QueryErrorPanel error={findings.error} what="Findings" />}
          {findings.isSuccess && shown.length === 0 && (
            <StatePanel state="empty" title="No findings here">
              {findings.data.length === 0
                ? 'Runs of this project have not found any problems yet.'
                : 'No finding has this status.'}
            </StatePanel>
          )}
          {shown.length > 0 && (
            <Card>
              <CardBody>
                <FindingRows findings={shown} />
              </CardBody>
            </Card>
          )}
        </>
      )}
    </Page>
  );
}

export function FindingDetailPage() {
  const { findingId = '' } = useParams();
  const query = useFinding(findingId);
  const setStatus = useSetFindingStatus();
  const back = (
    <Link to="/findings" className="-mt-4 flex items-center gap-1 text-muted hover:text-text">
      <ArrowLeft className="size-4" aria-hidden="true" />
      All findings
    </Link>
  );
  if (query.isPending) {
    return (
      <Page title="Finding">
        <StatePanel state="loading" title="Loading finding…" />
      </Page>
    );
  }
  if (query.isError) {
    return (
      <Page title="Finding">
        {back}
        <QueryErrorPanel error={query.error} what="This finding" />
      </Page>
    );
  }
  const finding = query.data;
  const severity = SEVERITY_LABELS[finding.severity];
  const runLink = (runId: string) => (
    <Link to={`/projects/${finding.projectId}/runs/${runId}`} className="text-accent underline">
      {runId}
    </Link>
  );
  return (
    <Page
      title={`${finding.displayKey}: ${finding.title}`}
      actions={
        <div className="flex items-end gap-2">
          <Badge tone={severity.tone}>{severity.label}</Badge>
          <Field label="Status">
            <Select
              name="finding-status"
              value={finding.status}
              disabled={setStatus.isPending}
              onChange={(e) => {
                const status = FindingStatus.parse(e.target.value);
                setStatus.mutate({ findingId: finding.id, status });
              }}
            >
              {FindingStatus.options.map((s) => (
                <option key={s} value={s}>
                  {FINDING_STATUS_LABELS[s].label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      }
    >
      {back}
      {setStatus.error !== null && (
        <p role="alert" className="text-danger">
          {setStatus.error.message}
        </p>
      )}
      <Card aria-labelledby="finding-heading">
        <CardHeader id="finding-heading" title="What was found" />
        <CardBody className="space-y-4">
          {finding.description !== '' && (
            <p className="whitespace-pre-wrap">{finding.description}</p>
          )}
          <DetailList
            items={[
              ['Category', CATEGORY_LABELS[finding.category]],
              ['Confidence', CONFIDENCE_LABELS[finding.confidence]],
              ['Checked by', ORACLE_LABELS[finding.oracleLevel]],
              ...(finding.url === undefined ? [] : [['Page', finding.url] as const]),
              ['First seen', runLink(finding.firstSeenRunId)],
              ['Last seen', runLink(finding.lastSeenRunId)],
            ]}
          />
          {(finding.expected !== undefined || finding.actual !== undefined) && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <h3 className="text-xs font-semibold text-muted">Expected</h3>
                <p>{finding.expected ?? '—'}</p>
              </div>
              <div>
                <h3 className="text-xs font-semibold text-muted">Actual</h3>
                <p>{finding.actual ?? '—'}</p>
              </div>
            </div>
          )}
        </CardBody>
      </Card>
      <Card aria-labelledby="repro-heading">
        <CardHeader id="repro-heading" title="Steps to reproduce" />
        <CardBody>
          {finding.reproSteps.length === 0 ? (
            <p className="text-muted">No steps were recorded.</p>
          ) : (
            <ol className="list-decimal space-y-1 pl-5" data-testid="repro-steps">
              {[...finding.reproSteps]
                .sort((a, b) => a.order - b.order)
                .map((step) => (
                  <li key={step.order}>{step.description}</li>
                ))}
            </ol>
          )}
        </CardBody>
      </Card>
      {(finding.rootCause !== undefined || finding.suggestedFix !== undefined) && (
        <Card aria-labelledby="analysis-heading">
          <CardHeader id="analysis-heading" title="Analysis" />
          <CardBody className="space-y-3">
            {finding.rootCause !== undefined && (
              <div>
                <h3 className="text-xs font-semibold text-muted">Likely cause</h3>
                <p className="whitespace-pre-wrap">{finding.rootCause}</p>
              </div>
            )}
            {finding.suggestedFix !== undefined && (
              <div>
                <h3 className="text-xs font-semibold text-muted">Suggested fix</h3>
                <p className="whitespace-pre-wrap">{finding.suggestedFix}</p>
              </div>
            )}
          </CardBody>
        </Card>
      )}
      <EvidenceList
        runId={finding.lastSeenRunId}
        only={finding.evidenceIds}
        title="Evidence (latest run)"
      />
      {finding.firstSeenRunId !== finding.lastSeenRunId && (
        <EvidenceList
          runId={finding.firstSeenRunId}
          only={finding.evidenceIds}
          title="Evidence (first run)"
        />
      )}
    </Page>
  );
}
