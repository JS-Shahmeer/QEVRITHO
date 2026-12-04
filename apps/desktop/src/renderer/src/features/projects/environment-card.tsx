import type { EnvironmentDetail } from '@qevritho/contracts';
import { KeyRound, Pencil, Plus, ShieldAlert, ShieldCheck, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { Field, Input, Select } from '../../components/ui/field';
import { useProjectMutation } from '../../lib/queries';
import { ENVIRONMENT_KINDS, lines, type EnvironmentKindValue } from './form-bits';
import { FormDialog } from './form-dialog';
import { SafetySection } from './safety-settings';
import { ScopeFields, type ScopeDraft } from './scope-form';

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function ScopeDialog({
  env,
  open,
  onOpenChange,
}: {
  env: EnvironmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const attest = useProjectMutation('scope.attest');
  const [draft, setDraft] = useState<ScopeDraft>(() => ({
    allowedOrigins: (env.scope?.allowedOrigins ?? [new URL(env.baseUrl).origin]).join('\n'),
    excludedPaths: (env.scope?.excludedPaths ?? []).join('\n'),
    confirmed: false,
  }));
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Scope for ${env.name}`}
      description="Saving asks you to confirm your authorization again."
      submitLabel="Confirm scope"
      busy={attest.isPending}
      canSubmit={draft.confirmed}
      error={attest.error?.message}
      onSubmit={() => {
        attest.mutate(
          {
            environmentId: env.id,
            allowedOrigins: lines(draft.allowedOrigins),
            excludedPaths: lines(draft.excludedPaths),
            confirmAuthorized: true,
          },
          {
            onSuccess: () => {
              onOpenChange(false);
            },
          },
        );
      }}
    >
      <ScopeFields draft={draft} onChange={setDraft} production={env.isProduction} />
    </FormDialog>
  );
}

function EditEnvironmentDialog({
  env,
  open,
  onOpenChange,
}: {
  env: EnvironmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useProjectMutation('environments.update');
  const [name, setName] = useState(env.name);
  const [kind, setKind] = useState<EnvironmentKindValue>(env.kind);
  const [baseUrl, setBaseUrl] = useState(env.baseUrl);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Edit ${env.name}`}
      description="Moving to a site outside the allowed list withdraws the authorization."
      submitLabel="Save"
      busy={update.isPending}
      error={update.error?.message}
      onSubmit={() => {
        update.mutate(
          { environmentId: env.id, name, kind, baseUrl },
          {
            onSuccess: () => {
              onOpenChange(false);
            },
          },
        );
      }}
    >
      <EnvironmentFields
        name={name}
        setName={setName}
        kind={kind}
        setKind={setKind}
        baseUrl={baseUrl}
        setBaseUrl={setBaseUrl}
      />
    </FormDialog>
  );
}

