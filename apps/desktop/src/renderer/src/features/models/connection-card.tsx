import type { AiProvider, ProviderHealth } from '@qevritho/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { PlugZap } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { Field, Input } from '../../components/ui/field';
import { Notice } from '../../components/ui/notice';
import { invoke } from '../../lib/ipc';
import { queryKeys } from '../../lib/queries';

const KEY_SECRET_NAME = 'anthropic';

/**
 * Claude connection: save the API key (write-only, encrypted by the OS), then test it. The test
 * lists the models the key can use and makes one tiny real call, so usage recording is visible.
 */
export function ConnectionCard({ provider }: { provider: AiProvider | undefined }) {
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string }>();
  const [health, setHealth] = useState<ProviderHealth>();

  const refresh = async () => {
    for (const queryKey of [
      queryKeys.providers,
      queryKeys.assignments,
      queryKeys.secrets,
      queryKeys.usage,
    ]) {
      await queryClient.invalidateQueries({ queryKey });
    }
  };

  const save = useMutation({
    mutationFn: async (value: string) => {
      const ref = await invoke('secrets.set', {
        name: KEY_SECRET_NAME,
        scope: 'global',
        kind: 'ai_api_key',
        value,
      });
      return invoke('providers.configure', {
        kind: 'anthropic',
        displayName: 'Claude',
        secretId: ref.id,
      });
    },
    onSuccess: () => {
      setHealth(undefined);
      setMessage({ tone: 'success', text: 'API key saved. Test the connection to check it.' });
    },
    onError: (error) => {
      setMessage({ tone: 'danger', text: error.message });
    },
    onSettled: refresh,
  });

  const test = useMutation({
    mutationFn: (providerId: string) => invoke('providers.test', { providerId }),
    onSuccess: (result) => {
      setMessage(undefined);
      setHealth(result);
    },
    onError: (error) => {
      setHealth(undefined);
      setMessage({ tone: 'danger', text: error.message });
    },
    onSettled: refresh,
  });

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitted = key.trim();
    setKey('');
    save.mutate(submitted);
  };

  const status = !provider?.hasSecret
    ? { tone: 'neutral' as const, label: 'No API key' }
    : health === undefined
      ? { tone: 'accent' as const, label: 'Key saved, not tested' }
      : health.ok
        ? { tone: 'success' as const, label: 'Connected' }
        : { tone: 'danger' as const, label: 'Connection failed' };

  return (
    <Card aria-labelledby="connection-heading">
      <CardHeader
        id="connection-heading"
        title="Claude connection"
        icon={<PlugZap className="size-4 text-muted" aria-hidden="true" />}
        actions={
          <Badge tone={status.tone} className="whitespace-nowrap">
            <span data-testid="connection-status">{status.label}</span>
          </Badge>
        }
      />
      <CardBody className="flex flex-col gap-4">
        <p className="text-muted">
          Paste an API key from the Anthropic Console (console.anthropic.com, API keys). It is
          encrypted by your operating system and never shown again. QEVRITHO sends it only to
          Anthropic's API.
        </p>
        <form className="grid grid-cols-[1fr_auto] items-end gap-3" onSubmit={onSubmit}>
          <Field label={provider?.hasSecret === true ? 'Replace API key' : 'API key'}>
            <Input
              name="anthropic-key"
              type="password"
              value={key}
              onChange={(e) => {
                setKey(e.target.value);
              }}
              required
              minLength={8}
              autoComplete="new-password"
              spellCheck={false}
              placeholder="sk-ant-…"
            />
          </Field>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            Save key
          </Button>
        </form>
        <div className="flex items-center gap-3">
          <Button
            disabled={provider?.hasSecret !== true || test.isPending}
            onClick={() => {
              if (provider !== undefined) test.mutate(provider.id);
            }}
          >
            {test.isPending ? 'Testing…' : 'Test connection'}
          </Button>
          <span className="text-xs text-faint">
            Lists your models and sends one tiny request (well under one US cent).
          </span>
        </div>
        {message !== undefined && <Notice tone={message.tone}>{message.text}</Notice>}
        {health?.ok === true && (
          <Notice tone="success" testId="connection-result">
            Connected in {Math.round(health.latencyMs)} ms. Your key can use {health.models.length}{' '}
            model{health.models.length === 1 ? '' : 's'}.
          </Notice>
        )}
        {health?.ok === false && (
          <Notice tone="danger" testId="connection-result">
            {health.message}
          </Notice>
        )}
        <p className="text-xs text-faint">
          If Claude declines a request for policy reasons, Anthropic automatically retries it on a
          fallback model (server-side refusal fallback). Usage below shows the model that answered.
        </p>
      </CardBody>
    </Card>
  );
}
