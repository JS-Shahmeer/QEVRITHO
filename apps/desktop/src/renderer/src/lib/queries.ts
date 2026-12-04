import type { IpcChannel, IpcRequest } from '@qevritho/contracts';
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
