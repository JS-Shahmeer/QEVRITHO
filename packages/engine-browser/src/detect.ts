import type { DetectionReport } from '@qevritho/contracts';
import type { ExecutionHost } from '@qevritho/engine-sdk';
import { killProcessTree, treeSpawnOptions } from '@qevritho/shared';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';

export type BrowserKind = 'msedge' | 'chrome' | 'chromium' | 'custom';

export interface BrowserCandidate {
  kind: BrowserKind;
  executablePath: string;
}

/** Where downloaded browsers live: `<toolsDir>/ms-playwright`. */
export function browsersDir(toolsDir: string): string {
  return join(toolsDir, 'ms-playwright');
}

function installPaths(platform: ExecutionHost['platform'], kind: 'msedge' | 'chrome'): string[] {
  const env = process.env;
  if (platform === 'win32') {
    const roots = [env['PROGRAMFILES(X86)'], env['PROGRAMFILES'], env['LOCALAPPDATA']].filter(
      (r): r is string => r !== undefined && r !== '',
    );
    const rel =
      kind === 'msedge'
        ? join('Microsoft', 'Edge', 'Application', 'msedge.exe')
        : join('Google', 'Chrome', 'Application', 'chrome.exe');
    return roots.map((root) => join(root, rel));
  }
  if (platform === 'darwin') {
    return kind === 'msedge'
      ? ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
      : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  }
  return kind === 'msedge'
    ? ['/opt/microsoft/msedge/msedge']
    : ['/opt/google/chrome/chrome', '/usr/bin/google-chrome'];
}

/** A Chromium that QEVRITHO downloaded earlier (newest first). */
function downloadedChromium(host: ExecutionHost): string | undefined {
  const dir = browsersDir(host.toolsDir);
  if (!existsSync(dir)) return undefined;
  const builds = readdirSync(dir)
    .filter((name) => /^chromium-\d+$/.test(name))
    .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  const rel =
    host.platform === 'win32'
      ? [join('chrome-win64', 'chrome.exe'), join('chrome-win', 'chrome.exe')]
      : host.platform === 'darwin'
        ? [
            join(
              'chrome-mac-arm64',
              'Google Chrome for Testing.app',
              'Contents',
              'MacOS',
              'Google Chrome for Testing',
            ),
            join('chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
          ]
        : [join('chrome-linux64', 'chrome'), join('chrome-linux', 'chrome')];
  for (const build of builds) {
    for (const r of rel) {
      const path = join(dir, build, r);
      if (existsSync(path)) return path;
    }
  }
  return undefined;
}

/**
 * Browsers in order of preference (TESTING_ENGINE_ARCHITECTURE §5): Microsoft Edge (always present on
 * Windows, no download), then Chrome, then a Chromium QEVRITHO downloaded. `QEV_BROWSER_EXECUTABLE`
 * overrides the choice for development and tests.
 */
export function findBrowsers(host: ExecutionHost): BrowserCandidate[] {
  const found: BrowserCandidate[] = [];
  const override = process.env['QEV_BROWSER_EXECUTABLE'];
  if (override !== undefined && override !== '' && existsSync(override)) {
    found.push({ kind: 'custom', executablePath: override });
  }
  for (const kind of ['msedge', 'chrome'] as const) {
    const path = installPaths(host.platform, kind).find((p) => existsSync(p));
    if (path !== undefined) found.push({ kind, executablePath: path });
  }
  const downloaded = downloadedChromium(host);
  if (downloaded !== undefined) found.push({ kind: 'chromium', executablePath: downloaded });
  return found;
}

const REMEDIATION =
  'No supported browser was found. Install Microsoft Edge (part of Windows) or Google Chrome, then select Check again in Diagnostics.';

/** Finds a browser and proves it starts, reporting its version. */
export async function detectBrowser(host: ExecutionHost): Promise<DetectionReport> {
  const candidates = findBrowsers(host);
  const [first] = candidates;
  if (first === undefined) {
    return { engineId: 'browser', status: 'missing', remediation: REMEDIATION, details: {} };
  }
  try {
    const browser = await chromium.launch({
      executablePath: first.executablePath,
      timeout: 30_000,
    });
    const version = browser.version();
    await browser.close();
    return {
      engineId: 'browser',
      status: 'ok',
      version,
      path: first.executablePath,
      details: { browser: first.kind, candidates: candidates.map((c) => c.kind) },
    };
  } catch (error) {
    return {
      engineId: 'browser',
      status: 'error',
      path: first.executablePath,
      remediation: `The browser was found but did not start: ${
        error instanceof Error ? error.message.split('\n')[0] : 'unknown error'
      }. Try reinstalling it, then select Check again in Diagnostics.`,
      details: { browser: first.kind },
    };
  }
}

/** The command that downloads Playwright's Chromium into the tools folder. */
export function installCommand(host: ExecutionHost): {
  command: string;
  args: string[];
  env: Record<string, string>;
} {
  const require = createRequire(import.meta.url);
  const cli = join(dirname(require.resolve('playwright-core/package.json')), 'cli.js');
  return {
    command: process.execPath,
    args: [cli, 'install', 'chromium'],
    env: { PLAYWRIGHT_BROWSERS_PATH: browsersDir(host.toolsDir), ELECTRON_RUN_AS_NODE: '1' },
  };
}

/** Downloads Chromium on demand (Apache-2.0, redistributable), then detects again. */
export async function installChromium(
  host: ExecutionHost,
  signal: AbortSignal,
): Promise<DetectionReport> {
  const { command, args, env } = installCommand(host);
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawn(command, args, {
      ...treeSpawnOptions(),
      stdio: 'ignore',
      env: { ...process.env, ...env },
    });
    const onAbort = () => {
      if (child.pid !== undefined) void killProcessTree(child.pid);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    child.once('error', reject);
    child.once('exit', (exitCode) => {
      signal.removeEventListener('abort', onAbort);
      resolve(exitCode);
    });
  });
  if (code !== 0) {
    return {
      engineId: 'browser',
      status: 'error',
      remediation: 'Downloading Chromium failed. Check the internet connection and try again.',
      details: { exitCode: code },
    };
  }
  return detectBrowser(host);
}
