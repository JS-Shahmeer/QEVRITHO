import type { UsageTotals } from '@qevritho/contracts';
import { Receipt } from 'lucide-react';
import { Badge } from '../../components/ui/badge';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { useUsage } from '../../lib/queries';

/** Micro-dollars as dollars: cents for normal amounts, more digits for tiny ones. */
export function formatUsd(micros: number): string {
  const dollars = micros / 1_000_000;
  if (dollars === 0) return '$0.00';
  if (dollars < 0.01) return `$${dollars.toFixed(4)}`;
  return `$${dollars.toFixed(2)}`;
}

const tokens = (n: number) => n.toLocaleString('en-US');

function Totals({ title, totals, testId }: { title: string; totals: UsageTotals; testId: string }) {
  return (
    <div
      className="rounded-control border border-border bg-surface-3 px-4 py-3"
      data-testid={testId}
    >
      <div className="text-xs text-faint">{title}</div>
      <div className="mt-1 text-lg font-semibold">{formatUsd(totals.costUsdMicros)}</div>
      <div className="text-xs text-muted">
        {tokens(totals.calls)} calls · {tokens(totals.inputTokens)} in ·{' '}
        {tokens(totals.outputTokens)} out · {tokens(totals.cacheReadTokens)} cached
      </div>
    </div>
  );
}

export function UsageCard() {
  const usage = useUsage();
  return (
    <Card aria-labelledby="usage-heading">
      <CardHeader
        id="usage-heading"
        title="Usage and cost"
        icon={<Receipt className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody className="flex flex-col gap-4">
        <p className="text-muted">
          Every AI call is recorded with its tokens and an estimated cost from Anthropic list
          prices. Your Anthropic invoice is the final word.
        </p>
        {usage.isPending && <StatePanel state="loading" title="Loading usage…" />}
        {usage.isError && <QueryErrorPanel error={usage.error} what="Usage" />}
        {usage.isSuccess && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Totals title="Last 30 days" totals={usage.data.last30Days} testId="usage-30d" />
              <Totals title="All time" totals={usage.data.allTime} testId="usage-all" />
            </div>
            {usage.data.recent.length === 0 ? (
              <StatePanel state="empty" title="No AI calls yet" />
            ) : (
              <table className="w-full text-left" data-testid="usage-recent">
                <thead className="text-xs text-faint">
                  <tr>
                    <th className="py-1.5 font-medium">When</th>
                    <th className="py-1.5 font-medium">Purpose</th>
                    <th className="py-1.5 font-medium">Model</th>
                    <th className="py-1.5 text-right font-medium">Tokens in / out</th>
                    <th className="py-1.5 text-right font-medium">Cost</th>
                    <th className="py-1.5 text-right font-medium">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {usage.data.recent.map((call) => (
                    <tr key={call.id}>
                      <td className="py-1.5 text-xs text-muted">
                        {new Date(call.createdAt).toLocaleString()}
                      </td>
                      <td className="py-1.5">{call.purpose}</td>
                      <td className="py-1.5 font-mono text-[12px]">{call.modelId}</td>
                      <td className="py-1.5 text-right font-mono text-[12px]">
                        {tokens(call.inputTokens)} / {tokens(call.outputTokens)}
                      </td>
                      <td className="py-1.5 text-right font-mono text-[12px]">
                        {formatUsd(call.costUsdMicros)}
                      </td>
                      <td className="py-1.5 text-right">
                        <Badge tone={call.status === 'ok' ? 'success' : 'danger'}>
                          {call.status === 'ok' ? 'ok' : (call.errorKind ?? call.status)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
