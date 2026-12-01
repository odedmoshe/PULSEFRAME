/**
 * Running one engine process («מנועים», wave 8 engines W1; contract.ts RULES, verify C5): spawn by the ABSOLUTE path, an argument
 * array, `shell: false`, `windowsHide`, `detached` off Windows (its own process group), the minimal environment, cwd = the run folder.
 * The pid and its start time go to pid.json (and, through onPid, the job row) right after the spawn, before any output is read.
 * The time limit and a cancel end the whole tree (kill.ts); after the process exits the group is killed too, so a grandchild left
 * behind does not outlive its run. stdout and stderr go to log.txt line by line with [out] / [err] (header first), whole up to
 * ENGINE_LIMITS.logBytes and beyond that the first logHeadBytes, a line saying how many bytes were left out, and the last ones.
 * Progress: FFmpeg's progress.txt (`out_time_us`, `frame`) or `PF-PROGRESS <done> <total>` lines.
 */
import { spawn as nodeSpawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ENGINE_LIMITS } from '@pulseframe/core';
import { procStartTimeSync, procStartTime, treeKill, type EngineProcessId, type EngineSpawner } from './kill.ts';

export type EngineSpawn = (program: string, argv: string[], opts: SpawnOptions) => ChildProcess;

/** The log of one run, written to a file, with the head + tail rule (pure bookkeeping; unit-tested with small limits). */
export class EngineLog {
  private fd: number;
  private written = 0;
  private total = 0;
  private headEnd = -1;
  private overflowed = false;
  private tail: string[] = [];
  private tailBytes = 0;
  private lastLines: string[] = [];
  constructor(readonly file: string, private readonly limits: { logBytes: number; logHeadBytes: number; tailLines: number } = { logBytes: ENGINE_LIMITS.logBytes, logHeadBytes: ENGINE_LIMITS.logHeadBytes, tailLines: ENGINE_LIMITS.logTailLines }) {
    this.fd = fs.openSync(file, 'a', 0o600);
    this.written = fs.fstatSync(this.fd).size;
    this.total = this.written;
  }
  line(text: string): void {
    const l = `${text.replace(/[\r\n]+/g, ' ')}\n`;
    const b = Buffer.byteLength(l);
    this.total += b;
    this.lastLines.push(text);
    if (this.lastLines.length > this.limits.tailLines) this.lastLines.shift();
    if (this.headEnd < 0 && this.written + b > this.limits.logHeadBytes) this.headEnd = this.written;
    if (this.headEnd >= 0) {
      this.tail.push(l); this.tailBytes += b;
      while (this.tailBytes > this.limits.logBytes - this.limits.logHeadBytes && this.tail.length > 1) this.tailBytes -= Buffer.byteLength(this.tail.shift()!);
    }
    if (!this.overflowed && this.written + b <= this.limits.logBytes) { fs.writeSync(this.fd, l); this.written += b; }
    else this.overflowed = true;
  }
  /** The last lines (a failure report quotes ENGINE_LIMITS.logTailLines of them). */
  lastTail(): string[] { return [...this.lastLines]; }
  /** Close; when the log passed the limit, cut it to the head, say what was left out, and append the tail. Returns its size. */
  close(): number {
    if (this.overflowed && this.headEnd >= 0) {
      fs.ftruncateSync(this.fd, this.headEnd);
      const left = this.total - this.headEnd - this.tailBytes;
      const marker = `[log] ${left} bytes left out here (the log keeps the first ${this.limits.logHeadBytes} and the last ${this.limits.logBytes - this.limits.logHeadBytes} bytes)\n`;
      fs.writeSync(this.fd, marker, this.headEnd);
      let at = this.headEnd + Buffer.byteLength(marker);
      for (const l of this.tail) { fs.writeSync(this.fd, l, at); at += Buffer.byteLength(l); }
    }
    const size = fs.fstatSync(this.fd).size;
    fs.closeSync(this.fd);
    return size;
  }
}

/** Splits a byte stream into lines (\n, \r\n or a lone \r, as FFmpeg's stats use) and hands each to `on`. */
export function lineSplitter(on: (line: string) => void): { push: (b: Buffer) => void; end: () => void } {
  let rest = '';
  return {
    push(b) { rest += b.toString('utf8'); const parts = rest.split(/\r\n|\n|\r/); rest = parts.pop() ?? ''; for (const p of parts) if (p.length) on(p); },
    end() { if (rest.length) on(rest); rest = ''; },
  };
}

