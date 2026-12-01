import {
  IPC_CHANNELS,
  validateIpcRequest,
  type IpcChannel,
  type IpcRequest,
  type IpcResponse,
} from '@qevritho/contracts';
import { QevError, toSafeError, type QevLogger, type SafeErrorJson } from '@qevritho/shared';

/** The single Electron IPC channel the preload uses. All app channels are multiplexed through it. */
export const INVOKE_CHANNEL = 'qev:invoke';
export const EVENT_CHANNEL = 'qev:event';

export type IpcEnvelope = { ok: true; data: unknown } | { ok: false; error: SafeErrorJson };

export type IpcHandler<C extends IpcChannel> = (request: IpcRequest<C>) => Promise<IpcResponse<C>>;
export type IpcHandlers = { [C in IpcChannel]?: IpcHandler<C> };

/** Minimal shape of Electron's IpcMainInvokeEvent that the gateway needs (keeps this unit-testable). */
export interface InvokeEventLike {
  senderFrame: { url: string } | null | undefined;
}

export interface GatewayOptions {
  handlers: IpcHandlers;
  isTrustedSender: (url: string | undefined) => boolean;
  logger: QevLogger;
  /** Work package that will implement a channel, used for honest "not implemented yet" errors. */
  plannedIn?: Partial<Record<IpcChannel, string>>;
}

function failure(error: SafeErrorJson): IpcEnvelope {
  return { ok: false, error };
}

/**
 * Builds the handler for `ipcMain.handle(INVOKE_CHANNEL, ...)`. Order of checks:
 * 1. the sender frame is the app's own UI; 2. the channel is allowlisted; 3. the payload passes its
 * schema; 4. a handler exists; 5. the handler's response passes the response schema.
 * Errors returned to the renderer are always redacted and stack-free.
 */
export function createInvokeHandler(options: GatewayOptions) {
  const { handlers, isTrustedSender, logger, plannedIn = {} } = options;

  return async (event: InvokeEventLike, raw: unknown): Promise<IpcEnvelope> => {
    const senderUrl = event.senderFrame?.url;
    if (!isTrustedSender(senderUrl)) {
      logger.warn({ senderUrl }, 'ipc: rejected request from untrusted sender');
      return failure({ kind: 'permission_denied', message: 'Request rejected: untrusted sender.' });
    }

    const envelope = (typeof raw === 'object' && raw !== null ? raw : {}) as {
      channel?: unknown;
      payload?: unknown;
    };
    const validated = validateIpcRequest(envelope.channel, envelope.payload ?? {});
    if (!validated.ok) {
      logger.warn({ channel: envelope.channel, error: validated.error }, 'ipc: rejected request');
      return failure({
        kind: 'validation',
        message:
          validated.error === 'unknown_channel'
            ? 'Request rejected: unknown channel.'
            : 'Request rejected: invalid payload.',
        ...(validated.issues === undefined ? {} : { details: validated.issues }),
      });
    }

    const { channel, payload } = validated.value;
    const handler = handlers[channel] as ((req: unknown) => Promise<unknown>) | undefined;
    if (handler === undefined) {
      const planned = plannedIn[channel];
      return failure({
        kind: 'unavailable',
        message: `Not implemented yet${planned === undefined ? '' : ` (planned in ${planned})`}.`,
      });
    }

    try {
      const result = await handler(payload);
      const checked = IPC_CHANNELS[channel].res.safeParse(result);
      if (!checked.success) {
        logger.error(
          { channel, issues: checked.error.issues },
          'ipc: handler returned an invalid response',
        );
        throw new QevError('internal', 'The service returned an invalid response.');
      }
      return { ok: true, data: checked.data };
    } catch (error) {
      logger.error({ channel, err: error }, 'ipc: handler failed');
      return failure(toSafeError(error));
    }
  };
}
