import { runEngineWorker } from '@qevritho/engine-sdk';
import { browserEngine } from './engine.js';

/** Entry of the browser engine worker process (spawned by the core's WorkerHost). */
runEngineWorker(browserEngine);
