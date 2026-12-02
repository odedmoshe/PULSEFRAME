/**
 * The data folder row of Settings › storage (whole-system audit 2026-12-02, follow-up round, P2): path, free space, temp and export
 * sizes, a plan of what a clean removes and the clean itself, and the file-system warning. Linux here; the Windows detection is
 * checked through its parser with LABELLED STAND-IN answers of System.IO.DriveInfo (no PowerShell runs in these tests).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { classifyLinuxFs, dataFolderReport, cleanDataFolder, parseDriveInfo, volumeOf, windowsDriveLetter, TMP_LIVE_MIN_AGE_MS } from './dataFolder.ts';
import { startServer } from './index.ts';
import { Store } from './store.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };
const DAY = 24 * 3600_000;
const age = (file: string, ms: number) => { const t = (Date.now() - ms) / 1000; fs.utimesSync(file, t, t); };

function world() {
  const dataDir = tmp('pf-df-');
  const store = new Store(dataDir);
  const pid = store.createProject({ name: 'p', width: 64, height: 36 }).doc.id;
  fs.mkdirSync(store.tmpDir, { recursive: true });
  fs.mkdirSync(store.outDir, { recursive: true });
  const put = (dir: string, name: string, bytes: number, ms: number) => { const f = path.join(dir, name); fs.writeFileSync(f, Buffer.alloc(bytes)); age(f, ms); return f; };
  const open = store.createJob(pid, 'export', 'user:local', { revision: 0 }); // still writing
  put(store.tmpDir, 'old-leftover.wav', 1000, 2 * DAY);
  const work = path.join(store.tmpDir, `${open.id}_1`); fs.mkdirSync(work); put(work, 'out.mp4', 500, 2 * DAY); age(work, 2 * DAY);
  put(store.tmpDir, 'imp_upload.part', 300, 2 * DAY); // the import queue's own
  put(store.tmpDir, 'fresh.wav', 200, 60_000); // younger than the live minimum
  put(store.outDir, 'job_old.mp4', 4000, 10 * DAY);
  put(store.outDir, 'job_new.mp4', 3000, 1 * DAY);
  put(store.outDir, `${open.id}.mp4`, 100, 10 * DAY); // an export a job is still writing (named by its id)
  // a blob a project references stays whatever happens here: it is not in tmp or out
  const outside = path.join(tmp('pf-df-outside-'), 'keep.bin'); fs.writeFileSync(outside, 'x'); age(outside, 30 * DAY);
  fs.symlinkSync(path.dirname(outside), path.join(store.tmpDir, 'link-out')); age(path.join(store.tmpDir, 'link-out'), 2 * DAY);
  try { fs.lutimesSync(path.join(store.tmpDir, 'link-out'), (Date.now() - 2 * DAY) / 1000, (Date.now() - 2 * DAY) / 1000); } catch { /* */ }
  return { dataDir, store, pid, open, outside };
}

describe('data folder report and clean', () => {
  it('reports path, free space, temp and export sizes, and plans exactly what a clean removes', () => {
    const w = world();
    try {
      const r = dataFolderReport(w.store, { olderThanDays: 7 });
      expect(r.path).toBe(w.dataDir);
      expect(typeof r.freeBytes).toBe('number');
      expect(r.tmp.bytes).toBeGreaterThanOrEqual(1000 + 500 + 300 + 200);
      expect(r.exports).toMatchObject({ files: 3, bytes: 7100 });
      expect(r.plan.tmp.names.sort()).toEqual(['link-out', 'old-leftover.wav']);
      expect(r.plan.exports.names).toEqual(['job_old.mp4']);
      expect(r.plan.exports.bytes).toBe(4000);
      expect(r.plan.tmpMinAgeMs).toBe(TMP_LIVE_MIN_AGE_MS);
      expect(fs.readdirSync(w.store.outDir)).toHaveLength(3); // the plan removed nothing
    } finally { w.store.close(); }
  });
  it('the clean removes what the plan said, keeps open work, owned temp files, fresh files and everything outside, and says what was freed', () => {
    const w = world();
    try {
      const done = cleanDataFolder(w.store, { olderThanDays: 7, tmp: true, exports: true });
      expect(done.removed.exports).toEqual(['job_old.mp4']);
      expect(done.removed.tmp.sort()).toEqual(['link-out', 'old-leftover.wav']);
      expect(done.freedBytes).toBeGreaterThanOrEqual(5000);
      expect(fs.existsSync(path.join(w.store.outDir, `${w.open.id}.mp4`))).toBe(true);
      expect(fs.existsSync(path.join(w.store.tmpDir, `${w.open.id}_1`, 'out.mp4'))).toBe(true);
      expect(fs.existsSync(path.join(w.store.tmpDir, 'imp_upload.part'))).toBe(true);
      expect(fs.existsSync(path.join(w.store.tmpDir, 'fresh.wav'))).toBe(true);
      expect(fs.existsSync(path.join(w.store.outDir, 'job_new.mp4'))).toBe(true);
      expect(fs.existsSync(w.outside)).toBe(true); // the link was removed, never what it pointed to
      const only = cleanDataFolder(w.store, { olderThanDays: 0, tmp: false, exports: true });
      expect(only.removed.exports).toEqual(['job_new.mp4']); // olderThanDays 0: every finished export; the open one stays
      expect(only.removed.tmp).toEqual([]);
    } finally { w.store.close(); }
  });
});

