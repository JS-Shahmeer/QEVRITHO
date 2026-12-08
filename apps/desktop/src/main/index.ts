import {
  EVIDENCE_SCHEME,
  IPC_EVENTS,
  isIpcEventTopic,
  type AppInfo,
  type CoreHealth,
  type IpcChannel,
  type IpcEventTopic,
} from '@qevritho/contracts';
import { createLogger } from '@qevritho/shared';
import { app, BrowserWindow, ipcMain, net, protocol, session, shell } from 'electron';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnElectronCore } from './core-process.js';
import { CoreSupervisor } from './core-supervisor.js';
import { electronCipher } from './electron-cipher.js';
import {
  createInvokeHandler,
  EVENT_CHANNEL,
  INVOKE_CHANNEL,
  type IpcHandlers,
} from './ipc-gateway.js';
import { testProvider } from './provider-test.js';
import { exportReport } from './report-export.js';
import { controlRun, startRun } from './run-start.js';
import { SecretVault } from './secret-vault.js';
import {
  isInsideProjectsDir,
  mimeTypeFor,
  parseEvidenceUrl,
  resolveAppAssetPath,
} from './protocol.js';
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
const coreEntryPath = join(import.meta.dirname, 'core.js');
/** The only engine worker the core may ask main to start (resolved the same way the core does). */
const workerEntries = [fileURLToPath(import.meta.resolve('@qevritho/engine-browser/worker'))];

let mainWindow: BrowserWindow | undefined;

/** Send an event to the UI. Only topics in `IPC_EVENTS` with a schema-valid payload get through. */
function broadcast(topic: IpcEventTopic, payload: unknown): void {
  const parsed = IPC_EVENTS[topic].safeParse(payload);
  if (!parsed.success) {
    logger.warn({ topic }, 'event dropped: payload does not match its schema');
    return;
  }
  const contents = mainWindow?.webContents;
  if (contents === undefined || contents.isDestroyed()) return;
  contents.send(EVENT_CHANNEL, { topic, payload: parsed.data });
}

const core = new CoreSupervisor({
  logger,
  spawn: () =>
    spawnElectronCore(
      coreEntryPath,
      {
        QEV_APP_VERSION: app.getVersion(),
        QEV_DATA_DIR: app.getPath('userData'),
        QEV_LOG_LEVEL: process.env['QEV_LOG_LEVEL'] ?? 'info',
        // Development builds only: lets end-to-end tests point Claude at a local stand-in API.
        QEV_ANTHROPIC_BASE_URL: app.isPackaged ? '' : (process.env['QEV_ANTHROPIC_BASE_URL'] ?? ''),
        // Development builds only: a sample project with evidence (see core-service sample-evidence).
        QEV_SAMPLE_EVIDENCE: app.isPackaged ? '' : (process.env['QEV_SAMPLE_EVIDENCE'] ?? ''),
      },
      workerEntries,
    ),
  onStatus: (status) => {
    if (status !== 'stopped') broadcast('core.status', { status });
  },
  onEvent: (topic, payload) => {
    if (isIpcEventTopic(topic) && topic !== 'core.status') broadcast(topic, payload);
    else logger.warn({ topic }, 'event dropped: not an allowed UI event');
  },
});

// Must run before `ready`: makes app:// a standard, secure origin (no file:// for the UI).
protocol.registerSchemesAsPrivileged([
  { scheme: APP_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // Evidence images and videos only; no fetch API, so text and other files stay behind IPC.
  { scheme: EVIDENCE_SCHEME, privileges: { standard: true, secure: true, stream: true } },
]);

// Tests run against a throwaway data folder. Development builds only; the packaged app ignores it.
const userDataOverride = app.isPackaged ? undefined : process.env['QEV_USER_DATA_DIR'];
if (userDataOverride !== undefined && userDataOverride !== '')
  app.setPath('userData', userDataOverride);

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

const EVIDENCE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'",
  'Cache-Control': 'no-store',
};

/**
 * `qev-evidence://evidence/<id>` (ADR-004): the URL carries only an id. The core looks it up in the
 * database, checks the file is inside the project's evidence folder and is an image or video; main
 * checks again that the path is under the data folder's `projects/` before reading it.
 */
