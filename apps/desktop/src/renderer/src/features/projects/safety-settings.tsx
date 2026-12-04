import {
  policyFor,
  riskAtMost,
  type EnvironmentDetail,
  type RiskClass,
  type SafetyPermissions,
} from '@qevritho/contracts';
import { ShieldHalf } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/field';
import { useProjectMutation } from '../../lib/queries';
import { FormDialog } from './form-dialog';

type Outcome = 'runs' | 'asks first' | 'blocked';

const TONES: Record<Outcome, 'success' | 'warning' | 'danger'> = {
  runs: 'success',
  'asks first': 'warning',
  blocked: 'danger',
};

const ROWS: { risk: RiskClass; label: string; payment?: true }[] = [
  { risk: 'state_changing', label: 'Changing data (add to cart, save, submit)' },
  { risk: 'sensitive', label: 'Logging in, sending, posting, uploading' },
  { risk: 'destructive', label: 'Deleting or cancelling' },
  { risk: 'destructive', label: 'Paying, ordering, checking out', payment: true },
];

/** What happens to each kind of action, from the same rules the safety gate uses. */
export function safetyOutcomes(
  isProduction: boolean,
  permissions: SafetyPermissions,
): { label: string; outcome: Outcome }[] {
  const policy = policyFor(isProduction, permissions);
  return ROWS.map(({ risk, label, payment }) => {
    let outcome: Outcome;
    if (payment === true && !policy.paymentsAllowed) outcome = 'blocked';
    else if (riskAtMost(risk, policy.runWithoutAsking)) outcome = 'runs';
    else if (riskAtMost(risk, policy.mayAsk)) outcome = 'asks first';
    else outcome = 'blocked';
    return { label, outcome };
  });
}

function OutcomeTable({ rows }: { rows: { label: string; outcome: Outcome }[] }) {
  return (
    <dl className="grid grid-cols-[1fr_max-content] gap-x-4 gap-y-1 text-[12px]">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted">{row.label}</dt>
          <dd>
            <Badge tone={TONES[row.outcome]}>{row.outcome}</Badge>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SafetyDialog({
  env,
  open,
  onOpenChange,
}: {
  env: EnvironmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useProjectMutation('scope.setPermissions');
  const [draft, setDraft] = useState<SafetyPermissions>({
    allowStateChanging: env.scope?.allowStateChanging ?? false,
    allowSensitive: env.scope?.allowSensitive ?? false,
    allowDestructive: env.scope?.allowDestructive ?? false,
  });
  const toggle = (key: keyof SafetyPermissions, label: string) => (
    <Checkbox
      name={key}
      checked={draft[key]}
      onChange={(e) => {
        setDraft({ ...draft, [key]: e.target.checked });
      }}
      label={label}
    />
  );
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Safety for ${env.name}`}
      description="QEVRITHO checks every action before it runs. These switches loosen the rules for this environment only."
      submitLabel="Save safety settings"
      busy={save.isPending}
      error={save.error?.message}
      onSubmit={() => {
        save.mutate(
          { environmentId: env.id, ...draft },
          {
            onSuccess: () => {
              onOpenChange(false);
            },
          },
        );
      }}
    >
      <div className="grid gap-3">
        {env.isProduction &&
          toggle('allowStateChanging', 'Change data (add to cart, save) without asking')}
        {toggle(
          'allowSensitive',
          env.isProduction
            ? 'Allow asking about logins, messages, posts and uploads'
            : 'Log in, send, post and upload without asking',
        )}
        {env.isProduction &&
          toggle('allowDestructive', 'Allow asking about deleting or cancelling')}
        <OutcomeTable rows={safetyOutcomes(env.isProduction, draft)} />
        <p className="text-[12px] text-faint">
          {env.isProduction
            ? 'Payments and checkouts are never submitted on production. A payment sandbox mode is planned for a later phase.'
            : 'Deleting, cancelling and paying always ask first.'}
        </p>
      </div>
    </FormDialog>
  );
}

/** The safety section of an environment card. Shown once the scope is confirmed. */
export function SafetySection({ env }: { env: EnvironmentDetail }) {
  const [open, setOpen] = useState(false);
  const scope = env.scope;
  if (scope === null || !scope.authorizationAttested) return null;
  return (
    <section aria-label="Safety" className="grid gap-2 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-muted">
          <ShieldHalf className="size-4" aria-hidden="true" />
          Safety
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setOpen(true);
          }}
        >
          Safety settings
        </Button>
      </div>
      <OutcomeTable rows={safetyOutcomes(env.isProduction, scope)} />
      {open && <SafetyDialog env={env} open={open} onOpenChange={setOpen} />}
    </section>
  );
}
