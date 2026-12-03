/**
 * The run folder of an engine run («מנועים», wave 8 engines W1; contract.ts RULES, verify C5, C6, C7, C9, C10).
 * `<enginesDir>/runs/<jobId>/` holds in/ out/ tmp/ home/ fonts/, script.<ext>, log.txt, progress.txt, pid.json; every path the engine
 * sees is relative to it (its cwd). Inputs are COPIED (never linked: a command that overwrites in/<name> must not touch the
 * content-addressed blob) after the room check; text inputs and the script come from the blobs stored at submit; a font input stages
 * its catalogue family's Hebrew AND Latin files (woff2, and the woff of the same face beside it for a FreeType without brotli: this
 * machine's libfreetype links libbrotlidec, so woff2 is read here; the laptop build is laptop row L4). Results go into the store by
 * hashing while they are COPIED into store.tmpDir when a rename across drives fails (EXDEV), then putBlob. Removal retries.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ENGINE_LIMITS, findFont, type Asset } from '@pulseframe/core';
import type { Config } from '../config.ts';
import type { Store } from '../store.ts';

export const RUN_SUBDIRS = ['in', 'out', 'tmp', 'home', 'fonts'] as const;
export const enginesRoot = (cfg: Pick<Config, 'dataDir' | 'enginesDir'>): string => cfg.enginesDir ?? path.join(cfg.dataDir, 'engines');
const ASCII_ID = /^[A-Za-z0-9_-]{1,64}$/;
export function runDirOf(root: string, jobId: string): string {
  if (!ASCII_ID.test(jobId)) throw new Error(`an engine job id is ASCII letters, digits, _ and - (got ${JSON.stringify(jobId)})`);
  return path.join(root, 'runs', jobId);
}
export const cacheDirOf = (root: string, engine: string): string => path.join(root, 'cache', engine.replace(/[^a-z0-9.-]/g, '_'));

/** Create the run folder and its sub-folders (and the engine's persistent cache). */
export function makeRunFolder(root: string, jobId: string, engine: string): { dir: string; cacheDir: string } {
  const dir = runDirOf(root, jobId);
  fs.mkdirSync(dir, { recursive: true });
  for (const s of RUN_SUBDIRS) fs.mkdirSync(path.join(dir, s), { recursive: true });
  const cacheDir = cacheDirOf(root, engine);
  fs.mkdirSync(cacheDir, { recursive: true });
  return { dir, cacheDir };
}
/** Whether two existing paths are on one device (a rename between them cannot fail with EXDEV). */
export function sameDevice(a: string, b: string): boolean {
  try { return fs.statSync(a).dev === fs.statSync(b).dev; } catch { return false; }
}

/** Remove a folder with retries (Windows releases handles late, C5), keeping the named files directly inside it. */
export function removeRunFolder(dir: string, keep: readonly string[] = []): void {
  const opts = { recursive: true, force: true, maxRetries: ENGINE_LIMITS.rmRetries, retryDelay: ENGINE_LIMITS.rmRetryDelayMs } as const;
  if (!keep.length) { fs.rmSync(dir, opts); return; }
  let names: string[];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const n of names) if (!keep.includes(n)) fs.rmSync(path.join(dir, n), opts);
}

const EXT_BY_MIME: Record<string, string> = {
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-matroska': 'mkv', 'audio/wav': 'wav', 'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/aac': 'aac', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
};
const EXT_BY_CONTAINER: Record<string, string> = { matroska: 'mkv', mpegts: 'ts', jpeg: 'jpg', mjpeg: 'jpg', image2: 'png' };
/** The extension an asset's staged copy gets (`in/<name>.<ext>`): from its type, else its container; FFmpeg reads the file by its contents. */
export function assetExt(a: Pick<Asset, 'mimeType' | 'container'>): string {
  const byMime = EXT_BY_MIME[a.mimeType];
  if (byMime) return byMime;
  const c = String(a.container ?? '').toLowerCase();
  const e = EXT_BY_CONTAINER[c] ?? c;
  return /^[a-z0-9]{1,8}$/.test(e) ? e : 'bin';
}

const webRequire = createRequire(path.resolve(import.meta.dirname, '../../../web/package.json'));
/** A catalogue family's Hebrew and Latin files of every weight (woff2 and woff), or null when the family or its package is not here. */
export function catalogueFontFiles(family: string): { file: string; path: string }[] | null {
  const f = findFont(family);
  if (!f) return null;
  let dir: string;
  try { dir = path.dirname(webRequire.resolve(`${f.package}/package.json`)); } catch { return null; }
  const out: { file: string; path: string }[] = [];
  for (const w of f.weights) for (const subset of ['hebrew', 'latin']) for (const ext of ['woff2', 'woff']) {
    const file = `${f.slug}-${subset}-${w}-normal.${ext}`;
    const p = path.join(dir, 'files', file);
    if (fs.existsSync(p)) out.push({ file, path: p });
  }
  return out.length ? out.slice(0, 8) : null;
}

export async function sha256File(file: string): Promise<string> {
  const h = createHash('sha256');
  await pipeline(fs.createReadStream(file), h);
  return `sha256:${h.digest('hex')}`;
}
const tmpName = (store: Store) => { fs.mkdirSync(store.tmpDir, { recursive: true }); return path.join(store.tmpDir, `engine-${randomBytes(8).toString('hex')}`); };
/** Hash while copying (one read of the source). */
async function copyHashing(src: string, dest: string): Promise<{ sha256: string; bytes: number }> {
  const h = createHash('sha256'); let bytes = 0;
  const tap = new Transform({ transform(chunk: Buffer, _e, cb) { h.update(chunk); bytes += chunk.length; cb(null, chunk); } });
  await pipeline(fs.createReadStream(src), tap, fs.createWriteStream(dest, { mode: 0o600 }));
  return { sha256: `sha256:${h.digest('hex')}`, bytes };
}

/**
 * Put a file into the content-addressed store. `move`: rename it into store.tmpDir (the run folder is on the data folder's drive);
 * when the rename fails with EXDEV (another drive, C6) it is copied while hashing instead. Without `move` the source is kept (the log).
 * `rename` is injectable so the EXDEV path is unit-tested.
 */
export async function storeFileBlob(store: Store, src: string, mime: string, o: { move?: boolean; rename?: (a: string, b: string) => void } = {}): Promise<{ sha256: string; bytes: number }> {
  const tmp = tmpName(store);
  let r: { sha256: string; bytes: number };
  if (o.move) {
    try {
      (o.rename ?? fs.renameSync)(src, tmp);
      r = { sha256: await sha256File(tmp), bytes: fs.statSync(tmp).size };
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code !== 'EXDEV') { fs.rmSync(tmp, { force: true }); throw e; }
      r = await copyHashing(src, tmp);
      fs.rmSync(src, { force: true });
    }
  } else r = await copyHashing(src, tmp);
  store.putBlob(r.sha256, tmp, r.bytes, mime);
  return r;
}
/** Put bytes into the store (text inputs, the script, the argument template, stills). */
export function storeBytesBlob(store: Store, bytes: Buffer, mime: string): string {
  const hash = `sha256:${createHash('sha256').update(bytes).digest('hex')}`;
  if (!fs.existsSync(store.blobPath(hash))) {
    const tmp = tmpName(store);
    fs.writeFileSync(tmp, bytes, { mode: 0o600 });
    store.putBlob(hash, tmp, bytes.length, mime);
  }
  return hash;
}
