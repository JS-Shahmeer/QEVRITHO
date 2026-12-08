import {
  EVIDENCE_HOST,
  EVIDENCE_SCHEME,
  type Evidence,
  type EvidenceKind,
} from '@qevritho/contracts';
import { FileArchive, FileText, ImageOff } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { useEvidence, useEvidenceText } from '../../lib/queries';
import { formatBytes } from './run-labels';

const KIND_LABELS: Record<EvidenceKind, string> = {
  screenshot: 'Screenshot',
  video: 'Video',
  trace: 'Browser trace',
  console_log: 'Console log',
  network_log: 'Network log',
  har: 'Network recording (HAR)',
  dom_snapshot: 'Page HTML',
  aria_snapshot: 'Page structure',
  engine_log: 'Engine log',
  scanner_output: 'Scanner output',
  metric: 'Measurements',
};

const TEXT_KINDS = new Set<EvidenceKind>([
  'console_log',
  'network_log',
  'har',
  'dom_snapshot',
  'aria_snapshot',
  'engine_log',
  'scanner_output',
  'metric',
]);

/** Images and videos load through the evidence protocol by id; nothing else does. */
export function evidenceUrl(evidenceId: string): string {
  return `${EVIDENCE_SCHEME}://${EVIDENCE_HOST}/${evidenceId}`;
}

function RedactionBadge({ state }: { state: Evidence['redactionState'] }) {
  if (state === 'redacted') return <Badge tone="success">Secrets removed</Badge>;
  if (state === 'raw_never_exported') return <Badge tone="warning">Raw, never exported</Badge>;
  return null;
}

function Screenshot({ item }: { item: Evidence }) {
  const [failed, setFailed] = useState(false);
  const caption = item.label ?? KIND_LABELS.screenshot;
  return (
    <figure className="overflow-hidden rounded-card border border-border bg-surface-3">
      {failed ? (
        <div className="flex aspect-video items-center justify-center gap-2 text-sm text-muted">
          <ImageOff className="size-4" aria-hidden="true" />
          This screenshot could not be loaded.
        </div>
      ) : item.kind === 'video' ? (
        <video
          src={evidenceUrl(item.id)}
          controls
          className="aspect-video w-full bg-black"
          aria-label={caption}
          onError={() => {
            setFailed(true);
          }}
        />
      ) : (
        <img
          src={evidenceUrl(item.id)}
          alt={caption}
          className="w-full"
          onError={() => {
            setFailed(true);
          }}
        />
      )}
      <figcaption className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted">
        <span className="truncate">{caption}</span>
        <span>{formatBytes(item.sizeBytes)}</span>
      </figcaption>
    </figure>
  );
}

function TextEvidence({ item }: { item: Evidence }) {
  const [open, setOpen] = useState(false);
  const text = useEvidenceText(item.id, open);
  return (
    <details
      className="rounded-card border border-border bg-surface-3"
      onToggle={(event) => {
        setOpen(event.currentTarget.open);
      }}
    >
      <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
        <FileText className="size-4 text-muted" aria-hidden="true" />
        <span className="flex-1 font-medium">{item.label ?? KIND_LABELS[item.kind]}</span>
        <span className="text-xs text-muted">{KIND_LABELS[item.kind]}</span>
        <RedactionBadge state={item.redactionState} />
        <span className="text-xs text-muted">{formatBytes(item.sizeBytes)}</span>
      </summary>
      <div className="border-t border-border px-3 py-2">
        {text.isPending && <p className="text-sm text-muted">Loading…</p>}
        {text.isError && <p className="text-sm text-danger">{text.error.message}</p>}
        {text.isSuccess && (
          <>
            <pre
              className="max-h-80 overflow-auto font-mono text-xs whitespace-pre-wrap"
              data-testid="evidence-text"
            >
              {text.data.text}
            </pre>
            {text.data.truncated && (
              <p className="mt-2 text-xs text-muted">Only the first 256 KB is shown.</p>
            )}
          </>
        )}
      </div>
    </details>
  );
}

function OtherEvidence({ item }: { item: Evidence }) {
  return (
    <div className="flex items-center gap-2 rounded-card border border-border bg-surface-3 px-3 py-2 text-sm">
      <FileArchive className="size-4 text-muted" aria-hidden="true" />
      <span className="flex-1 font-medium">{item.label ?? KIND_LABELS[item.kind]}</span>
      <span className="text-xs text-muted">{KIND_LABELS[item.kind]}</span>
      <RedactionBadge state={item.redactionState} />
      <span className="text-xs text-muted">{formatBytes(item.sizeBytes)}</span>
      <span className="text-xs text-faint">
        Kept on this computer; not viewable in the app yet.
      </span>
    </div>
  );
}

/** Everything a run captured: screenshots first, then text you can open, then other files. */
/** A run's evidence; `only` narrows it to the given ids (a finding's evidence). */
export function EvidenceList({
  runId,
  only,
  title = 'Evidence',
}: {
  runId: string;
  only?: readonly string[];
  title?: string;
}) {
  const query = useEvidence(runId);
  const all = query.data ?? [];
  const items = only === undefined ? all : all.filter((e) => only.includes(e.id));
  const visual = items.filter((e) => e.kind === 'screenshot' || e.kind === 'video');
  const text = items.filter((e) => TEXT_KINDS.has(e.kind));
  const other = items.filter((e) => !visual.includes(e) && !text.includes(e));
  return (
    <Card aria-labelledby="evidence-heading">
      <CardHeader id="evidence-heading" title={title} />
      <CardBody className="space-y-4">
        {query.isPending && <StatePanel state="loading" title="Loading evidence…" />}
        {query.isError && <QueryErrorPanel error={query.error} what="Evidence" />}
        {query.isSuccess && items.length === 0 && (
          <StatePanel
            state="empty"
            title={only === undefined ? 'No evidence for this run' : 'No evidence in this run'}
          />
        )}
        {visual.length > 0 && (
          <div className="grid grid-cols-2 gap-4">
            {visual.map((item) => (
              <Screenshot key={item.id} item={item} />
            ))}
          </div>
        )}
        {text.map((item) => (
          <TextEvidence key={item.id} item={item} />
        ))}
        {other.map((item) => (
          <OtherEvidence key={item.id} item={item} />
        ))}
      </CardBody>
    </Card>
  );
}
