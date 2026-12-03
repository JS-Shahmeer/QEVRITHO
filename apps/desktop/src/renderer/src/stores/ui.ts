import { create } from 'zustand';

const SIDEBAR_KEY = 'qev.sidebarCollapsed';

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

interface UiStore {
  sidebarCollapsed: boolean;
  paletteOpen: boolean;
  toggleSidebar: () => void;
  setPaletteOpen: (open: boolean) => void;
}

/** Client-only UI state. Server data lives in TanStack Query, never here. */
export const useUiStore = create<UiStore>()((set, get) => ({
  sidebarCollapsed: readCollapsed(),
  paletteOpen: false,
  toggleSidebar: () => {
    const next = !get().sidebarCollapsed;
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? '1' : '0');
    } catch {
      // Storage unavailable: the preference just isn't remembered.
    }
    set({ sidebarCollapsed: next });
  },
  setPaletteOpen: (open) => {
    set({ paletteOpen: open });
  },
}));
