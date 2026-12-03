import {
  Bot,
  Bug,
  FileText,
  FolderKanban,
  LayoutDashboard,
  ListChecks,
  type LucideIcon,
  Settings,
  Sparkles,
  Stethoscope,
} from 'lucide-react';

export interface NavItem {
  path: string;
  label: string;
  icon: LucideIcon;
  /** Extra words the command palette matches on. */
  keywords?: string;
}

/** Milestone 1 navigation (DESIGN_SYSTEM §5). Later sections appear only once they exist. */
export const NAV_ITEMS: readonly NavItem[] = [
  { path: '/', label: 'Dashboard', icon: LayoutDashboard, keywords: 'home overview' },
  { path: '/projects', label: 'Projects', icon: FolderKanban, keywords: 'sites websites' },
  { path: '/agent', label: 'AI Agent', icon: Bot, keywords: 'live run start' },
  { path: '/runs', label: 'Test Runs', icon: ListChecks, keywords: 'history' },
  { path: '/findings', label: 'Findings', icon: Bug, keywords: 'bugs issues' },
  { path: '/reports', label: 'Reports', icon: FileText, keywords: 'export pdf html' },
  { path: '/models', label: 'AI Models', icon: Sparkles, keywords: 'claude provider api key' },
  { path: '/settings', label: 'Settings', icon: Settings, keywords: 'secrets preferences' },
  { path: '/diagnostics', label: 'Diagnostics', icon: Stethoscope, keywords: 'health system' },
];
