import type { IpcChannel, IpcParsedRequest, IpcResponse } from '@qevritho/contracts';

/** A core handler receives a request after validation (defaults applied). */
export type CoreHandler<C extends IpcChannel> = (
  request: IpcParsedRequest<C>,
) => Promise<IpcResponse<C>>;
export type CoreHandlers = { [C in IpcChannel]?: CoreHandler<C> };
