import type { IpcChannel, IpcRequest, IpcResponse } from '@qevritho/contracts';

/** A failed bridge call, with the error kind kept so views can choose the right state. */
export class IpcError extends Error {
  constructor(
    readonly kind: string,
    message: string,
  ) {
    super(message);
    this.name = 'IpcError';
  }

  /** The channel exists in the contract but its feature hasn't been built yet. */
  get notImplemented(): boolean {
    return this.kind === 'unavailable' && this.message.startsWith('Not implemented yet');
  }
}

/** `window.qevritho.invoke` that throws `IpcError` instead of returning an error envelope. */
export async function invoke<C extends IpcChannel>(
  channel: C,
  payload: IpcRequest<C>,
): Promise<IpcResponse<C>> {
  const result = await window.qevritho.invoke(channel, payload);
  if (!result.ok) throw new IpcError(result.error.kind, result.error.message);
  return result.data;
}
