/**
 * «פרסום» W1: the folder destination (verify C17a, D7). Create-only: a NEW folder per publish (core cleanFolderName, a non-recursive
 * mkdir, ' (2)', ' (3)' … on a clash), every file opened with flag 'wx' (never overwrite), streamed with sha256, then each copy is
 * read back and its size and sha256 compared with the original before the publish counts as done. Failures are the facts of the
 * destination (core PUBLISH_JOB_FAILURES): folder_missing, folder_not_writable, folder_disk_full (the partial folder removed),
 * copy_mismatch. The result names the new folder and the files, never an absolute path.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { cleanFolderName } from '@pulseframe/core';
import { PublishJobError } from './contract.ts';

/** How many clash suffixes are tried before the folder counts as not writable (a fact of that folder: thousands of same-day twins). */
export const FOLDER_CLASH_TRIES = 999;

export interface FolderSource { path: string; bytes: number }
export interface FolderCopyInput {
  /** the destination folder as stored in connectors.json (absolute; checked when it was set) */ parent: string;
  title: string;
  /** YYYY-MM-DD (local date of the machine) */ date: string;
  film: FolderSource;
  thumbnail: FolderSource | null;
  description: string;
  signal: AbortSignal;
  /** called once the new folder exists (the job records its name so a restart removes a half-written one) */ onFolder(name: string): void;
  /** bytes copied so far of the total */ onProgress(bytes: number, total: number): void;
}
export interface FolderCopyResult { folderName: string; files: { name: string; bytes: number; sha256: string }[] }

/** The local date of the machine as YYYY-MM-DD. */
export const localDate = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** The file names a publish writes inside its folder (the same names recovery removes). */
export function folderFileNames(title: string, date: string, filmPath: string, thumbPath: string | null): { film: string; thumbnail: string | null; description: string } {
  const base = cleanFolderName(title, date).slice(0, -(date.length + 1));
  return { film: `${base}${path.extname(filmPath)}`, thumbnail: thumbPath ? `${base}.thumbnail${path.extname(thumbPath)}` : null, description: `${base}.description.txt` };
}

const codeOf = (e: unknown): string => String((e as NodeJS.ErrnoException)?.code ?? '');
/** A file-system error of the destination as the job failure it is (or the error itself when it is something else). */
export function folderFailure(e: unknown): unknown {
  if (e instanceof PublishJobError) return e;
  const c = codeOf(e);
  if (c === 'ENOENT' || c === 'ENOTDIR') return new PublishJobError('folderMissing');
  if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return new PublishJobError('folderNotWritable');
  if (c === 'ENOSPC' || c === 'EDQUOT') return new PublishJobError('diskFull');
  return e;
}

/** mkdir (non-recursive) the cleaned name, then ' (2)', ' (3)' … on EEXIST. */
export function makeNewFolder(parent: string, name: string): string {
  for (let i = 1; i <= FOLDER_CLASH_TRIES; i++) {
    const n = i === 1 ? name : `${name} (${i})`;
    try { fs.mkdirSync(path.join(parent, n)); return n; } catch (e) { if (codeOf(e) !== 'EEXIST') throw folderFailure(e); }
  }
  throw new PublishJobError('folderNotWritable');
}

/**
 * Remove a folder this job made: only the files it writes (by name), then the folder itself non-recursively. A file someone else put
 * there keeps the folder (rmdir fails ENOTEMPTY and it stays). Never throws.
 */
export function removeHalfFolder(parent: string, folderName: string, names: readonly (string | null)[]): void {
  const dir = path.join(parent, path.basename(folderName));
  if (path.basename(folderName) !== folderName || folderName === '' || folderName === '.' || folderName === '..') return;
  for (const n of names) if (n) { try { fs.rmSync(path.join(dir, path.basename(n)), { force: true }); } catch { /* kept */ } }
  try { fs.rmdirSync(dir); } catch { /* not empty or gone: kept as it is */ }
}