export function EnvironmentFields(props: {
  name: string;
  setName: (v: string) => void;
  kind: EnvironmentKindValue;
  setKind: (v: EnvironmentKindValue) => void;
  baseUrl: string;
  setBaseUrl: (v: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Environment name">
          <Input
            name="environment-name"
            value={props.name}
            onChange={(e) => {
              props.setName(e.target.value);
            }}
            required
            maxLength={120}
          />
        </Field>
        <Field label="Environment type">
          <Select
            value={props.kind}
            onChange={(e) => {
              props.setKind(e.target.value as EnvironmentKindValue);
            }}
          >
            {ENVIRONMENT_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Website address">
        <Input
          name="environment-url"
          type="url"
          value={props.baseUrl}
          onChange={(e) => {
            props.setBaseUrl(e.target.value);
          }}
          required
          spellCheck={false}
        />
      </Field>
    </>
  );
}

function DeleteEnvironmentDialog({
  env,
  open,
  onOpenChange,
}: {
  env: EnvironmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const remove = useProjectMutation('environments.delete');
  const [confirmName, setConfirmName] = useState('');
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete ${env.name}?`}
      description="Its scope, test logins and results are deleted too. This can't be undone."
      submitLabel="Delete environment"
      submitVariant="danger"
      busy={remove.isPending}
      canSubmit={confirmName.trim() === env.name}
      error={remove.error?.message}
      onSubmit={() => {
        remove.mutate({ environmentId: env.id, confirmName });
      }}
    >
      <Field label={`Type "${env.name}" to confirm`}>
        <Input
          name="confirm-name"
          value={confirmName}
          onChange={(e) => {
            setConfirmName(e.target.value);
          }}
          autoComplete="off"
        />
      </Field>
    </FormDialog>
  );
}

function TestLoginDialog({
  env,
  open,
  onOpenChange,
}: {
  env: EnvironmentDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const save = useProjectMutation('credentials.set');
  const [form, setForm] = useState({ label: 'Test user', username: '', password: '' });
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Add a test login"
      description="Encrypted on this computer and only used to sign in during runs. A login with the same label is replaced."
      submitLabel="Save login"
      busy={save.isPending}
      error={save.error?.message}
      onSubmit={() => {
        save.mutate(
          { environmentId: env.id, ...form },
          {
            onSuccess: () => {
              onOpenChange(false);
            },
          },
        );
        setForm((f) => ({ ...f, password: '' }));
      }}
    >
      <Field label="Label">
        <Input
          name="login-label"
          value={form.label}
          onChange={(e) => {
            setForm({ ...form, label: e.target.value });
          }}
          required
          maxLength={60}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Username">
          <Input
            name="login-username"
            value={form.username}
            onChange={(e) => {
              setForm({ ...form, username: e.target.value });
            }}
            autoComplete="off"
            spellCheck={false}
            required
          />
        </Field>
        <Field label="Password">
          <Input
            name="login-password"
            type="password"
            value={form.password}
            onChange={(e) => {
              setForm({ ...form, password: e.target.value });
            }}
            autoComplete="new-password"
            required
          />
        </Field>
      </div>
    </FormDialog>
  );
}

type DialogName = 'scope' | 'edit' | 'delete' | 'login';

export function EnvironmentCard({
  env,
  canDelete,
}: {
  env: EnvironmentDetail;
  canDelete: boolean;
}) {
  const [dialog, setDialog] = useState<DialogName>();
  const removeLogin = useProjectMutation('credentials.delete');
  const openState = (name: DialogName) => ({
    open: dialog === name,
    onOpenChange: (open: boolean) => {
      setDialog(open ? name : undefined);
    },
  });
  const attested = env.scope?.authorizationAttested === true;

  return (
    <Card aria-label={`Environment ${env.name}`} data-testid="environment-card">
      <CardHeader
        title={env.name}
        icon={
          <Badge tone={env.isProduction ? 'danger' : 'neutral'}>
            {env.isProduction ? 'Production' : env.kind}
          </Badge>
        }
        actions={
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Edit ${env.name}`}
              onClick={() => {
                setDialog('edit');
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
            </Button>
            {canDelete && (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Delete ${env.name}`}
                onClick={() => {
                  setDialog('delete');
                }}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            )}
          </div>
        }
      />
      <CardBody className="grid gap-4">
        <p className="font-mono text-[12px] break-all">{env.baseUrl}</p>

        <section aria-label="Scope" className="grid gap-2">
          <div className="flex items-center justify-between gap-3">
            {attested ? (
              <span className="flex items-center gap-2 text-success" data-testid="scope-status">
                <ShieldCheck className="size-4" aria-hidden="true" />
                Authorized
                {env.scope?.attestedAt !== undefined &&
                  ` on ${dateTime.format(env.scope.attestedAt)}`}
              </span>
            ) : (
              <span className="flex items-center gap-2 text-warning" data-testid="scope-status">
                <ShieldAlert className="size-4" aria-hidden="true" />
                Not authorized yet. Runs can't start here.
              </span>
            )}
            <Button
              size="sm"
              variant={attested ? 'secondary' : 'primary'}
              onClick={() => {
                setDialog('scope');
              }}
            >
              {attested ? 'Edit scope' : 'Authorize'}
            </Button>
          </div>
          {env.scope !== null && (
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-[12px]">
              <dt className="text-muted">Allowed</dt>
              <dd className="font-mono">{env.scope.allowedOrigins.join(', ')}</dd>
              <dt className="text-muted">Never visit</dt>
              <dd className="font-mono">
                {env.scope.excludedPaths.length === 0 ? '—' : env.scope.excludedPaths.join(', ')}
              </dd>
            </dl>
          )}
        </section>

        <SafetySection env={env} />

        <section aria-label="Test logins" className="grid gap-2 border-t border-border pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted">
              <KeyRound className="size-4" aria-hidden="true" />
              Test logins
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setDialog('login');
              }}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              Add login
            </Button>
          </div>
          {env.credentials.length === 0 ? (
            <p className="text-faint">None. Add one if the site needs signing in.</p>
          ) : (
            <ul className="grid gap-1" data-testid="credential-list">
              {env.credentials.map((c) => (
                <li key={c.id} className="flex items-center gap-2">
                  <span>{c.label}</span>
                  {!c.usable && <Badge tone="warning">Needs saving again</Badge>}
                  <span className="flex-1" />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove login ${c.label}`}
                    disabled={removeLogin.isPending}
                    onClick={() => {
                      removeLogin.mutate({ credentialId: c.id });
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardBody>

      {dialog === 'scope' && <ScopeDialog env={env} {...openState('scope')} />}
      {dialog === 'edit' && <EditEnvironmentDialog env={env} {...openState('edit')} />}
      {dialog === 'delete' && <DeleteEnvironmentDialog env={env} {...openState('delete')} />}
      {dialog === 'login' && <TestLoginDialog env={env} {...openState('login')} />}
    </Card>
  );
}
