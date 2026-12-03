import type { SecretSummary, VaultStatus } from '@qevritho/contracts';
import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';

type Kind = SecretSummary['kind'];

const KIND_LABEL: Record<Kind, string> = {
  ai_api_key: 'AI provider API key',
  token: 'Access token',
  target_username: 'Test account username',
  target_password: 'Test account password',
  other: 'Other',
};

/**
 * Write-only secrets (SECURITY_ARCHITECTURE §4.2): values can be saved, replaced and revoked, never
 * shown again. The input is cleared as soon as the value is handed to the vault.
 */
export function SecretsCard() {
  const [vault, setVault] = useState<VaultStatus | undefined>();
  const [secrets, setSecrets] = useState<SecretSummary[]>([]);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<Kind>('ai_api_key');
  const [value, setValue] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | undefined>();
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const result = await window.qevritho.invoke('secrets.list', {});
    if (result.ok) {
      setVault(result.data.vault);
      setSecrets(result.data.secrets);
    } else {
      setMessage({ tone: 'error', text: result.error.message });
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = async (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    const submitted = value;
    setValue('');
    const result = await window.qevritho.invoke('secrets.set', {
      name,
      scope: 'global',
      kind,
      value: submitted,
    });
    setBusy(false);
    if (result.ok) {
      setMessage({
        tone: 'ok',
        text: `Saved "${result.data.name}". The value can't be shown again.`,
      });
      setName('');
      await refresh();
    } else {
      setMessage({ tone: 'error', text: result.error.message });
    }
  };

  const revoke = async (secret: SecretSummary) => {
    const result = await window.qevritho.invoke('secrets.revoke', { secretId: secret.id });
    setMessage(
      result.ok
        ? { tone: 'ok', text: `Revoked "${secret.name}".` }
        : { tone: 'error', text: result.error.message },
    );
    await refresh();
  };

  return (
    <section className="card" aria-labelledby="secrets-heading">
      <h2 id="secrets-heading">Secrets</h2>
      {vault !== undefined && !vault.available && (
        <p role="alert" className="notice danger">
          Secure storage isn't available on this computer, so secrets can't be saved.
        </p>
      )}
      {vault?.available === true && !vault.strong && (
        <p role="status" className="notice warning" data-testid="vault-weak">
          This computer has no system keyring, so secrets are only lightly protected. Install a
          keyring (for example GNOME Keyring) for strong encryption.
        </p>
      )}
      <form className="secret-form" onSubmit={(e) => void save(e)}>
        <label>
          Name
          <input
            name="secret-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            pattern="[a-zA-Z][\w.\-]{0,63}"
            required
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <label>
          Type
          <select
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
          </select>
        </label>
        <label>
          Value
          <input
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
        </label>
        <button type="submit" disabled={busy || vault?.available !== true}>
          Save secret
        </button>
      </form>
      {message !== undefined && (
        <p
          role={message.tone === 'error' ? 'alert' : 'status'}
          className={`notice ${message.tone === 'error' ? 'danger' : 'success'}`}
        >
          {message.text}
        </p>
      )}
      {secrets.length === 0 ? (
        <p className="muted">No secrets saved yet.</p>
      ) : (
        <ul className="secret-list" data-testid="secret-list">
          {secrets.map((s) => (
            <li key={s.id}>
              <span>
                <strong>{s.name}</strong> <span className="muted">{KIND_LABEL[s.kind]}</span>{' '}
                <code>{s.hint}</code>
              </span>
              <button type="button" onClick={() => void revoke(s)} aria-label={`Revoke ${s.name}`}>
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