export interface EngineProgress { frame?: number; outTimeSeconds?: number; done?: number; total?: number }
/** The last values of FFmpeg's -progress file (it appends blocks; the last one counts). */
export function readProgressFile(text: string): EngineProgress {
  const p: EngineProgress = {};
  for (const m of text.matchAll(/^(out_time_us|frame)=(\d+)\s*$/gm)) {
    if (m[1] === 'frame') p.frame = Number(m[2]);
    else p.outTimeSeconds = Math.round(Number(m[2]) / 1000) / 1000;
  }
  return p;
}
export const PF_PROGRESS_RE = /^PF-PROGRESS (\d+) (\d+)\s*$/;

export interface EngineRunResult { code: number | null; signal: string | null; timedOut: boolean; canceled: boolean; seconds: number; spawnError?: string }
export interface EngineRunOptions {
  program: string; argv: string[]; cwd: string; env: Record<string, string>;
  seconds: number; signal: AbortSignal; log: EngineLog;
  platform?: NodeJS.Platform; spawn?: EngineSpawn; spawner?: EngineSpawner;
  /** called once right after the spawn with the pid and its start time (pid.json is written before it) */
  onPid?: (id: EngineProcessId) => void;
  onProgress?: (p: EngineProgress) => void;
  /** polled every second while it runs (the link import's size watch); returning a reason kills the tree */
  watch?: () => string | null;
}

/** Run the process to its end (or the time limit, or the cancel), keeping the log; never throws for the engine's own failure. */
export async function runEngineProcess(o: EngineRunOptions): Promise<EngineRunResult & { stoppedBy?: string }> {
  const platform = o.platform ?? process.platform;
  const started = Date.now();
  if (o.signal.aborted) return { code: null, signal: null, timedOut: false, canceled: true, seconds: 0 };
  let child: ChildProcess;
  try {
    child = (o.spawn ?? nodeSpawn)(o.program, o.argv, { cwd: o.cwd, env: o.env, shell: false, windowsHide: true, detached: platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    return { code: null, signal: null, timedOut: false, canceled: false, seconds: 0, spawnError: (e as Error).message };
  }
  const pid = child.pid ?? 0;
  if (pid > 0) {
    const rec: EngineProcessId = { pid, startTime: procStartTimeSync(pid, platform), platform };
    fs.writeFileSync(path.join(o.cwd, 'pid.json'), JSON.stringify(rec));
    o.onPid?.(rec);
    if (!rec.startTime && platform !== 'linux') void procStartTime(pid, platform, o.spawner).then((t) => { if (t) { const r2 = { ...rec, startTime: t }; fs.writeFileSync(path.join(o.cwd, 'pid.json'), JSON.stringify(r2)); o.onPid?.(r2); } });
  }
  const out = lineSplitter((l) => {
    o.log.line(`[out] ${l}`);
    const m = PF_PROGRESS_RE.exec(l);
    if (m && o.onProgress) o.onProgress({ done: Number(m[1]), total: Number(m[2]) });
  });
  const err = lineSplitter((l) => o.log.line(`[err] ${l}`));
  child.stdout?.on('data', (b: Buffer) => out.push(b));
  child.stderr?.on('data', (b: Buffer) => err.push(b));
  let timedOut = false, canceled = false, stoppedBy: string | undefined;
  const kill = () => void treeKill(pid, platform, o.spawner);
  const timer = setTimeout(() => { timedOut = true; kill(); }, o.seconds * 1000);
  const onAbort = () => { canceled = true; kill(); };
  o.signal.addEventListener('abort', onAbort, { once: true });
  const progressFile = path.join(o.cwd, 'progress.txt');
  const tick = setInterval(() => {
    if (o.watch && !stoppedBy) { const why = o.watch(); if (why) { stoppedBy = why; kill(); } }
    if (o.onProgress) { try { const p = readProgressFile(fs.readFileSync(progressFile, 'utf8')); if (p.frame !== undefined || p.outTimeSeconds !== undefined) o.onProgress(p); } catch { /* not written (yet) */ } }
  }, 1000);
  const result = await new Promise<{ code: number | null; signal: string | null; spawnError?: string }>((resolve) => {
    child.once('error', (e) => resolve({ code: null, signal: null, spawnError: e.message }));
    child.once('exit', (code, sig) => resolve({ code, signal: sig }));
  });
  // the group may hold a grandchild that kept the pipes open: end it, then wait (briefly) for the pipes to close
  if (pid > 0) await treeKill(pid, platform, o.spawner);
  await Promise.race([new Promise<void>((r) => { if (child.stdout?.readableEnded !== false && child.stderr?.readableEnded !== false) r(); else child.once('close', () => r()); }), new Promise<void>((r) => setTimeout(r, 2000))]);
  out.end(); err.end();
  clearTimeout(timer); clearInterval(tick);
  o.signal.removeEventListener('abort', onAbort);
  return { ...result, timedOut, canceled, seconds: Math.round((Date.now() - started) / 100) / 10, ...(stoppedBy ? { stoppedBy } : {}) };
}
