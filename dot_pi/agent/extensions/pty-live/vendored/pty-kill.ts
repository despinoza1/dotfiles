import type { ChildProcess } from 'node:child_process';

/**
 * Kill a command and everything it started.
 *
 * The child is spawned detached, so it leads its own process group and killing
 * the group takes down the command and its children. Killing the pid alone
 * leaves grandchildren running, which is what a build that spawns compilers
 * looks like after an interrupt.
 */
export function killProcessTree(child: ChildProcess): void {
  const pid = child.pid;
  if (!pid) return;

  try {
    process.kill(-pid);
    return;
  } catch {
    // Not a group leader, or already gone.
  }

  try {
    child.kill();
  } catch {
    // Already dead.
  }
}
