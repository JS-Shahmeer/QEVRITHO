/**
 * Pure security policy for the desktop shell (SECURITY_ARCHITECTURE §4.1). No Electron imports here, so
 * every rule is unit-testable; `index.ts` wires them into Electron.
 */

/** Custom scheme the production renderer is served from. Never `file://`. */
export const APP_SCHEME = 'app';
export const APP_HOST = 'qevritho';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;
export const APP_ENTRY_URL = `${APP_ORIGIN}/index.html`;

export interface CspOptions {
  /** Dev server origin (e.g. `http://localhost:5173`) when running `electron-vite dev`. */
  devServerOrigin?: string | undefined;
}

/** Content Security Policy for the renderer. Dev mode only adds what Vite HMR needs. */
export function buildContentSecurityPolicy(options: CspOptions = {}): string {
  const dev = options.devServerOrigin;
  const devWs = dev?.replace(/^http/, 'ws');
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...(dev === undefined ? [] : [dev])],
    // Inline styles are needed by React style props and Radix positioning; scripts stay strict.
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'qev-evidence:'],
    'media-src': ["'self'", 'qev-evidence:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...(dev === undefined || devWs === undefined ? [] : [dev, devWs])],
    'object-src': ["'none'"],
    'frame-src': ["'none'"],
    'base-uri': ["'none'"],
    'form-action': ["'none'"],
    'frame-ancestors': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ');
}

/** True if `url` belongs to the app's own UI (the only place IPC may come from). */
export function isTrustedAppUrl(url: string | undefined | null, devServerOrigin?: string): boolean {
  if (typeof url !== 'string' || url.length === 0) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol === `${APP_SCHEME}:` && parsed.host === APP_HOST) return true;
  if (devServerOrigin !== undefined) {
    try {
      return parsed.origin === new URL(devServerOrigin).origin;
    } catch {
      return false;
    }
  }
  return false;
}

/** The app window may only navigate within its own UI. Everything else is blocked. */
export function isAllowedNavigation(url: string, devServerOrigin?: string): boolean {
  return isTrustedAppUrl(url, devServerOrigin);
}

/** Links the user clicks may open in the system browser only if they are plain http(s). */
export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.username === '' &&
      parsed.password === ''
    );
  } catch {
    return false;
  }
}

/** Settings every BrowserWindow must use. Asserted by tests and the E2E suite. */
export function secureWebPreferences(preloadPath: string) {
  return {
    preload: preloadPath,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    spellcheck: false,
    navigateOnDragDrop: false,
    safeDialogs: true,
  } as const;
}
