/**
 * The tree kill of an engine run and the process identity kept for recovery («מנועים», wave 8 engines W1; verify C5).
 * - POSIX: the engine is spawned `detached` (its own process group, pgid = pid), so `process.kill(-pid, 'SIGKILL')` ends it and every
 *   descendant still in the group (a grandchild that called setsid() leaves the group: not reachable this way).
 * - Windows: `taskkill /PID <pid> /T /F` through spawn with an argument array. BEST EFFORT: /T walks live parent links only, so a
 *   grandchild whose parent already died survives (laptop row L1).
 * - The pid and its START TIME are kept (pid.json and the job row) so recovery after a crash kills the group only when that pid is still
 *   the same process: Linux /proc/<pid>/stat field 22 (start time in clock ticks since boot); Windows the process's CreationDate; other
 *   POSIX `ps -o lstart=`.
 */
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';

/** Starts a helper program (taskkill, powershell, ps) with an argument array; injected in tests. */
export type EngineSpawner = (cmd: string, args: string[]) => ChildProcess;
const defaultSpawner: EngineSpawner = (cmd, args) => nodeSpawn(cmd, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });

export interface EngineProcessId { pid: number; startTime: string | null; platform: NodeJS.Platform }

/** The argument array of the Windows tree kill (unit-tested). */
export const taskkillArgv = (pid: number): string[] => ['/PID', String(pid), '/T', '/F'];

/** Field 22 of /proc/<pid>/stat (the fields after the parenthesised command name, which may itself hold spaces and parentheses). */
export function parseProcStatStart(stat: string): string | null {
  const close = stat.lastIndexOf(')');
  if (close < 0) return null;
  const rest = stat.slice(close + 2).trim().split(/\s+/); // rest[0] is field 3 (state)
  const v = rest[22 - 3];
  return v && /^\d+$/.test(v) ? v : null;
}

const output = (child: ChildProcess, timeoutMs = 10_000): Promise<string> => new Promise((resolve) => {
  let s = '';
  const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* gone */ } resolve(''); }, timeoutMs);
  child.stdout?.on('data', (d: Buffer) => { if (s.length < 4096) s += d.toString(); });
  child.once('error', () => { clearTimeout(t); resolve(''); });
  child.once('close', () => { clearTimeout(t); resolve(s); });
});

/** The start time of a running process, or null when it is gone or cannot be read. Synchronous on Linux (before the first output). */
export function procStartTimeSync(pid: number, platform: NodeJS.Platform = process.platform): string | null {
  if (platform !== 'linux') return null;
  try { return parseProcStatStart(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return null; }
}
export async function procStartTime(pid: number, platform: NodeJS.Platform = process.platform, spawner: EngineSpawner = defaultSpawner): Promise<string | null> {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  if (platform === 'linux') return procStartTimeSync(pid, platform);
  if (platform === 'win32') {
    const s = (await output(spawner('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CreationDate.ToUniversalTime().ToString('o')`]))).trim();
    return s || null;
  }
  const s = (await output(spawner('ps', ['-o', 'lstart=', '-p', String(pid)]))).trim();
  return s || null;
}

/** Kill the process tree of `pid`. Never throws (a group already gone is the goal reached). Resolves when the kill was sent (Windows: when taskkill ended). */
export async function treeKill(pid: number, platform: NodeJS.Platform = process.platform, spawner: EngineSpawner = defaultSpawner): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (platform === 'win32') { await output(spawner('taskkill', taskkillArgv(pid)), 30_000); return; }
  try { process.kill(-pid, 'SIGKILL'); } catch { /* ESRCH: the group is gone */ }
  try { process.kill(pid, 'SIGKILL'); } catch { /* gone */ }
}

/**
 * Recovery after a crash: kill the recorded group only when the pid still has the recorded start time (a reused pid is another
 * program and is left alone). Returns what was done, for the job row and the log.
 */
export async function killIfSame(rec: EngineProcessId, spawner: EngineSpawner = defaultSpawner): Promise<'killed' | 'killed-group' | 'gone' | 'other-process' | 'unknown-start'> {
  if (!rec.startTime) return 'unknown-start';
  const now = await procStartTime(rec.pid, rec.platform, spawner);
  if (now === null) {
    // Linux: the leader died but its group may live on (a grandchild). The kernel does not hand a pid out again while a process group
    // of that number exists, so a live group of this number with no leader is the run's own group.
    if (rec.platform === 'linux' && process.platform === 'linux') {
      try { process.kill(-rec.pid, 0); } catch { return 'gone'; }
      try { process.kill(-rec.pid, 'SIGKILL'); return 'killed-group'; } catch { return 'gone'; }
    }
    return 'gone';
  }
  if (now !== rec.startTime) return 'other-process';
  await treeKill(rec.pid, rec.platform, spawner);
  return 'killed';
}
