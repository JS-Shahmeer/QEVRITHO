import { isTerminalRunState, type IpcChannel, type IpcRequest } from '@qevritho/contracts';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { IpcError, invoke } from './ipc';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Local IPC is fast and the core is the source of truth; don't hammer it on focus.
      refetchOnWindowFocus: false,
      // Retrying a validation or not-implemented error can't help.
      retry: (count, error) => !(error instanceof IpcError) && count < 2,
      staleTime: 5_000,
    },
  },
});

export const queryKeys = {
  appInfo: ['app.info'] as const,
  coreHealth: ['core.health'] as const,
  secrets: ['secrets.list'] as const,
  projects: ['projects.list'] as const,
  providers: ['providers.list'] as const,
  assignments: ['providers.assignments'] as const,
  usage: ['providers.usage'] as const,
};

export function useAppInfo() {
  return useQuery({
    queryKey: queryKeys.appInfo,
    queryFn: () => invoke('app.info', {}),
    staleTime: Infinity,
  });
}

export function useSecrets() {
  return useQuery({ queryKey: queryKeys.secrets, queryFn: () => invoke('secrets.list', {}) });
}

export function useProjects() {
  return useQuery({ queryKey: queryKeys.projects, queryFn: () => invoke('projects.list', {}) });
}

export function useProviders() {
  return useQuery({ queryKey: queryKeys.providers, queryFn: () => invoke('providers.list', {}) });
}

export function useProject(projectId: string) {
  return useQuery({
    queryKey: ['projects.get', projectId],
    queryFn: () => invoke('projects.get', { projectId }),
  });
}

/**
 * A bridge mutation that refreshes project data afterwards. Errors stay on the mutation, so each
 * form shows its own message next to the fields.
 */
export function useProjectMutation<C extends IpcChannel>(channel: C) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: IpcRequest<C>) => invoke(channel, payload),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['projects.get'] });
      await client.invalidateQueries({ queryKey: queryKeys.projects });
    },
  });
}

export function useProviderModels(providerId: string | undefined) {
  return useQuery({
    queryKey: ['providers.models', providerId],
    queryFn: () => invoke('providers.models', { providerId: providerId ?? '' }),
    enabled: providerId !== undefined,
  });
}

export function useAssignments() {
  return useQuery({
    queryKey: queryKeys.assignments,
    queryFn: () => invoke('providers.assignments', {}),
  });
}

export function useUsage() {
  return useQuery({ queryKey: queryKeys.usage, queryFn: () => invoke('providers.usage', {}) });
}

export function useRuns(projectId: string) {
  return useQuery({
    queryKey: ['runs.list', projectId],
    queryFn: () => invoke('runs.list', { projectId }),
  });
}

/** A run; refreshed every 2 s while it is active (live updates arrive in work package 14). */
export function useRun(runId: string) {
  return useQuery({
    queryKey: ['runs.get', runId],
    queryFn: () => invoke('runs.get', { runId }),
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return state === undefined || isTerminalRunState(state) ? false : 2_000;
    },
  });
}

export function useEvidence(runId: string) {
  return useQuery({
    queryKey: ['evidence.list', runId],
    queryFn: () => invoke('evidence.list', { runId }),
  });
}

/** Text evidence is fetched only when opened; it never changes once stored. */
export function useEvidenceText(evidenceId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['evidence.readText', evidenceId],
    queryFn: () => invoke('evidence.readText', { evidenceId }),
    enabled,
    staleTime: Infinity,
  });
}

export function useApprovals(runId: string) {
  return useQuery({
    queryKey: ['approvals.list', runId],
    queryFn: () => invoke('approvals.list', { runId }),
  });
}

/** Approves or rejects a request, then refreshes the run's requests. */
export function useDecideApproval(runId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: IpcRequest<'approvals.decide'>) => invoke('approvals.decide', payload),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['approvals.list', runId] });
    },
  });
}
