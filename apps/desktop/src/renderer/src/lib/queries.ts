import { QueryClient, useQuery } from '@tanstack/react-query';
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
