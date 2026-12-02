/**
 * The data folder row of Settings › storage (whole-system audit 2026-12-02, follow-up round, P2): the folder's path as the server
 * knows it, free space on its volume, the size of temp files and of finished exports, a plan of what a clean removes and the clean.
 *
 * What a clean may touch: entries directly inside <data>/tmp and <data>/out, nothing else. Never:
 * - a content blob (<data>/blobs holds every media file a project references; it is not read here at all);
 * - temp entries of a job that is still open (named by its id), the import queue's own prefixes (imp_, up_, src_, rec_: uploads,
 *   downloads that continue from a .part, takes being recorded) or anything younger than TMP_LIVE_MIN_AGE_MS (work of a request in
 *   flight that is not named by a job id) — the rule of tmpSweep.ts sweepStaleTmp, which this calls;
 * - an export whose job is still open (its file is named by its job id), or one younger than the chosen age;
 * - anything outside the data folder: entries are removed by name inside the two folders, symbolic links as links, never followed.
 *
 * The file-system warning (the volume is not a local NTFS/ext-type file system), and exactly how it is told:
 * - Linux: fs.statfsSync(dir).type, the kernel's magic number of the file system (classifyLinuxFs). FUSE mounts (ntfs-3g, sshfs…)
 *   all share one number, so a FUSE volume is "cannot tell".
 * - Windows: Node's statfs has no file-system type there, so System.IO.DriveInfo is asked for DriveFormat (NTFS, exFAT, FAT32,
 *   ReFS) and DriveType (Fixed, Removable, Network) through powershell.exe, run with execFile (no shell) and an argument built only
 *   from one validated drive letter A–Z (windowsDriveLetter): no part of the folder's path reaches the command. A \\server\share
 *   folder is a network folder without asking. Not told: a folder of a mapped network drive that Windows reports as Fixed, a
 *   USB disk formatted NTFS (reported Fixed or Removable, file system fine), virtual disks and junctions inside the path (the drive
 *   of the path's first letter is the one asked about).
 * - elsewhere (macOS): not told ("cannot tell"); no warning is made up.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { freeDiskBytes } from './storage.ts';
import { entryBytes, sweepStaleTmp } from './tmpSweep.ts';
import type { Store } from './store.ts';

export const TMP_LIVE_MIN_AGE_MS = 6 * 3600_000;
const DAY_MS = 24 * 3600_000;

export type VolumeVerdict = 'ok' | 'warn' | 'unknown';
export type VolumeReason = 'no_journal' | 'network' | 'memory' | 'removable';
export interface VolumeInfo { how: 'statfs' | 'windows-driveinfo' | 'unc' | 'none'; fileSystem: string | null; verdict: VolumeVerdict; reason?: VolumeReason }

const LINUX: Record<number, { fileSystem: string; verdict: VolumeVerdict; reason?: VolumeReason }> = {
  0xef53: { fileSystem: 'ext2/3/4', verdict: 'ok' },
  0x7366746e: { fileSystem: 'NTFS', verdict: 'ok' }, // ntfs3
  0x5346544e: { fileSystem: 'NTFS', verdict: 'ok' }, // ntfs (old driver)
  0x9123683e: { fileSystem: 'btrfs', verdict: 'ok' },
  0x58465342: { fileSystem: 'XFS', verdict: 'ok' },
  0xf2f52010: { fileSystem: 'F2FS', verdict: 'ok' },
  0x2fc12fc1: { fileSystem: 'ZFS', verdict: 'ok' },
  0x794c7630: { fileSystem: 'overlay', verdict: 'ok' },
  0x2011bab0: { fileSystem: 'exFAT', verdict: 'warn', reason: 'no_journal' },
  0x4d44: { fileSystem: 'FAT', verdict: 'warn', reason: 'no_journal' },
  0x6969: { fileSystem: 'NFS', verdict: 'warn', reason: 'network' },
  0x517b: { fileSystem: 'SMB', verdict: 'warn', reason: 'network' },
  0xff534d42: { fileSystem: 'CIFS', verdict: 'warn', reason: 'network' },
  0xfe534d42: { fileSystem: 'SMB2', verdict: 'warn', reason: 'network' },
  0x01021994: { fileSystem: 'tmpfs', verdict: 'warn', reason: 'memory' },
  0x65735546: { fileSystem: 'FUSE', verdict: 'unknown' },
};
export function classifyLinuxFs(type: number): { fileSystem: string | null; verdict: VolumeVerdict; reason?: VolumeReason } {
  return LINUX[type >>> 0] ?? { fileSystem: null, verdict: 'unknown' };
}

/** The drive letter of a Windows path (D:\…, d:/…), upper case, or null (a \\server\share path, a relative path). */
export function windowsDriveLetter(p: string): string | null {
  const m = /^(?:\\\\\?\\)?([A-Za-z]):[\\/]/.exec(p);
  return m ? m[1]!.toUpperCase() : null;
}
/** System.IO.DriveInfo's answer `DriveFormat|DriveType` in words. */
export function parseDriveInfo(text: string): { fileSystem: string | null; verdict: VolumeVerdict; reason?: VolumeReason } {
  const m = /^\s*([A-Za-z0-9]+)\|([A-Za-z]+)\s*$/.exec(text);
  if (!m) return { fileSystem: null, verdict: 'unknown' };
  const fileSystem = m[1]!, type = m[2]!.toLowerCase();
  if (type === 'network') return { fileSystem, verdict: 'warn', reason: 'network' };
  if (type === 'ram') return { fileSystem, verdict: 'warn', reason: 'memory' };
  if (/^(ntfs|refs)$/i.test(fileSystem)) return { fileSystem, verdict: 'ok' };
  if (/^(exfat|fat|fat32|vfat)$/i.test(fileSystem)) return { fileSystem, verdict: 'warn', reason: 'no_journal' };
  return { fileSystem, verdict: 'unknown' };
}

