import type { AgentRole, AiProvider, Effort, ModelAssignment } from '@qevritho/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Workflow } from 'lucide-react';
import { useState } from 'react';
import { Card, CardBody, CardHeader } from '../../components/ui/card';
import { Select } from '../../components/ui/field';
import { Notice } from '../../components/ui/notice';
import { QueryErrorPanel, StatePanel } from '../../components/ui/state-panel';
import { invoke } from '../../lib/ipc';
import { queryKeys, useAssignments, useProviderModels } from '../../lib/queries';

const ROLES: { role: AgentRole; label: string; purpose: string }[] = [
  { role: 'default', label: 'Default', purpose: 'Used by every role without its own model' },
  { role: 'explorer', label: 'Explorer', purpose: 'Explores the site and maps its pages' },
  { role: 'planner', label: 'Planner', purpose: 'Writes test plans and scenarios' },
  {
    role: 'executor_healer',
    label: 'Executor',
    purpose: 'Runs steps and repairs broken locators',
  },
  { role: 'investigator', label: 'Investigator', purpose: 'Finds the cause of failures' },
  { role: 'reporter', label: 'Reporter', purpose: 'Writes findings and reports' },
];

const EFFORTS: (Effort | '')[] = ['', 'low', 'medium', 'high'];

const usd = (perMTok: number) => `$${perMTok.toString()}`;

export function RolesCard({ provider }: { provider: AiProvider }) {
  const queryClient = useQueryClient();
  const models = useProviderModels(provider.id);
  const assignments = useAssignments();
  const [error, setError] = useState<string>();

  const assign = useMutation({
    mutationFn: (a: { role: AgentRole; modelId: string; effort: Effort | '' }) =>
      invoke('providers.assignModel', {
        role: a.role,
        providerId: provider.id,
        modelId: a.modelId,
        ...(a.effort === '' ? {} : { effort: a.effort }),
      }),
    onSuccess: () => {
      setError(undefined);
    },
    onError: (e) => {
      setError(e.message);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: queryKeys.assignments }),
  });

  const byRole = new Map<AgentRole, ModelAssignment>(
    (assignments.data ?? []).map((a) => [a.role, a]),
  );
  const fallback = byRole.get('default');

  return (
    <Card aria-labelledby="roles-heading">
      <CardHeader
        id="roles-heading"
        title="Models per role"
        icon={<Workflow className="size-4 text-muted" aria-hidden="true" />}
      />
      <CardBody className="flex flex-col gap-3">
        <p className="text-muted">
          Each agent role can use its own model. Prices are Anthropic list prices per million input
          and output tokens. Higher effort thinks longer and costs more.
        </p>
        {(models.isPending || assignments.isPending) && (
          <StatePanel state="loading" title="Loading models…" />
        )}
        {models.isError && <QueryErrorPanel error={models.error} what="Models" />}
        {assignments.isError && <QueryErrorPanel error={assignments.error} what="Assignments" />}
        {models.isSuccess && assignments.isSuccess && (
          <table className="w-full text-left" data-testid="role-table">
            <thead className="text-xs text-faint">
              <tr>
                <th className="py-1.5 font-medium">Role</th>
                <th className="py-1.5 font-medium">Model</th>
                <th className="py-1.5 font-medium">Effort</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ROLES.map(({ role, label, purpose }) => {
                const own = byRole.get(role);
                const current = own ?? fallback;
                return (
                  <tr key={role}>
                    <td className="py-2 pr-4">
                      <div className="font-medium">{label}</div>
                      <div className="text-xs text-faint">{purpose}</div>
                    </td>
                    <td className="py-2 pr-4">
                      <Select
                        aria-label={`Model for ${label}`}
                        value={own?.modelId ?? ''}
                        disabled={assign.isPending}
                        onChange={(e) => {
                          assign.mutate({
                            role,
                            modelId: e.target.value,
                            effort: own?.effort ?? '',
                          });
                        }}
                      >
                        {own === undefined && (
                          <option value="" disabled>
                            {role === 'default'
                              ? 'Choose a model'
                              : `Same as default (${fallback?.modelId ?? 'none'})`}
                          </option>
                        )}
                        {models.data.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                            {m.pricing === undefined
                              ? ''
                              : ` · ${usd(m.pricing.inputPerMTokUsd)} / ${usd(m.pricing.outputPerMTokUsd)}`}
                          </option>
                        ))}
                      </Select>
                    </td>
                    <td className="w-36 py-2">
                      <Select
                        aria-label={`Effort for ${label}`}
                        value={own?.effort ?? ''}
                        disabled={assign.isPending || current === undefined}
                        onChange={(e) => {
                          if (current === undefined) return;
                          assign.mutate({
                            role,
                            modelId: current.modelId,
                            effort: e.target.value as Effort | '',
                          });
                        }}
                      >
                        {EFFORTS.map((effort) => (
                          <option key={effort} value={effort}>
                            {effort === '' ? 'Model default' : effort}
                          </option>
                        ))}
                      </Select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {error !== undefined && <Notice tone="danger">{error}</Notice>}
      </CardBody>
    </Card>
  );
}