const sha256Of = async (file: string, signal: AbortSignal): Promise<{ bytes: number; sha256: string }> => {
  const h = createHash('sha256');
  let bytes = 0;
  await pipeline(fs.createReadStream(file), new Transform({ transform(chunk: Buffer, _e, cb) { h.update(chunk); bytes += chunk.length; cb(); } }), { signal });
  return { bytes, sha256: h.digest('hex') };
};

/** Copy src → dest ('wx'), hashing on the way; then read the copy back and compare its size and sha256 with the original's. */
async function copyOne(src: string, srcBytes: number, dest: string, name: string, signal: AbortSignal, onBytes: (n: number) => void): Promise<{ bytes: number; sha256: string }> {
  const h = createHash('sha256');
  let bytes = 0;
  let input: fs.ReadStream;
  try { input = fs.createReadStream(src); await new Promise<void>((res, rej) => { input.once('open', () => res()); input.once('error', rej); }); }
  catch (e) { if (codeOf(e) === 'ENOENT') throw new PublishJobError('exportFileGone'); throw e; }
  const hasher = new Transform({ transform(chunk: Buffer, _e, cb) { h.update(chunk); bytes += chunk.length; onBytes(chunk.length); cb(null, chunk); } });
  await pipeline(input, hasher, fs.createWriteStream(dest, { flags: 'wx' }), { signal });
  const sha256 = h.digest('hex');
  const back = await sha256Of(dest, signal);
  if (bytes !== srcBytes || back.bytes !== bytes || back.sha256 !== sha256) throw new PublishJobError('copyMismatch', [name], { name, bytes: back.bytes, expectedBytes: srcBytes });
  return { bytes, sha256 };
}

/** Write the description file ('wx') and check it the same way. */
async function writeText(dest: string, name: string, text: string, signal: AbortSignal): Promise<{ bytes: number; sha256: string }> {
  const buf = Buffer.from(text, 'utf8');
  fs.writeFileSync(dest, buf, { flag: 'wx' });
  const want = createHash('sha256').update(buf).digest('hex');
  const back = await sha256Of(dest, signal);
  if (back.bytes !== buf.length || back.sha256 !== want) throw new PublishJobError('copyMismatch', [name], { name, bytes: back.bytes, expectedBytes: buf.length });
  return { bytes: buf.length, sha256: want };
}

/** The folder publish. Throws PublishJobError (or an AbortError when the signal fires); a partial folder is removed on any failure. */
export async function copyToFolder(input: FolderCopyInput): Promise<FolderCopyResult> {
  const { parent, title, date, film, thumbnail, description, signal } = input;
  try { if (!fs.statSync(parent).isDirectory()) throw new PublishJobError('folderMissing'); } catch (e) { throw folderFailure(e); }
  const names = folderFileNames(title, date, film.path, thumbnail?.path ?? null);
  const folderName = makeNewFolder(parent, cleanFolderName(title, date));
  input.onFolder(folderName);
  const dir = path.join(parent, folderName);
  const total = film.bytes + (thumbnail?.bytes ?? 0);
  let done = 0;
  const tick = (n: number) => { done += n; input.onProgress(done, total); };
  const files: FolderCopyResult['files'] = [];
  try {
    files.push({ name: names.film, ...(await copyOne(film.path, film.bytes, path.join(dir, names.film), names.film, signal, tick)) });
    if (thumbnail && names.thumbnail) files.push({ name: names.thumbnail, ...(await copyOne(thumbnail.path, thumbnail.bytes, path.join(dir, names.thumbnail), names.thumbnail, signal, tick)) });
    files.push({ name: names.description, ...(await writeText(path.join(dir, names.description), names.description, description, signal)) });
  } catch (e) {
    removeHalfFolder(parent, folderName, [names.film, names.thumbnail, names.description]);
    throw folderFailure(e);
  }
  return { folderName, files };
}
