export * from './capabilities.js';
export * from './collectors.js';
export * from './detect.js';
export * from './engine.js';
export { BrowserSession, BrowserSessionOptions } from './session.js';

/** Absolute path of the worker entry, for `WorkerHost.start({ entry })`. */
export const BROWSER_WORKER_ENTRY = new URL('./worker.js', import.meta.url);