function registerEvidenceProtocol(): void {
  protocol.handle(EVIDENCE_SCHEME, async (request) => {
    const notFound = () => new Response('Not found', { status: 404, headers: EVIDENCE_HEADERS });
    const evidenceId = parseEvidenceUrl(request.url);
    if (evidenceId === null) {
      logger.warn({ url: request.url }, 'evidence protocol: blocked request');
      return notFound();
    }
    try {
      const { path, mime } = (await core.request('evidence.locate', { evidenceId })) as {
        path: string;
        mime: string;
      };
      if (!isInsideProjectsDir(app.getPath('userData'), path)) {
        logger.warn({ evidenceId }, 'evidence protocol: path outside the data folder');
        return notFound();
      }
      const file = await net.fetch(pathToFileURL(path).toString());
      if (!file.ok) return notFound();
      return new Response(file.body, {
        status: 200,
        headers: { ...EVIDENCE_HEADERS, 'Content-Type': mime },
      });
    } catch {
      return notFound();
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

/**
 * Prints a report file to PDF. The window has its own in-memory session that refuses every request
 * except the file itself and its embedded images, and it runs no JavaScript.
 */
async function printReportToPdf(htmlPath: string): Promise<Buffer> {
  if (!isInsideProjectsDir(app.getPath('userData'), htmlPath)) {
    throw new Error('The report is not in the data folder.');
  }
  const printSession = session.fromPartition('qev-report-print');
  printSession.webRequest.onBeforeRequest((details, callback) => {
    callback({ cancel: !/^(file|data):/.test(details.url) });
  });
  printSession.setPermissionRequestHandler((_contents, _permission, callback) => {
    callback(false);
  });
  const window = new BrowserWindow({
    show: false,
    webPreferences: {
      session: printSession,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      javascript: false,
      spellcheck: false,
    },
  });
  try {
    await window.loadFile(htmlPath);
    return await window.webContents.printToPDF({ printBackground: true, pageSize: 'A4' });
  } finally {
    window.destroy();
  }
}

/** `reports.show`: reveals a report file in the system file manager. */
async function showReport(reportId: string): Promise<{ shown: boolean }> {
  const { path } = (await core.request('reports.locate', { reportId })) as { path: string };
  if (!isInsideProjectsDir(app.getPath('userData'), path)) return { shown: false };
  shell.showItemInFolder(path);
  return { shown: true };
}

// Secrets are encrypted and decrypted only here in main; the core stores ciphertext (ADR-012).
const vault = new SecretVault(electronCipher, core);

/** Handlers that pass a validated request straight to the core, which validates it again. */
function forwardToCore(channels: readonly IpcChannel[]): IpcHandlers {
  const handlers: Record<string, (request: unknown) => Promise<unknown>> = {};
  for (const channel of channels) handlers[channel] = (request) => core.request(channel, request);
  return handlers;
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
    handlers: {
      'app.info': appInfo,
      'core.health': (request) => core.request('core.health', request) as Promise<CoreHealth>,
      'secrets.set': (request) => vault.set(request),
      'secrets.revoke': (request) => vault.revoke(request.secretId),
      'secrets.list': () => vault.list(),
      'credentials.set': (request) => vault.setTestLogin(request),
      'providers.test': ({ providerId }) => testProvider(core, vault, providerId),
      // Starting and resuming a run need the AI key and test login, which only main can decrypt.
      'runs.start': (request) => startRun(core, vault, request),
      'runs.control': (request) => controlRun(core, vault, request),
      // Redacting a report needs the environment's secrets; a PDF is printed here.
      'reports.export': (request) =>
        exportReport(
          { core, vault, appVersion: app.getVersion(), printToPdf: printReportToPdf },
          request,
        ),
      'reports.show': ({ reportId }) => showReport(reportId),
      // Served by the core service.
      ...forwardToCore([
        'diagnostics.run',
        'projects.list',
        'projects.get',
        'projects.create',
        'projects.update',
        'projects.delete',
        'environments.create',
        'environments.update',
        'environments.delete',
        'credentials.delete',
        'scope.get',
        'scope.attest',
        'scope.setPermissions',
        'runs.list',
        'runs.get',
        'runs.recent',
        'runs.timeline',
        'runs.plan',
        'runs.results',
        'evidence.list',
        'evidence.readText',
        'approvals.list',
        'approvals.decide',
        'providers.list',
        'providers.configure',
        'providers.models',
        'providers.assignments',
        'providers.assignModel',
        'providers.usage',
        'findings.list',
        'findings.get',
        'findings.setStatus',
        'reports.list',
      ]),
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

// Give the core a chance to stop its jobs cleanly before the app exits (spec Rule 6: no orphans).
let coreStopped = false;
app.on('before-quit', (event) => {
  if (coreStopped) return;
  event.preventDefault();
  void core.stop().finally(() => {
    coreStopped = true;
    app.quit();
  });
});

void app.whenReady().then(() => {
  registerAppProtocol();
  registerEvidenceProtocol();
  hardenSession();
  registerIpc();
  core.start();
  mainWindow = createMainWindow();
  logger.info({ version: app.getVersion(), dev: devServerUrl !== undefined }, 'QEVRITHO started');
});
