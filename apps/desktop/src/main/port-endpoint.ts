import type { MessageEndpoint } from '@qevritho/shared';
import type { MessagePortMain } from 'electron';

/**
 * Adapts Electron's `MessagePortMain` to the RPC layer's `MessageEndpoint`. Type-only Electron import,
 * so the core's utility process can use it without loading main-process-only modules.
 */
export function portEndpoint(port: MessagePortMain): MessageEndpoint {
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    onMessage: (listener) => {
      const handler = (event: { data: unknown }) => {
        listener(event.data);
      };
      port.on('message', handler);
      return () => {
        port.off('message', handler);
      };
    },
  };
}
