import type { Approval, RiskClass } from '@qevritho/contracts';
import { Check, ShieldQuestion, X } from 'lucide-react';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { Notice } from '../../components/ui/notice';
import { QueryErrorPanel } from '../../components/ui/state-panel';
import { useApprovals, useDecideApproval } from '../../lib/queries';
import { dateTime } from './run-labels';

const RISK_LABELS: Record<RiskClass, { label: string; tone: 'neutral' | 'warning' | 'danger' }> = {
  safe: { label: 'Safe', tone: 'neutral' },
  state_changing: { label: 'Changes data', tone: 'warning' },
  sensitive: { label: 'Sensitive', tone: 'warning' },
  destructive: { label: 'Destructive', tone: 'danger' },
};

const STATUS_LABELS: Record<
  Approval['status'],
  { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }
> = {
  pending: { label: 'Waiting for you', tone: 'warning' },
  approved: { label: 'Approved', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  expired: { label: 'Expired', tone: 'neutral' },
};

function ApprovalItem({ approval }: { approval: Approval }) {
  const decide = useDecideApproval(approval.runId);
  const risk = RISK_LABELS[approval.risk];
  const status = STATUS_LABELS[approval.status];
  return (
    <li className="grid gap-2 py-3" aria-label={`Approval: ${approval.summary}`}>
      <div className="flex items-center gap-2">
        <span className="flex-1 font-medium">{approval.summary}</span>
        <Badge tone={risk.tone}>{risk.label}</Badge>
        <Badge tone={status.tone}>{status.label}</Badge>
      </div>
      {approval.reasons.length > 0 && (
        <ul className="list-disc pl-5 text-[12px] text-muted">
          {approval.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
      <p className="text-xs text-faint">
        Asked {dateTime.format(approval.createdAt)}
        {approval.decidedAt !== undefined && `, answered ${dateTime.format(approval.decidedAt)}`}
      </p>
      {approval.status === 'pending' && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="primary"
            disabled={decide.isPending}
            onClick={() => {
              decide.mutate({ approvalId: approval.id, decision: 'approve' });
            }}
          >
            <Check className="size-3.5" aria-hidden="true" />
            Approve
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={decide.isPending}
            onClick={() => {
              decide.mutate({ approvalId: approval.id, decision: 'reject' });
            }}
          >
            <X className="size-3.5" aria-hidden="true" />
            Reject
          </Button>
        </div>
      )}
      {decide.isError && <Notice tone="danger">{decide.error.message}</Notice>}
    </li>
  );
}

/**
 * Actions the safety rules stopped to ask about. Hidden when a run has none. A run carries on
 * after an answer once the orchestrator exists (work package 13).
 */
export function ApprovalsCard({ runId }: { runId: string }) {
  const query = useApprovals(runId);
  const client = useQueryClient();
  useEffect(
    () =>
      window.qevritho.subscribe('approval.requested', (approval) => {
        if (approval.runId === runId) {
          void client.invalidateQueries({ queryKey: ['approvals.list', runId] });
        }
      }),
    [client, runId],
  );
  if (query.isSuccess && query.data.length === 0) return null;
  return (
    <Card aria-labelledby="approvals-heading">
      <CardHeader
        id="approvals-heading"
        title="Approvals"
        icon={<ShieldQuestion className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody>
        {query.isError && <QueryErrorPanel error={query.error} what="Approvals" />}
        {query.isSuccess && (
          <ul className="divide-y divide-border">
            {query.data.map((approval) => (
              <ApprovalItem key={approval.id} approval={approval} />
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
