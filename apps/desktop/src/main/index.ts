import type { AppInfo } from '@qevritho/contracts';
import { createLogger } from '@qevritho/shared';
import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createInvokeHandler, INVOKE_CHANNEL } from './ipc-gateway.js';
import { mimeTypeFor, resolveAppAssetPath } from './protocol.js';
import {
  APP_ENTRY_URL,
  APP_SCHEME,
  buildContentSecurityPolicy,
  isAllowedNavigation,
  isSafeExternalUrl,
  isTrustedAppUrl,
  secureWebPreferences,
} from './security.js';

const logger = createLogger({ name: 'main', level: process.env['QEV_LOG_LEVEL'] ?? 'info' });

/** Set by `electron-vite dev`; undefined in production builds. */
const devServerUrl = app.isPackaged ? undefined : process.env['ELECTRON_RENDERER_URL'];
const devServerOrigin = devServerUrl === undefined ? undefined : new URL(devServerUrl).origin;
const contentSecurityPolicy = buildContentSecurityPolicy({ devServerOrigin });

const rendererRoot = join(import.meta.dirname, '../renderer');
const preloadPath = join(import.meta.dirname, '../preload/index.cjs');

// Must run before `ready`: makes app:// a standard, secure origin (no file:// for the UI).
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
]);

// Only one QEVRITHO instance per user: a second launch focuses the existing window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
}

function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, async (request) => {
    const filePath = resolveAppAssetPath(rendererRoot, request.url);
    if (filePath === null) {
      logger.warn({ url: request.url }, 'protocol: blocked request');
      return new Response('Not found', { status: 404 });
    }
    try {
      const file = await net.fetch(pathToFileURL(filePath).toString());
      if (!file.ok) return new Response('Not found', { status: 404 });
      return new Response(file.body, {
        status: 200,
        headers: {
          'Content-Type': mimeTypeFor(filePath),
          'Content-Security-Policy': contentSecurityPolicy,
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Opener-Policy': 'same-origin',
        },
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

function hardenSession(): void {
  const ses = session.defaultSession;
  // The UI never needs camera, microphone, notifications, geolocation, etc.
  ses.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  ses.setPermissionCheckHandler(() => false);
  // Dev server responses get the same CSP as production (plus what HMR needs).
  if (devServerOrigin !== undefined) {
    ses.webRequest.onHeadersReceived((details, callback) => {
      const headers = { ...details.responseHeaders };
      if (details.url.startsWith(devServerOrigin)) {
        headers['Content-Security-Policy'] = [contentSecurityPolicy];
      }
      callback({ responseHeaders: headers });
    });
  }
}

function registerIpc(): void {
  const appInfo = (): Promise<AppInfo> =>
    Promise.resolve({
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      platform: process.platform as AppInfo['platform'],
      arch: process.arch,
      dataDir: app.getPath('userData'),
    });

  const handler = createInvokeHandler({
    logger,
    isTrustedSender: (url) => isTrustedAppUrl(url, devServerOrigin),
    handlers: { 'app.info': appInfo },
    plannedIn: {
      'projects.list': 'work package 8',
      'projects.get': 'work package 8',
      'projects.create': 'work package 8',
      'projects.delete': 'work package 8',
      'scope.get': 'work package 8',
      'scope.attest': 'work package 8',
      'secrets.set': 'work package 6',
      'secrets.revoke': 'work package 6',
      'providers.list': 'work package 9',
      'providers.configure': 'work package 9',
      'providers.test': 'work package 9',
      'providers.assignModel': 'work package 9',
      'runs.start': 'work package 13',
      'runs.list': 'work package 13',
      'runs.get': 'work package 13',
      'runs.control': 'work package 13',
      'approvals.decide': 'work package 13',
      'findings.list': 'work package 14',
      'findings.setStatus': 'work package 14',
    },
  });
  ipcMain.handle(INVOKE_CHANNEL, handler);
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    backgroundColor: '#0B0E14',
    title: 'QEVRITHO',
    autoHideMenuBar: true,
    webPreferences: secureWebPreferences(preloadPath),
  });

  const contents = window.webContents;
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, devServerOrigin)) {
      event.preventDefault();
      logger.warn({ url }, 'navigation blocked');
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAllowedNavigation(url, devServerOrigin)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      logger.warn({ url }, 'window.open blocked');
    }
    return { action: 'deny' };
  });

  window.once('ready-to-show', () => {
    window.show();
  });

  void window.loadURL(devServerUrl ?? APP_ENTRY_URL);
  return window;
}

let mainWindow: BrowserWindow | undefined;

app.on('second-instance', () => {
  if (mainWindow !== undefined) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

// Defence in depth: block navigation and new windows for ANY web contents created later.
app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, devServerOrigin)) event.preventDefault();
  });
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

void app.whenReady().then(() => {
  registerAppProtocol();
  hardenSession();
  registerIpc();
  mainWindow = createMainWindow();
  logger.info({ version: app.getVersion(), dev: devServerUrl !== undefined }, 'QEVRITHO started');
});
