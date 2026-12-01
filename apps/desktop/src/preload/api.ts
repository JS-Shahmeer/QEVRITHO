import type {
  IpcChannel,
  IpcEventPayload,
  IpcEventTopic,
  IpcRequest,
  IpcResponse,
} from '@qevritho/contracts';

/** Error returned to the UI: redacted, stack-free (mirrors `SafeErrorJson` in @qevritho/shared). */
export interface UiError {
  kind: string;
  message: string;
  details?: unknown;
}

export type InvokeResult<C extends IpcChannel> =
  { ok: true; data: IpcResponse<C> } | { ok: false; error: UiError };

/** The only API the renderer gets (`window.qevritho`). No Node, no raw ipcRenderer. */
export interface QevrithoApi {
  invoke<C extends IpcChannel>(channel: C, payload: IpcRequest<C>): Promise<InvokeResult<C>>;
  subscribe<T extends IpcEventTopic>(
    topic: T,
    handler: (payload: IpcEventPayload<T>) => void,
  ): () => void;
}
