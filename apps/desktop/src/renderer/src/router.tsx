import { createHashRouter, type RouteObject } from 'react-router';
import { AppShell } from './components/layout/app-shell';
import { RouteError } from './components/layout/route-error';
import { DashboardPage } from './pages/dashboard';
import { DevUiPage } from './pages/dev-ui';
import { DiagnosticsPage } from './pages/diagnostics';
import { ModelsPage } from './pages/models';
import { FindingDetailPage, FindingsPage } from './pages/findings';
import { ReportsPage } from './pages/needs-project';
import { NotFoundPage } from './pages/not-found';
import { ProjectDetailPage } from './pages/project-detail';
import { ProjectsPage } from './pages/projects';
import { RunDetailPage } from './pages/run-detail';
import { AgentPage, RunsPage } from './pages/runs';
import { SettingsPage } from './pages/settings';

const pages: RouteObject[] = [
  { index: true, element: <DashboardPage /> },
  { path: 'projects', element: <ProjectsPage /> },
  { path: 'projects/:projectId', element: <ProjectDetailPage /> },
  { path: 'projects/:projectId/runs/:runId', element: <RunDetailPage /> },
  { path: 'agent', element: <AgentPage /> },
  { path: 'runs', element: <RunsPage /> },
  { path: 'findings', element: <FindingsPage /> },
  { path: 'findings/:findingId', element: <FindingDetailPage /> },
  { path: 'reports', element: <ReportsPage /> },
  { path: 'models', element: <ModelsPage /> },
  { path: 'settings', element: <SettingsPage /> },
  { path: 'diagnostics', element: <DiagnosticsPage /> },
  // The component gallery exists only in development builds; production treats it as unknown.
  ...(import.meta.env.DEV ? [{ path: 'dev/ui', element: <DevUiPage /> }] : []),
  { path: '*', element: <NotFoundPage /> },
];

/**
 * Hash routing: the app is served from a single `app://qevritho/index.html`, so routes live in the
 * fragment and never trigger a navigation the main process would have to allow.
 */
export const router = createHashRouter([
  {
    path: '/',
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [{ errorElement: <RouteError />, children: pages }],
  },
]);
