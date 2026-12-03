import type { SecretSummary } from '@qevritho/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { Field, Input, Select } from '../../components/ui/field';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { cn } from '../../lib/cn';
import { invoke } from '../../lib/ipc';
import { queryKeys, useSecrets } from '../../lib/queries';

type Kind = SecretSummary['kind'];

const KIND_LABEL: Record<Kind, string> = {
  ai_api_key: 'AI provider API key',
  token: 'Access token',
  target_username: 'Test account username',
  target_password: 'Test account password',
  other: 'Other',
};

type Message = { tone: 'ok' | 'error'; text: string };

function Notice({
  tone,
  children,
  testId,
}: {
  tone: 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  testId?: string;
}) {
  const tones = {
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    danger: 'border-danger/30 bg-danger/10 text-danger',
  };
  return (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      data-testid={testId}
      className={cn('rounded-control border px-3 py-2', tones[tone])}
    >
      {children}
    </p>
  );
}

/**
 * Write-only secrets (SECURITY_ARCHITECTURE §4.2): values can be saved, replaced and revoked, never
 * shown again. The input is cleared as soon as the value is handed to the vault.
 */
export function SecretsCard() {
  const queryClient = useQueryClient();
  const secrets = useSecrets();
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('ai_api_key');
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<Message | undefined>();

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.secrets });

  const save = useMutation({
    mutationFn: (submitted: string) =>
      invoke('secrets.set', { name, scope: 'global', kind, value: submitted }),
    onSuccess: (ref) => {
      setMessage({ tone: 'ok', text: `Saved "${ref.name}". The value can't be shown again.` });
      setName('');
    },
    onError: (error) => {
      setMessage({ tone: 'error', text: error.message });
    },
    onSettled: refresh,
  });

  const revoke = useMutation({
    mutationFn: (secret: SecretSummary) => invoke('secrets.revoke', { secretId: secret.id }),
    onSuccess: (_result, secret) => {
      setMessage({ tone: 'ok', text: `Revoked "${secret.name}".` });
    },
    onError: (error) => {
      setMessage({ tone: 'error', text: error.message });
    },
    onSettled: refresh,
  });

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitted = value;
    setValue('');
    save.mutate(submitted);
  };

  const vault = secrets.data?.vault;
  // Test logins are managed on their project's page; revoking them here would break the login.
  const globalSecrets = secrets.data?.secrets.filter((s) => s.scope === 'global') ?? [];

  return (
    <Card aria-labelledby="secrets-heading">
      <CardHeader
        id="secrets-heading"
        title="Secrets"
        icon={<KeyRound className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody className="flex flex-col gap-4">
        <p className="text-muted">
          API keys and test-account passwords are encrypted by your operating system and can never
          be shown again after saving.
        </p>
        {vault !== undefined && !vault.available && (
          <Notice tone="danger">
            Secure storage isn't available on this computer, so secrets can't be saved.
          </Notice>
        )}
        {vault?.available === true && !vault.strong && (
          <Notice tone="warning" testId="vault-weak">
            This computer has no system keyring, so secrets are only lightly protected. Install a
            keyring (for example GNOME Keyring) for strong encryption.
          </Notice>
        )}
        <form className="grid grid-cols-[1fr_1fr_1.4fr_auto] items-end gap-3" onSubmit={onSubmit}>
          <Field label="Name">
            <Input
              name="secret-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              pattern="[a-zA-Z][\w.\-]{0,63}"
              required
              autoComplete="off"
              spellCheck={false}
              placeholder="anthropic"
            />
          </Field>
          <Field label="Type">
            <Select
              value={kind}
              onChange={(e) => {
                setKind(e.target.value as Kind);
              }}
            >
              {Object.entries(KIND_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Value">
            <Input
              name="secret-value"
              type="password"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
              }}
              required
              autoComplete="new-password"
              spellCheck={false}
            />
          </Field>
          <Button
            type="submit"
            variant="primary"
            disabled={save.isPending || vault?.available !== true}
          >
            Save secret
          </Button>
        </form>
        {message !== undefined && (
          <Notice tone={message.tone === 'error' ? 'danger' : 'success'}>{message.text}</Notice>
        )}
        {secrets.isPending && <StatePanel state="loading" title="Loading secrets…" />}
        {secrets.isError && <QueryErrorPanel error={secrets.error} what="Secrets" />}
        {secrets.isSuccess && globalSecrets.length === 0 && (
          <StatePanel state="empty" title="No secrets saved yet" />
        )}
        {secrets.isSuccess && globalSecrets.length > 0 && (
          <ul
            className="divide-y divide-border rounded-card border border-border"
            data-testid="secret-list"
          >
            {globalSecrets.map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="font-medium">{s.name}</span>
                <Badge>{KIND_LABEL[s.kind]}</Badge>
                <code className="font-mono text-[12px] text-faint">{s.hint}</code>
                <span className="flex-1" />
                <Button
                  size="sm"
                  variant="danger"
                  disabled={revoke.isPending}
                  onClick={() => {
                    revoke.mutate(s);
                  }}
                  aria-label={`Revoke ${s.name}`}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
