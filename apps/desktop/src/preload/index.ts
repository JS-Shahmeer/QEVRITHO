import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { QevrithoApi } from './api.js';

/**
 * Sandboxed preload (SECURITY_ARCHITECTURE §4.1). Exposes exactly two functions. It never exposes
 * ipcRenderer, Node APIs or arbitrary channels; the main process validates every request.
 * Channel names are duplicated here (not imported) to keep this sandboxed script dependency-free.
 */
const INVOKE_CHANNEL = 'qev:invoke';
const EVENT_CHANNEL = 'qev:event';

const api: QevrithoApi = {
  invoke: ((channel: string, payload: unknown) =>
    ipcRenderer.invoke(INVOKE_CHANNEL, { channel, payload })) as QevrithoApi['invoke'],
  subscribe(topic, handler) {
    const listener = (
      _event: IpcRendererEvent,
      message: { topic?: unknown; payload?: unknown },
    ) => {
      if (message.topic === topic) {
        (handler as (payload: unknown) => void)(message.payload);
      }
    };
    ipcRenderer.on(EVENT_CHANNEL, listener);
    return () => {
      ipcRenderer.removeListener(EVENT_CHANNEL, listener);
    };
  },
};

contextBridge.exposeInMainWorld('qevritho', Object.freeze(api));
