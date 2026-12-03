import type { Project } from '@qevritho/contracts';
import { Check } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Field, Input, Select } from '../../components/ui/field';
import { cn } from '../../lib/cn';
import { useProjectMutation } from '../../lib/queries';
import {
  ENVIRONMENT_KINDS,
  lines,
  originOf,
  PROJECT_TYPES,
  type EnvironmentKindValue,
  type ProjectTypeValue,
} from './form-bits';
import { FormDialog } from './form-dialog';
import { ScopeFields, type ScopeDraft } from './scope-form';

const STEPS = ['Website', 'Scope', 'Test login'] as const;

/**
 * Create-project wizard (DESIGN_SYSTEM §6): site and environment, then scope with the
 * authorization statement, then an optional test login. Each step is saved when it's confirmed,
 * so a failure later on never loses or duplicates earlier steps.
 */
export function NewProjectWizard({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<EnvironmentKindValue>('staging');
  const [projectType, setProjectType] = useState<ProjectTypeValue>('website');
  const [scope, setScope] = useState<ScopeDraft>({
    allowedOrigins: '',
    excludedPaths: '',
    confirmed: false,
  });
  const [login, setLogin] = useState({ label: 'Test user', username: '', password: '' });
  const [created, setCreated] = useState<{ project: Project; environmentId: string }>();
  const [error, setError] = useState<string>();

  const create = useProjectMutation('projects.create');
  const attest = useProjectMutation('scope.attest');
  const saveLogin = useProjectMutation('credentials.set');
  const busy = create.isPending || attest.isPending || saveLogin.isPending;

  const reset = () => {
    setStep(0);
    setName('');
    setUrl('');
    setKind('staging');
    setProjectType('website');
    setScope({ allowedOrigins: '', excludedPaths: '', confirmed: false });
    setLogin({ label: 'Test user', username: '', password: '' });
    setCreated(undefined);
    setError(undefined);
  };

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) reset();
  };

  const finish = (projectId: string) => {
    close(false);
    void navigate(`/projects/${projectId}`);
  };

  const fail = (e: unknown) => {
    setError(e instanceof Error ? e.message : String(e));
  };

  const submitWebsite = async () => {
    const origin = originOf(url);
    if (origin === undefined) {
      setError('Enter the full address, starting with https:// or http://.');
      return;
    }
    setError(undefined);
    try {
      if (created === undefined) {
        const label = ENVIRONMENT_KINDS.find((k) => k.value === kind)?.label ?? 'Staging';
        const result = await create.mutateAsync({
          name,
          projectType,
          environment: { name: label, kind, baseUrl: url.trim() },
        });
        setCreated({ project: result.project, environmentId: result.environment.id });
      }
      setScope((s) => (s.allowedOrigins === '' ? { ...s, allowedOrigins: origin } : s));
      setStep(1);
    } catch (e) {
      fail(e);
    }
  };

  const submitScope = async () => {
    if (created === undefined) return;
    setError(undefined);
    try {
      await attest.mutateAsync({
        environmentId: created.environmentId,
        allowedOrigins: lines(scope.allowedOrigins),
        excludedPaths: lines(scope.excludedPaths),
        confirmAuthorized: true,
      });
      setStep(2);
    } catch (e) {
      fail(e);
    }
  };

  const submitLogin = async () => {
    if (created === undefined) return;
    setError(undefined);
    try {
      await saveLogin.mutateAsync({ environmentId: created.environmentId, ...login });
      finish(created.project.id);
    } catch (e) {
      fail(e);
    }
  };

  const loginFilled = login.username !== '' && login.password !== '';

  return (
    <FormDialog
      open={open}
      onOpenChange={close}
      title="New project"
      submitLabel={step === 0 ? 'Continue' : step === 1 ? 'Confirm and continue' : 'Save login'}
      busy={busy}
      canSubmit={step !== 1 || scope.confirmed}
      error={error}
      onSubmit={() => {
        void (step === 0 ? submitWebsite() : step === 1 ? submitScope() : submitLogin());
      }}
    >
      <ol className="flex items-center gap-2 text-xs" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li
            key={label}
            aria-current={i === step ? 'step' : undefined}
            className={cn(
              'flex items-center gap-1.5 rounded-full border px-2.5 py-0.5',
              i === step
                ? 'border-accent/40 bg-accent-subtle text-text'
                : 'border-border text-muted',
            )}
          >
            {i < step && <Check className="size-3 text-success" aria-hidden="true" />}
            {i + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 0 && (
        <>
          <Field label="Project name">
            <Input
              name="project-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              required
              maxLength={120}
              disabled={created !== undefined}
            />
          </Field>
          <Field label="Website address" hint="The page testing starts from.">
            <Input
              name="base-url"
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
              }}
              placeholder="https://staging.example.com"
              required
              spellCheck={false}
              disabled={created !== undefined}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Environment">
              <Select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as EnvironmentKindValue);
                }}
                disabled={created !== undefined}
              >
                {ENVIRONMENT_KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Kind of site">
              <Select
                value={projectType}
                onChange={(e) => {
                  setProjectType(e.target.value as ProjectTypeValue);
                }}
                disabled={created !== undefined}
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </>
      )}

      {step === 1 && (
        <ScopeFields draft={scope} onChange={setScope} production={kind === 'production'} />
      )}

      {step === 2 && created !== undefined && (
        <>
          <p className="text-muted">
            Optional. If the site needs a login, add a test account. It's encrypted on this computer
            and only used to sign in during runs.
          </p>
          <Field label="Label">
            <Input
              name="login-label"
              value={login.label}
              onChange={(e) => {
                setLogin({ ...login, label: e.target.value });
              }}
              required
              maxLength={60}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Username">
              <Input
                name="login-username"
                value={login.username}
                onChange={(e) => {
                  setLogin({ ...login, username: e.target.value });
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
                value={login.password}
                onChange={(e) => {
                  setLogin({ ...login, password: e.target.value });
                }}
                autoComplete="new-password"
                required
              />
            </Field>
          </div>
          {!loginFilled && (
            <button
              type="button"
              className="justify-self-start text-accent hover:text-accent-hover"
              onClick={() => {
                finish(created.project.id);
              }}
            >
              Skip for now
            </button>
          )}
        </>
      )}
    </FormDialog>
  );
}
