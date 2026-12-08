import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { useRunEvents } from '../../lib/queries';
import { startCoreStatusSync } from '../../stores/core';
import { TooltipProvider } from '../ui/tooltip';
import { CommandPalette } from './command-palette';
import { CoreBanner } from './core-banner';
import { Sidebar } from './sidebar';
import { TopBar } from './top-bar';

export function AppShell() {
  useEffect(() => startCoreStatusSync(), []);
  useRunEvents();

  return (
    <TooltipProvider>
      <div className="flex h-full min-w-[1180px] overflow-hidden">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <CoreBanner />
          <main className="flex-1 overflow-y-auto" id="main">
            <Outlet />
          </main>
        </div>
      </div>
      <CommandPalette />
    </TooltipProvider>
  );
}
