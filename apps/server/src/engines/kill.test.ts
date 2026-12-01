// W1 kill (verify C5; enginesContracts.test.ts todo row "W1 kill"): the POSIX group kill on a real process tree, the Windows taskkill argv
// through an injected spawner, the start time from /proc, and recovery that kills only a pid with the same start time.
import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { killIfSame, parseProcStatStart, procStartTime, procStartTimeSync, taskkillArgv, treeKill, type EngineSpawner } from './kill.ts';

/** LABELLED STAND-IN for a helper process: records its argv and prints `stdout`. */
function fakeSpawner(stdout = ''): { spawner: EngineSpawner; calls: [string, string[]][] } {
  const calls: [string, string[]][] = [];
  return {
    calls,
    spawner: (cmd, args) => {
      calls.push([cmd, args]);
      const p = new EventEmitter() as unknown as ChildProcess;
      const out = new PassThrough();
      (p as unknown as { stdout: PassThrough }).stdout = out;
      setTimeout(() => { out.end(stdout); setTimeout(() => (p as unknown as EventEmitter).emit('close', 0), 5); }, 5);
      return p;
    },
  };
}
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const waitGone = async (pid: number) => { for (let i = 0; i < 100 && alive(pid); i++) await new Promise((r) => setTimeout(r, 20)); return !alive(pid); };

describe('kill', () => {
  it('Windows: taskkill /PID <pid> /T /F through the injected spawner', async () => {
    expect(taskkillArgv(4321)).toEqual(['/PID', '4321', '/T', '/F']);
    const f = fakeSpawner();
    await treeKill(4321, 'win32', f.spawner);
    expect(f.calls).toEqual([['taskkill', ['/PID', '4321', '/T', '/F']]]);
  });
  it('reads field 22 of /proc/<pid>/stat, also when the command name holds spaces and parentheses', () => {
    const fields = Array.from({ length: 50 }, (_, i) => String(i + 3)); // fields 3.. after the name
    expect(parseProcStatStart(`123 (a (b) c) ${fields.join(' ')}`)).toBe('22');
    expect(parseProcStatStart('garbage')).toBeNull();
    if (process.platform === 'linux') expect(procStartTimeSync(process.pid)).toMatch(/^\d+$/);
  });
  it('Windows start time is the CreationDate read through the injected spawner', async () => {
    const f = fakeSpawner('2026-12-01T10:00:00.0000000Z\r\n');
    expect(await procStartTime(77, 'win32', f.spawner)).toBe('2026-12-01T10:00:00.0000000Z');
    expect(f.calls[0]![0]).toBe('powershell.exe');
    expect(f.calls[0]![1].join(' ')).toContain('ProcessId=77');
  });
  it.runIf(process.platform === 'linux')('POSIX: the whole group dies, a grandchild included', async () => {
    const p = spawn('sh', ['-c', 'sleep 30 & echo $!; sleep 30'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const grand = Number(await new Promise<string>((r) => p.stdout!.once('data', (b: Buffer) => r(b.toString().trim()))));
    expect(alive(p.pid!)).toBe(true);
    expect(alive(grand)).toBe(true);
    await treeKill(p.pid!, 'linux');
    expect(await waitGone(grand)).toBe(true);
    expect(await waitGone(p.pid!)).toBe(true);
  });
  it.runIf(process.platform === 'linux')('recovery kills only a pid with the recorded start time; a group whose leader died is still ended', async () => {
    const p = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
    const start = procStartTimeSync(p.pid!)!;
    expect(await killIfSame({ pid: p.pid!, startTime: String(Number(start) + 1), platform: 'linux' })).toBe('other-process');
    expect(alive(p.pid!)).toBe(true);
    expect(await killIfSame({ pid: p.pid!, startTime: start, platform: 'linux' })).toBe('killed');
    expect(await waitGone(p.pid!)).toBe(true);
    expect(await killIfSame({ pid: p.pid!, startTime: start, platform: 'linux' })).toBe('gone');
    expect(await killIfSame({ pid: p.pid!, startTime: null, platform: 'linux' })).toBe('unknown-start');
    // the leader exits at once, its grandchild lives on in the group
    const q = spawn('sh', ['-c', 'sleep 30 & echo $!'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const qStart = procStartTimeSync(q.pid!)!;
    const grand = Number(await new Promise<string>((r) => q.stdout!.once('data', (b: Buffer) => r(b.toString().trim()))));
    await new Promise((r) => q.once('exit', r));
    expect(alive(grand)).toBe(true);
    expect(await killIfSame({ pid: q.pid!, startTime: qStart, platform: 'linux' })).toBe('killed-group');
    expect(await waitGone(grand)).toBe(true);
  });
});
