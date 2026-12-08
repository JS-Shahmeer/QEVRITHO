import {
  isActiveRunState,
  isTerminalRunState,
  type EnvironmentDetail,
  type TestRun,
} from '@qevritho/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Pause, Play, Square } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, Select, Textarea } from '../../components/ui/field';
import { invoke } from '../../lib/ipc';
import { FormDialog } from '../projects/form-dialog';

/** Environments a run may start in: the user confirmed the scope. */
export function runnableEnvironments(environments: readonly EnvironmentDetail[]) {
  return environments.filter((e) => e.scope?.authorizationAttested === true);
}

/** Choose an environment, a mode and (optionally) what to focus on, then start the agent. */
export function StartRunDialog({
  projectId,
  environments,
  open,
  onOpenChange,
}: {
  projectId: string;
  environments: readonly EnvironmentDetail[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const runnable = runnableEnvironments(environments);
  const [environmentId, setEnvironmentId] = useState(runnable[0]?.id ?? '');
  const [mode, setMode] = useState<'autonomous' | 'guided'>('autonomous');
  const [objective, setObjective] = useState('');
  const start = useMutation({
    mutationFn: () =>
      invoke('runs.start', {
        projectId,
        environmentId,
        mode,
        ...(objective.trim() === '' ? {} : { objective: objective.trim() }),
      }),
    onSuccess: async (run) => {
      await client.invalidateQueries({ queryKey: ['runs.list', projectId] });
      onOpenChange(false);
      await navigate(`/projects/${projectId}/runs/${run.id}`);
    },
  });
  const selected = runnable.find((e) => e.id === environmentId);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Start a test run"
      description="The agent explores the site, plans tests, runs them, checks every problem again and reports what it found. Every action passes the environment's safety rules."
      submitLabel="Start run"
      busy={start.isPending}
      canSubmit={selected !== undefined}
      error={start.error?.message}
      onSubmit={() => {
        start.mutate();
      }}
    >
      <Field label="Environment">
        <Select
          name="environment"
          value={environmentId}
          onChange={(e) => {
            setEnvironmentId(e.target.value);
          }}
        >
          {runnable.map((env) => (
            <option key={env.id} value={env.id}>
              {env.name} — {env.baseUrl}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label="Mode"
        hint={
          mode === 'guided'
            ? 'You see the test plan and approve it before any test runs.'
            : 'The plan runs straight away, unless the safety rules ask you first.'
        }
      >
        <Select
          name="mode"
          value={mode}
          onChange={(e) => {
            setMode(e.target.value === 'guided' ? 'guided' : 'autonomous');
          }}
        >
          <option value="autonomous">Autonomous</option>
          <option value="guided">Guided (approve the plan first)</option>
        </Select>
      </Field>
      <Field label="What to focus on (optional)" hint="For example: search and the checkout form.">
        <Textarea
          name="objective"
          rows={3}
          maxLength={2000}
          value={objective}
          onChange={(e) => {
            setObjective(e.target.value);
          }}
        />
      </Field>
      {selected?.isProduction === true && (
        <p className="text-[12px] text-warning">
          This is a production environment: actions that change data ask you first, and payments are
          never submitted.
        </p>
      )}
    </FormDialog>
  );
}

/** Pause, resume and stop for a run's page. */
export function RunControls({ run }: { run: TestRun }) {
  const client = useQueryClient();
  const control = useMutation({
    mutationFn: (action: 'pause' | 'resume' | 'stop') =>
      invoke('runs.control', { runId: run.id, action }),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['runs.get', run.id] });
      await client.invalidateQueries({ queryKey: ['runs.list', run.projectId] });
    },
  });
  if (isTerminalRunState(run.state)) return null;
  const pausable = ['exploring', 'running', 'investigating'].includes(run.state);
  return (
    <div className="flex items-center gap-2">
      {pausable && (
        <Button
          size="sm"
          disabled={control.isPending}
          onClick={() => {
            control.mutate('pause');
          }}
        >
          <Pause className="size-3.5" aria-hidden="true" />
          Pause
        </Button>
      )}
      {run.state === 'paused' && (
        <Button
          size="sm"
          disabled={control.isPending}
          onClick={() => {
            control.mutate('resume');
          }}
        >
          <Play className="size-3.5" aria-hidden="true" />
          Resume
        </Button>
      )}
      {isActiveRunState(run.state) || run.state === 'queued' ? (
        <Button
          size="sm"
          variant="danger"
          disabled={control.isPending}
          onClick={() => {
            control.mutate('stop');
          }}
        >
          <Square className="size-3.5" aria-hidden="true" />
          Stop
        </Button>
      ) : null}
      {control.error !== null && (
        <span role="alert" className="text-[12px] text-danger">
          {control.error.message}
        </span>
      )}
    </div>
  );
}
