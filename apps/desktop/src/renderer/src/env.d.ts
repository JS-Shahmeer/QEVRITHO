import type { QevrithoApi } from '../../preload/api';

declare global {
  interface Window {
    readonly qevritho: QevrithoApi;
  }
}

export {};
