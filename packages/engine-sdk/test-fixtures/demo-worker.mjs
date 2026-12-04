// A tiny engine used by the worker-host tests. Runs as a real child process.
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { ResultBuilder, runEngineWorker } from '../dist/index.js';

const children = [];
const engine = {
  manifest: {
    id: 'demo',
    version: '1.0.0',
    displayName: 'Demo',
    capabilities: [],
    requirements: { binaries: [], network: 'none', hosts: ['local'] },
    licence: { spdx: 'MIT', distribution: 'bundled' },
  },
  capabilities: [
    {
      name: 'demo.echo',
      version: 1,
      safety: 'passive',
      description: 'Echo',
      input: z.object({ text: z.string() }),
    },
    {
      name: 'demo.wait',
      version: 1,
      safety: 'passive',
      description: 'Wait',
      input: z.object({ ms: z.number() }),
    },
    {
      name: 'demo.stubborn',
      version: 1,
      safety: 'passive',
      description: 'Ignores cancel',
      input: z.object({}),
    },
    {
      name: 'demo.secret',
      version: 1,
      safety: 'passive',
      description: 'Secret',
      input: z.object({ ref: z.string() }),
    },
    {
      name: 'demo.spawn',
      version: 1,
      safety: 'passive',
      description: 'Spawn',
      input: z.object({}),
    },
  ],
  detect: async (host) => ({
    engineId: 'demo',
    status: 'ok',
    version: '1.0.0',
    details: { platform: host.platform },
  }),
  openSession: async (config, ctx) => ({
    id: 'demo-session',
    async execute(action, signal) {
      const r = new ResultBuilder();
      switch (action.capability) {
        case 'demo.echo':
          ctx.emit({ type: 'echoed', data: action.input.text });
          return r.ok({ text: action.input.text, origins: config.scope.allowedOrigins });
        case 'demo.wait':
          return new Promise((resolve) => {
            const t = setTimeout(() => resolve(r.ok({ waited: true })), action.input.ms);
            signal.addEventListener('abort', () => {
              clearTimeout(t);
              resolve(r.error('cancelled', 'Stopped.'));
            });
          });
        case 'demo.stubborn':
          return new Promise(() => undefined);
        case 'demo.secret': {
          const value = await ctx.resolveSecret(action.input.ref);
          return r.ok({ length: value.length });
        }
        case 'demo.spawn': {
          // Stands in for a browser: its own process group on POSIX, like Playwright's.
          const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
            stdio: 'ignore',
            detached: process.platform !== 'win32',
          });
          children.push(child);
          return r.ok({ pid: child.pid });
        }
        default:
          return r.error('unsupported', 'unknown');
      }
    },
    async close() {
      for (const c of children) c.kill();
    },
  }),
};

runEngineWorker(engine);
