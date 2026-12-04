import type { EngineManifest } from '@qevritho/contracts';
import { capabilityManifest, localHost, type TestEngine } from '@qevritho/engine-sdk';
import { BROWSER_CAPABILITIES } from './capabilities.js';
import { detectBrowser, findBrowsers, installChromium } from './detect.js';
import { BrowserSession } from './session.js';

export const BROWSER_ENGINE_VERSION = '1.0.0';

export const browserManifest: EngineManifest = {
  id: 'browser',
  version: BROWSER_ENGINE_VERSION,
  displayName: 'Browser (Playwright)',
  capabilities: capabilityManifest(BROWSER_CAPABILITIES),
  requirements: {
    os: ['win32', 'darwin', 'linux'],
    binaries: [
      { name: 'msedge', optional: true },
      { name: 'chrome', optional: true },
      { name: 'chromium', optional: true },
    ],
    network: 'target',
    hosts: ['local'],
  },
  licence: { spdx: 'Apache-2.0', distribution: 'download' },
};

/** The Milestone 1 browser engine (Playwright driving Edge, Chrome or a downloaded Chromium). */
export const browserEngine: TestEngine = {
  manifest: browserManifest,
  capabilities: BROWSER_CAPABILITIES,
  detect: detectBrowser,
  install: installChromium,
  openSession: async (config, context) => {
    // `toolsDir` tells the engine where a downloaded Chromium may be; the rest are session options.
    const options = { ...config.options };
    const toolsDir = typeof options['toolsDir'] === 'string' ? options['toolsDir'] : '.';
    delete options['toolsDir'];
    const [choice] = findBrowsers(localHost(toolsDir));
    if (choice === undefined) {
      throw Object.assign(new Error('No supported browser is installed.'), {
        kind: 'configuration_error',
      });
    }
    return BrowserSession.open({ ...config, options }, context, choice);
  },
};
