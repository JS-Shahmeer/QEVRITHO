import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';

/**
 * Process-tree management (SYSTEM_ARCHITECTURE §2, spec Rule 6: no orphan processes).
 *
 * Engine workers start browsers and tools that start their own children. Cancelling must remove the
 * whole tree on every OS:
 *  - Windows has no process groups or POSIX signals, so we use `taskkill /T` (tree) and then `/F` (force).
 *  - POSIX: workers are spawned `detached` so they lead their own process group; we signal the group.
 */

/** Spawn options every tree-managed child process must use. */
export function treeSpawnOptions(): { detached: boolean; windowsHide: true } {
  return { detached: process.platform !== 'win32', windowsHide: true };
}

function isZombieOnLinux(pid: number): boolean {
  if (process.platform !== 'linux') return false;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
    // Format: "pid (comm) S ..." where comm may contain spaces/parens; the state follows the last ')'.
    const state = stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3);
    return state === 'Z' || state === 'X';
  } catch {
    return false;
  }
}

/** True if a process with this PID exists and has not exited (zombies count as exited). */
export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    // EPERM: exists but owned by someone else. ESRCH: gone.
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
  return !isZombieOnLinux(pid);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Poll until the process is gone or the timeout elapses. Returns true if it exited. */
export async function waitForExit(pid: number, timeoutMs: number, pollMs = 50): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) return true;
    await sleep(pollMs);
  }
  return !isProcessAlive(pid);
}

function runTaskkill(pid: number, force: boolean): Promise<void> {
  const args = ['/PID', String(pid), '/T'];
  if (force) args.push('/F');
  return new Promise((resolve) => {
    // execFile never uses a shell; the PID is a validated integer.
    execFile('taskkill', args, { windowsHide: true }, () => {
      resolve();
    });
  });
}

function signalTree(pid: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-pid, signal); // whole process group (child was spawned detached)
    return;
  } catch {
    // Not a group leader or group already gone: fall back to the single process.
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
}

export interface KillTreeResult {
  /** True if the root process is gone afterwards. */
  exited: boolean;
  /** True if the graceful attempt was not enough and the tree had to be force-killed. */
  forced: boolean;
}

/**
 * Terminate a process and all of its descendants. Tries a graceful stop first, then forces after
 * `graceMs`. Safe to call on a PID that has already exited.
 */
export async function killProcessTree(
  pid: number,
  options: { graceMs?: number } = {},
): Promise<KillTreeResult> {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new RangeError(`invalid pid: ${pid}`);
  }
  if (pid === process.pid) {
    throw new Error('refusing to kill the current process tree');
  }
  const graceMs = options.graceMs ?? 3000;
  if (!isProcessAlive(pid)) return { exited: true, forced: false };

  if (process.platform === 'win32') {
    await runTaskkill(pid, false);
    if (await waitForExit(pid, graceMs)) {
      // The root exited; make sure no descendants were left behind.
      await runTaskkill(pid, true);
      return { exited: true, forced: false };
    }
    await runTaskkill(pid, true);
    return { exited: await waitForExit(pid, 5000), forced: true };
  }

  signalTree(pid, 'SIGTERM');
  const exitedGracefully = await waitForExit(pid, graceMs);
  // Always sweep the group: descendants may outlive a root that exited on SIGTERM.
  signalTree(pid, 'SIGKILL');
  if (exitedGracefully) return { exited: true, forced: false };
  return { exited: await waitForExit(pid, 5000), forced: true };
}
