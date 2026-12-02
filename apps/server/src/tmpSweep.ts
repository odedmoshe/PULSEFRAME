/**
 * Start-up sweep of <dataDir>/tmp (whole-system audit 2026-12-02). Work files are removed by the code that made them when it
 * finishes; a process that is killed instead (a crash, the out-of-memory killer, a Windows console closed while an export ran)
 * leaves them, and only the import queue's prefixes were swept at start (importQueue.ts recover: imp_, up_, src_, rec_). Export
 * work folders (mix.wav, segments), frame folders, sound and picture temp files then stayed for ever, gigabytes at a time.
 *
 * Removed at start: an entry older than `maxAgeMs` (default a day) whose name holds no id of a job that is still open, and that
 * is not one of the import queue's own prefixes (it keeps the .part files of downloads and takes that continue). A busy file
 * (Windows: still held by an antivirus scan) is left for the next start; nothing here stops start-up.
 */
import fs from 'node:fs';
import path from 'node:path';

export const TMP_SWEEP_MAX_AGE_MS = 24 * 3600_000;
const OWNED = /^(imp|up|src|rec)_/;

/**
 * `dryRun` (Settings › storage, data folder row): nothing is removed; `removed` lists what would be. `bytes` is the size of what was
 * (or would be) removed, symbolic links counted as links and never followed.
 */
export function sweepStaleTmp(tmpDir: string, openJobIds: readonly string[], now = Date.now(), maxAgeMs = TMP_SWEEP_MAX_AGE_MS, dryRun = false): { removed: string[]; kept: number; bytes: number } {
  const removed: string[] = [];
  let kept = 0, bytes = 0;
  let names: string[];
  try { names = fs.readdirSync(tmpDir); } catch { return { removed, kept, bytes }; }
  for (const name of names) {
    const file = path.join(tmpDir, name);
    let age: number;
    try { age = now - fs.lstatSync(file).mtimeMs; } catch { continue; }
    if (OWNED.test(name) || age < maxAgeMs || openJobIds.some((id) => id && name.includes(id))) { kept++; continue; }
    const size = entryBytes(file);
    if (dryRun) { removed.push(name); bytes += size; continue; }
    try { fs.rmSync(file, { recursive: true, force: true, maxRetries: 2, retryDelay: 100 }); removed.push(name); bytes += size; } catch { kept++; /* busy: next start */ }
  }
  return { removed, kept, bytes };
}
/** Bytes of a file or folder, without following symbolic links (a link counts as its own size). */
export function entryBytes(file: string): number {
  let st: fs.Stats;
  try { st = fs.lstatSync(file); } catch { return 0; }
  if (!st.isDirectory()) return st.size;
  let n = 0;
  try { for (const e of fs.readdirSync(file)) n += entryBytes(path.join(file, e)); } catch { /* unreadable: counted as far as it was read */ }
  return n;
}
