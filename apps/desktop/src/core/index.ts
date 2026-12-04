import { realProviderFactory, startCore } from '@qevritho/core-service';
import { createLogger } from '@qevritho/shared';
import { portEndpoint } from '../main/port-endpoint.js';

/**
 * Entry point of the core service `utilityProcess` (ADR-002). Main sends one `init` message carrying
 * a MessagePort; everything after that is RPC over that port.
 */
const logger = createLogger({ name: 'core', level: process.env['QEV_LOG_LEVEL'] ?? 'info' });

process.parentPort.once('message', (event) => {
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
  });
});

function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value === '' ? undefined : value;
}
