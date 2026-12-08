import { realProviderFactory, startCore } from '@qevritho/core-service';
import { createLogger } from '@qevritho/shared';
import { portEndpoint } from '../main/port-endpoint.js';
import { parentPortLauncher } from './worker-launcher.js';

/**
 * Entry point of the core service `utilityProcess` (ADR-002). Main sends one `init` message carrying
 * a MessagePort; everything after that is RPC over that port. The parent port then carries only
 * engine worker messages: the core asks main to start workers (see worker-protocol.ts).
 */
const logger = createLogger({ name: 'core', level: process.env['QEV_LOG_LEVEL'] ?? 'info' });
const workers = parentPortLauncher(process.parentPort);
let started = false;

process.parentPort.on('message', (event) => {
  if (started) {
    if (!workers.handle(event.data, event.ports)) logger.warn('core: ignored a parent message');
    return;
  }
  started = true;
  const [port] = event.ports;
  if (port === undefined) {
    logger.error('core: started without an RPC port');
    process.exit(1);
  }
  port.start();
  startCore({
    endpoint: portEndpoint(port),
    logger,
    version: process.env['QEV_APP_VERSION'] ?? '0.0.0',
    ...(process.env['QEV_DATA_DIR'] === undefined ? {} : { dataDir: process.env['QEV_DATA_DIR'] }),
    onExit: (code) => process.exit(code),
    // Set by main only in development builds (end-to-end tests use a stand-in Claude API).
    createProvider: realProviderFactory(nonEmpty(process.env['QEV_ANTHROPIC_BASE_URL'])),
    // Set by main only in development builds: a sample project with evidence to look at.
    seedSampleEvidence: process.env['QEV_SAMPLE_EVIDENCE'] === '1',
    launchWorker: workers.launcher,
  });
});

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}