/** What kind of volume holds `dir`. `driveInfo` answers for a Windows drive letter (readDriveInfo's cache in the server). */
export function volumeOf(dir: string, o: { platform?: NodeJS.Platform; driveInfo?: (letter: string) => string | null; statfsType?: (dir: string) => number | null } = {}): VolumeInfo {
  const platform = o.platform ?? process.platform;
  if (platform === 'win32') {
    if (/^\\\\(?!\?\\)/.test(dir)) return { how: 'unc', fileSystem: null, verdict: 'warn', reason: 'network' };
    const letter = windowsDriveLetter(dir);
    const text = letter ? o.driveInfo?.(letter) ?? null : null;
    if (!text) return { how: 'none', fileSystem: null, verdict: 'unknown' };
    return { how: 'windows-driveinfo', ...parseDriveInfo(text) };
  }
  if (platform === 'linux') {
    const type = (o.statfsType ?? ((d) => { try { return Number(fs.statfsSync(d).type); } catch { return null; } }))(dir);
    if (type === null) return { how: 'none', fileSystem: null, verdict: 'unknown' };
    return { how: 'statfs', ...classifyLinuxFs(type) };
  }
  return { how: 'none', fileSystem: null, verdict: 'unknown' };
}

const driveCache = new Map<string, { at: number; text: string | null }>();
/** Ask Windows about one drive letter (cached ten minutes). Only a letter A–Z is ever part of the command; anything else answers null. */
export function readDriveInfo(letter: string): Promise<string | null> {
  if (!/^[A-Z]$/.test(letter) || process.platform !== 'win32') return Promise.resolve(null);
  const hit = driveCache.get(letter);
  if (hit && Date.now() - hit.at < 600_000) return Promise.resolve(hit.text);
  const script = `$d = [System.IO.DriveInfo]::new('${letter}:\\'); "$($d.DriveFormat)|$($d.DriveType)"`;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 8000, windowsHide: true, encoding: 'utf8' }, (err, stdout) => {
      const text = err ? null : String(stdout).trim() || null;
      driveCache.set(letter, { at: Date.now(), text });
      resolve(text);
    });
  });
}

const openJobIds = (store: Store) => (store.db.prepare("SELECT id FROM jobs WHERE status IN ('queued','running','cancel-requested')").all() as { id: string }[]).map((r) => r.id);
/** Finished exports in <data>/out older than `olderThanMs`, never one whose job is open. */
function exportPlan(store: Store, olderThanMs: number, now: number, open: readonly string[]) {
  const names: string[] = [];
  let bytes = 0, files = 0, total = 0;
  let list: string[] = [];
  try { list = fs.readdirSync(store.outDir); } catch { /* no exports yet */ }
  for (const name of list) {
    const file = path.join(store.outDir, name);
    let st: fs.Stats;
    try { st = fs.lstatSync(file); } catch { continue; }
    const size = st.isDirectory() ? entryBytes(file) : st.size;
    files++; total += size;
    if (now - st.mtimeMs < olderThanMs || open.some((id) => name.includes(id))) continue;
    names.push(name); bytes += size;
  }
  return { files, total, plan: { names: names.sort(), bytes } };
}

export interface DataFolderReport {
  path: string; freeBytes: number | null; volume: VolumeInfo;
  tmp: { bytes: number }; exports: { files: number; bytes: number };
  plan: { olderThanDays: number; tmpMinAgeMs: number; tmp: { names: string[]; bytes: number }; exports: { names: string[]; bytes: number } };
}
export function dataFolderReport(store: Store, o: { olderThanDays: number; now?: number; volume?: VolumeInfo }): DataFolderReport {
  const now = o.now ?? Date.now();
  const open = openJobIds(store);
  const tmpPlan = sweepStaleTmp(store.tmpDir, open, now, TMP_LIVE_MIN_AGE_MS, true);
  const ex = exportPlan(store, o.olderThanDays * DAY_MS, now, open);
  return {
    path: store.dataDir, freeBytes: freeDiskBytes(store.dataDir), volume: o.volume ?? volumeOf(store.dataDir),
    tmp: { bytes: entryBytes(store.tmpDir) }, exports: { files: ex.files, bytes: ex.total },
    plan: { olderThanDays: o.olderThanDays, tmpMinAgeMs: TMP_LIVE_MIN_AGE_MS, tmp: { names: tmpPlan.removed.sort(), bytes: tmpPlan.bytes }, exports: ex.plan },
  };
}

/** Remove what dataFolderReport plans (the same rules, read again now). Returns what was removed and freed, and the free space after. */
export function cleanDataFolder(store: Store, o: { olderThanDays: number; tmp: boolean; exports: boolean; now?: number }) {
  const now = o.now ?? Date.now();
  const open = openJobIds(store);
  const removed = { tmp: [] as string[], exports: [] as string[] };
  let freed = 0;
  if (o.tmp) { const r = sweepStaleTmp(store.tmpDir, open, now, TMP_LIVE_MIN_AGE_MS); removed.tmp = r.removed.sort(); freed += r.bytes; }
  if (o.exports) {
    const root = path.resolve(store.outDir) + path.sep;
    for (const name of exportPlan(store, o.olderThanDays * DAY_MS, now, open).plan.names) {
      const file = path.join(store.outDir, name);
      if (!path.resolve(file).startsWith(root)) continue;
      const size = entryBytes(file);
      try { fs.rmSync(file, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); removed.exports.push(name); freed += size; } catch { /* busy (Windows: held by a player or a scan): left */ }
    }
  }
  return { removed, freedBytes: freed, freeBytes: freeDiskBytes(store.dataDir) };
}
