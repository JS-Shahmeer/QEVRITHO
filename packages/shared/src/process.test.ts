import { spawn } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import {
  isProcessAlive,
  killProcessTree,
  listDescendants,
  treeSpawnOptions,
  waitForExit,
} from './process.js';

/**
 * Spawns: worker (tree root) -> grandchild. The worker prints the grandchild PID, then idles.
 * This mirrors an engine worker that launched a browser.
 */
function spawnTree(): Promise<{ rootPid: number; grandchildPid: number }> {
  const grandchildCode = 'setInterval(() => {}, 1000);';
  const rootCode = `
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['-e', ${JSON.stringify(grandchildCode)}], { stdio: 'ignore' });
    process.stdout.write(String(child.pid) + '\\n');
    setInterval(() => {}, 1000);
  `;
  const root = spawn(process.execPath, ['-e', rootCode], {
    ...treeSpawnOptions(),
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((resolve, reject) => {
    let buffer = '';
    root.stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const line = buffer.split('\n')[0];
      if (buffer.includes('\n') && line !== undefined && root.pid !== undefined) {
        resolve({ rootPid: root.pid, grandchildPid: Number(line.trim()) });
      }
    });
    root.on('error', reject);
    setTimeout(() => {
      reject(new Error('tree did not start'));
    }, 10_000);
  });
}

describe('process tree management', () => {
  it('kills the root and its descendants (no orphans)', async () => {
    const { rootPid, grandchildPid } = await spawnTree();
    expect(isProcessAlive(rootPid)).toBe(true);
    expect(isProcessAlive(grandchildPid)).toBe(true);

    const result = await killProcessTree(rootPid, { graceMs: 2000 });

    expect(result.exited).toBe(true);
    expect(await waitForExit(grandchildPid, 10_000)).toBe(true);
  }, 30_000);

  it('lists every descendant of a process', async () => {
    const { rootPid, grandchildPid } = await spawnTree();
    expect(await listDescendants(rootPid)).toContain(grandchildPid);
    expect(await listDescendants(grandchildPid)).toEqual([]);
    await killProcessTree(rootPid, { graceMs: 2000 });
    expect(await waitForExit(grandchildPid, 10_000)).toBe(true);
    expect(await listDescendants(rootPid)).toEqual([]);
  }, 30_000);

  it('is a no-op for a process that has already exited', async () => {
    const child = spawn(process.execPath, ['-e', ''], treeSpawnOptions());
    const pid = child.pid ?? -1;
    await new Promise((resolve) => child.on('exit', resolve));
    expect(await killProcessTree(pid)).toEqual({ exited: true, forced: false });
  });

  it('refuses invalid PIDs and the current process', async () => {
    await expect(killProcessTree(0)).rejects.toThrow(RangeError);
    await expect(killProcessTree(process.pid)).rejects.toThrow(/current process/);
  });

  it('reports non-existent PIDs as not alive', () => {
    expect(isProcessAlive(-1)).toBe(false);
    expect(isProcessAlive(2 ** 31 - 2)).toBe(false);
  });
});