describe('the data folder volume: what kind of file system it is', () => {
  it('Linux: the statfs type names the file system; ext and NTFS are fine, exFAT, FAT, network shares and tmpfs are warned about', () => {
    expect(classifyLinuxFs(0xef53)).toMatchObject({ fileSystem: 'ext2/3/4', verdict: 'ok' });
    expect(classifyLinuxFs(0x7366746e)).toMatchObject({ fileSystem: 'NTFS', verdict: 'ok' });
    expect(classifyLinuxFs(0x2011bab0)).toMatchObject({ fileSystem: 'exFAT', verdict: 'warn', reason: 'no_journal' });
    expect(classifyLinuxFs(0x4d44)).toMatchObject({ fileSystem: 'FAT', verdict: 'warn' });
    expect(classifyLinuxFs(0x6969)).toMatchObject({ verdict: 'warn', reason: 'network' });
    expect(classifyLinuxFs(0x01021994)).toMatchObject({ verdict: 'warn', reason: 'memory' });
    expect(classifyLinuxFs(0x65735546)).toMatchObject({ verdict: 'unknown' }); // FUSE: could be ntfs-3g or a network mount
    expect(classifyLinuxFs(0x12345)).toMatchObject({ verdict: 'unknown' });
  });
  it('this machine\'s data folder is read through statfs', () => {
    const v = volumeOf(tmp('pf-df-vol-'), { platform: 'linux' });
    expect(v.how).toBe('statfs');
    expect(['ok', 'warn', 'unknown']).toContain(v.verdict);
  });
  it('Windows: only a drive letter is ever passed on, read from System.IO.DriveInfo; a share is said to be a network folder without asking', () => {
    expect(windowsDriveLetter('D:\\PULSEFRAME-Tools\\app\\.data')).toBe('D');
    expect(windowsDriveLetter('d:/x')).toBe('D');
    expect(windowsDriveLetter('\\\\nas\\share\\data')).toBeNull();
    expect(windowsDriveLetter("D:\\x'; Remove-Item C:\\ #")).toBe('D');
    expect(parseDriveInfo('NTFS|Fixed')).toMatchObject({ fileSystem: 'NTFS', verdict: 'ok' });
    expect(parseDriveInfo('exFAT|Removable')).toMatchObject({ fileSystem: 'exFAT', verdict: 'warn', reason: 'no_journal' });
    expect(parseDriveInfo('exFAT|Fixed')).toMatchObject({ fileSystem: 'exFAT', verdict: 'warn', reason: 'no_journal' });
    expect(parseDriveInfo('NTFS|Network')).toMatchObject({ verdict: 'warn', reason: 'network' });
    expect(parseDriveInfo('ReFS|Fixed')).toMatchObject({ fileSystem: 'ReFS', verdict: 'ok' });
    expect(parseDriveInfo('garbage')).toMatchObject({ verdict: 'unknown' });
    const asked: string[] = [];
    const ntfs = volumeOf('D:\\PULSEFRAME-Tools\\app\\.data', { platform: 'win32', driveInfo: (l) => { asked.push(l); return 'NTFS|Fixed'; } });
    expect(ntfs).toMatchObject({ how: 'windows-driveinfo', fileSystem: 'NTFS', verdict: 'ok' });
    expect(asked).toEqual(['D']);
    expect(volumeOf('\\\\nas\\share\\data', { platform: 'win32', driveInfo: () => { throw new Error('must not be asked'); } })).toMatchObject({ how: 'unc', verdict: 'warn', reason: 'network' });
    expect(volumeOf('E:\\lib', { platform: 'win32', driveInfo: () => null })).toMatchObject({ verdict: 'unknown' });
  });
});

describe('REST: GET /api/v1/storage/data-folder and POST …/clean, the owner\'s own window', () => {
  it('owner only; the plan then the clean; a bad age is refused with the next step', async () => {
    const dataDir = tmp('pf-df-srv-');
    const s = await startServer({ port: 0, dataDir, libraryDir: null, backupDir: null });
    try {
      const agent = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
      const owner = { origin: s.url, connection: 'close', cookie: (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]! };
      fs.mkdirSync(s.store.outDir, { recursive: true });
      const f = path.join(s.store.outDir, 'job_x.mp4'); fs.writeFileSync(f, Buffer.alloc(1234)); age(f, 40 * DAY);
      expect((await fetch(`${s.url}/api/v1/storage/data-folder`, { headers: agent })).status).toBe(403);
      expect((await fetch(`${s.url}/api/v1/storage/data-folder/clean`, { method: 'POST', headers: { ...agent, 'content-type': 'application/json' }, body: JSON.stringify({ olderThanDays: 30, tmp: true, exports: true }) })).status).toBe(403);
      const rep: any = await (await fetch(`${s.url}/api/v1/storage/data-folder?olderThanDays=30`, { headers: owner })).json();
      expect(rep).toMatchObject({ path: dataDir, plan: { exports: { names: ['job_x.mp4'], bytes: 1234 } }, volume: { how: 'statfs' } });
      expect((await fetch(`${s.url}/api/v1/storage/data-folder?olderThanDays=-1`, { headers: owner })).status).toBe(400);
      const done: any = await (await fetch(`${s.url}/api/v1/storage/data-folder/clean`, { method: 'POST', headers: { ...owner, 'content-type': 'application/json' }, body: JSON.stringify({ olderThanDays: 30, tmp: true, exports: true }) })).json();
      expect(done.removed.exports).toEqual(['job_x.mp4']);
      expect(done.freedBytes).toBeGreaterThanOrEqual(1234);
      expect(fs.existsSync(f)).toBe(false);
    } finally { await s.close(); }
  });
});
