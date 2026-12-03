/**
 * Moving and replacing files the way Windows needs (whole-system audit 2026-12-02, Windows readiness). On Linux a rename in one
 * file system always succeeds or fails for good; on the owner's Windows laptop it also fails for a moment:
 *  - EPERM / EACCES / EBUSY while a virus scanner, the search indexer or a thumbnail reader holds the fresh file or the target
 *    open (MoveFileEx refuses to replace an open file) — retried with short waits;
 *  - EXDEV when the source is on another drive (the library on E:, the data folder on D:) — copied beside the target under a
 *    temporary name, its size checked, then renamed into place and the source removed.
 * A copy gets the time of NOW as its modification time: Windows' CopyFile keeps the source's time, and the storage clean-up
 * judges a stored file's age by it (storage.ts GRACE_MS), so an old time would make a just-stored file look abandoned.
 * `moveIo` is a module object so unit tests can inject refusals (fsMove.test.ts); production never changes it.
 */
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const moveIo = {
  rename: (a: string, b: string): void => fs.renameSync(a, b),
  copy: (a: string, b: string): void => fs.copyFileSync(a, b),
  /** waits used between retries, in milliseconds (about 1.5 s in all) */
  waits: [25, 50, 100, 200, 400, 700] as readonly number[],
  sleep: (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); },
};

const codeOf = (e: unknown) => String((e as NodeJS.ErrnoException | null)?.code ?? '');
/** The refusals a Windows rename gives for a moment while another program holds one of the files. */
export const isTransientRename = (e: unknown) => ['EPERM', 'EACCES', 'EBUSY'].includes(codeOf(e));

/** rename, retried on the transient refusals; any other error (and the last refusal) is thrown. */
export function renameRetrySync(from: string, to: string): void {
  for (let i = 0; ; i++) {
    try { moveIo.rename(from, to); return; } catch (e) {
      if (!isTransientRename(e) || i >= moveIo.waits.length) throw e;
      moveIo.sleep(moveIo.waits[i]!);
    }
  }
}

/** Copy `from` next to `to` under a temporary name, check its size, give it the time of now, rename it into place. */
function copyIntoPlace(from: string, to: string): void {
  const size = fs.statSync(from).size;
  const part = path.join(path.dirname(to), `.${path.basename(to)}.${randomBytes(4).toString('hex')}.part`);
  try {
    moveIo.copy(from, part);
    if (fs.statSync(part).size !== size) throw new Error(`short copy of ${path.basename(to)}`);
    const t = new Date();
    try { fs.utimesSync(part, t, t); } catch { /* a file system without times: the copy stands */ }
    renameRetrySync(part, to);
  } catch (e) { fs.rmSync(part, { force: true }); throw e; }
}

/**
 * Move a file to `to` (same drive: a rename, retried; another drive: copy, check, rename, then the source is removed). Returns how.
 * The source is removed only once the target is complete.
 */
export function moveFileSync(from: string, to: string): 'renamed' | 'copied' {
  try { renameRetrySync(from, to); return 'renamed'; } catch (e) {
    if (codeOf(e) !== 'EXDEV') throw e;
  }
  copyIntoPlace(from, to);
  try { fs.rmSync(from, { force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* the target is complete; a leftover temp file is the clean-up's */ }
  return 'copied';
}

/**
 * Put a finished temporary file over `final` (settings files: tmp + rename). Retried on the transient refusals; when the target
 * stays held open, or the temp file is on another drive, the bytes are copied into place instead (never a half file at `final`).
 */
export function replaceFileSync(tmp: string, final: string): void {
  try { renameRetrySync(tmp, final); return; } catch (e) {
    if (!isTransientRename(e) && codeOf(e) !== 'EXDEV') throw e;
  }
  const size = fs.statSync(tmp).size;
  moveIo.copy(tmp, final); // CopyFile replaces the target's contents in one call; the size is checked after
  if (fs.statSync(final).size !== size) throw new Error(`short copy of ${path.basename(final)}`);
  fs.rmSync(tmp, { force: true });
}
