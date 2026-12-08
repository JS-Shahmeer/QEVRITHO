import { isTerminalRunState, type IpcChannel, type IpcRequest } from '@qevritho/contracts';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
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
  diagnostics: ['diagnostics.run'] as const,
};

export function useAppInfo() {
  return useQuery({
    queryKey: queryKeys.appInfo,
    queryFn: () => invoke('app.info', {}),
    staleTime: Infinity,
  });
}

/** First-run and Diagnostics checks. Starting a browser takes a few seconds, so keep results. */
export function useDiagnostics() {
  return useQuery({
    queryKey: queryKeys.diagnostics,
    queryFn: () => invoke('diagnostics.run', {}),
    staleTime: 5 * 60_000,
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
    enabled: projectId !== '',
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

/** A run. Live events refresh it; a slow poll covers a missed event while it is active. */
export function useRun(runId: string) {
  return useQuery({
    queryKey: ['runs.get', runId],
    queryFn: () => invoke('runs.get', { runId }),
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return state === undefined || isTerminalRunState(state) ? false : 5_000;
    },
  });
}

export function useRecentRuns() {
  return useQuery({
    queryKey: ['runs.recent'],
    queryFn: () => invoke('runs.recent', { limit: 200 }),
  });
}

export function useTimeline(runId: string) {
  return useQuery({
    queryKey: ['runs.timeline', runId],
    queryFn: () => invoke('runs.timeline', { runId, afterSeq: -1 }),
  });
}

export function useRunPlan(runId: string) {
  return useQuery({
    queryKey: ['runs.plan', runId],
    queryFn: () => invoke('runs.plan', { runId }),
  });
}

export function useRunResults(runId: string) {
  return useQuery({
    queryKey: ['runs.results', runId],
    queryFn: () => invoke('runs.results', { runId }),
  });
}

export function useFindings(projectId: string | undefined, runId?: string) {
  return useQuery({
    queryKey: ['findings.list', projectId, runId],
    queryFn: () =>
      invoke('findings.list', {
        projectId: projectId ?? '',
        ...(runId === undefined ? {} : { runId }),
      }),
    enabled: projectId !== undefined,
  });
}

export function useFinding(findingId: string) {
  return useQuery({
    queryKey: ['findings.get', findingId],
    queryFn: () => invoke('findings.get', { findingId }),
  });
}

export function useSetFindingStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: IpcRequest<'findings.setStatus'>) =>
      invoke('findings.setStatus', payload),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['findings.get'] });
      await client.invalidateQueries({ queryKey: ['findings.list'] });
    },
  });
}

/**
 * Keeps run data fresh from the core's live events (state changes, timeline entries, findings).
 * Mounted once by the app shell.
 */
export function useRunEvents() {
  const client = useQueryClient();
  useEffect(() => {
    const offs = [
      window.qevritho.subscribe('run.state', ({ runId }) => {
        void client.invalidateQueries({ queryKey: ['runs.get', runId] });
        void client.invalidateQueries({ queryKey: ['runs.list'] });
        void client.invalidateQueries({ queryKey: ['runs.recent'] });
        // A project may have been created elsewhere (another window, a test); runs prove it exists.
        void client.invalidateQueries({ queryKey: queryKeys.projects });
        void client.invalidateQueries({ queryKey: ['runs.plan', runId] });
        void client.invalidateQueries({ queryKey: ['runs.results', runId] });
        void client.invalidateQueries({ queryKey: ['approvals.list', runId] });
        void client.invalidateQueries({ queryKey: ['evidence.list', runId] });
      }),
      window.qevritho.subscribe('run.action', ({ runId }) => {
        void client.invalidateQueries({ queryKey: ['runs.timeline', runId] });
        void client.invalidateQueries({ queryKey: ['runs.results', runId] });
        void client.invalidateQueries({ queryKey: ['runs.get', runId] });
      }),
      window.qevritho.subscribe('run.finding', ({ runId }) => {
        void client.invalidateQueries({ queryKey: ['findings.list'] });
        void client.invalidateQueries({ queryKey: ['runs.recent'] });
        void client.invalidateQueries({ queryKey: ['evidence.list', runId] });
      }),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [client]);
}

/** The latest screencast frame of a run, as a data URL (only while its browser is open). */
export function useScreencast(runId: string): string | undefined {
  const [frame, setFrame] = useState<string>();
  useEffect(
    () =>
      window.qevritho.subscribe('run.screencast', (event) => {
        if (event.runId === runId) setFrame(`data:${event.mime};base64,${event.base64}`);
      }),
    [runId],
  );
  return frame;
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

export function useReports(projectId: string | undefined, runId?: string) {
  return useQuery({
    queryKey: ['reports.list', projectId, runId],
    queryFn: () =>
      invoke('reports.list', {
        projectId: projectId ?? '',
        ...(runId === undefined ? {} : { runId }),
      }),
    enabled: projectId !== undefined,
  });
}

export function useExportReport() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: IpcRequest<'reports.export'>) => invoke('reports.export', payload),
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: ['reports.list'] });
    },
  });
}
