// W1 folders (verify C6; enginesContracts.test.ts todo row "W1 folders"): the run folder, the EXDEV-safe store, removal keeping the log,
// the catalogue font files (Hebrew and Latin).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Store } from '../store.ts';
import { assetExt, catalogueFontFiles, enginesRoot, makeRunFolder, removeRunFolder, runDirOf, storeBytesBlob, storeFileBlob } from './folders.ts';

let dir: string; let store: Store;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-folders-')); store = new Store(dir, 0); });
afterAll(() => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
const sha = (b: Buffer | string) => `sha256:${createHash('sha256').update(b).digest('hex')}`;

describe('run folders', () => {
  it('lives at <enginesDir>/runs/<jobId> with in out tmp home fonts; job ids are ASCII', () => {
    const root = enginesRoot({ dataDir: dir });
    expect(root).toBe(path.join(dir, 'engines'));
    expect(enginesRoot({ dataDir: dir, enginesDir: '/elsewhere' })).toBe('/elsewhere');
    const f = makeRunFolder(root, 'job_abc', 'ffmpeg');
    expect(f.dir).toBe(path.join(root, 'runs', 'job_abc'));
    expect(fs.readdirSync(f.dir).sort()).toEqual(['fonts', 'home', 'in', 'out', 'tmp']);
    expect(f.cacheDir).toBe(path.join(root, 'cache', 'ffmpeg'));
    expect(() => runDirOf(root, '../x')).toThrow(/ASCII/);
    expect(() => runDirOf(root, 'עבודה')).toThrow(/ASCII/);
  });
  it('removal keeps only the named files (the log until it is stored), and removes everything after', () => {
    const f = makeRunFolder(enginesRoot({ dataDir: dir }), 'job_rm', 'ffmpeg');
    fs.writeFileSync(path.join(f.dir, 'log.txt'), 'log');
    fs.writeFileSync(path.join(f.dir, 'in', 'big.mp4'), 'x');
    removeRunFolder(f.dir, ['log.txt']);
    expect(fs.readdirSync(f.dir)).toEqual(['log.txt']);
    removeRunFolder(f.dir);
    expect(fs.existsSync(f.dir)).toBe(false);
  });
});

describe('storing outputs (C6)', () => {
  it('a rename that fails with EXDEV (another drive) is replaced by a copy while hashing; the blob is right and the source is gone', async () => {
    const src = path.join(dir, 'out-exdev.bin');
    const bytes = Buffer.from('engine output on another drive');
    fs.writeFileSync(src, bytes);
    let tried = 0;
    const rename = () => { tried++; throw Object.assign(new Error('cross-device link not permitted'), { code: 'EXDEV' }); };
    const r = await storeFileBlob(store, src, 'application/octet-stream', { move: true, rename });
    expect(tried).toBe(1);
    expect(r).toEqual({ sha256: sha(bytes), bytes: bytes.length });
    expect(fs.readFileSync(store.blobPath(r.sha256))).toEqual(bytes);
    expect(fs.existsSync(src)).toBe(false);
    expect(fs.readdirSync(store.tmpDir).filter((n) => n.startsWith('engine-'))).toEqual([]);
  });
  it('another rename error is not swallowed; a plain rename moves the file; without move the source stays (the log)', async () => {
    const a = path.join(dir, 'a.bin'); fs.writeFileSync(a, 'a');
    await expect(storeFileBlob(store, a, 'x', { move: true, rename: () => { throw Object.assign(new Error('denied'), { code: 'EACCES' }); } })).rejects.toThrow(/denied/);
    expect(fs.existsSync(a)).toBe(true);
    const r = await storeFileBlob(store, a, 'x', { move: true });
    expect(r.sha256).toBe(sha('a'));
    expect(fs.existsSync(a)).toBe(false);
    const log = path.join(dir, 'log.txt'); fs.writeFileSync(log, 'kept');
    await storeFileBlob(store, log, 'text/plain');
    expect(fs.readFileSync(log, 'utf8')).toBe('kept');
    expect(storeBytesBlob(store, Buffer.from('kept'), 'text/plain')).toBe(sha('kept'));
  });
});

describe('inputs', () => {
  it('a staged copy gets the extension of its type, else its container', () => {
    expect(assetExt({ mimeType: 'video/mp4', container: 'mov' })).toBe('mp4');
    expect(assetExt({ mimeType: 'image/jpeg', container: 'jpeg' })).toBe('jpg');
    expect(assetExt({ mimeType: 'application/octet-stream', container: 'matroska' })).toBe('mkv');
    expect(assetExt({ mimeType: 'application/octet-stream', container: 'a,b' })).toBe('bin');
  });
  it('a font input stages the family\'s Hebrew AND Latin files (woff2, with the woff beside it); an unknown family is null', () => {
    const files = catalogueFontFiles('Heebo')!;
    expect(files.map((f) => f.file)).toEqual([
      'heebo-hebrew-400-normal.woff2', 'heebo-hebrew-400-normal.woff', 'heebo-latin-400-normal.woff2', 'heebo-latin-400-normal.woff',
      'heebo-hebrew-700-normal.woff2', 'heebo-hebrew-700-normal.woff', 'heebo-latin-700-normal.woff2', 'heebo-latin-700-normal.woff',
    ]);
    for (const f of files) expect(fs.existsSync(f.path)).toBe(true);
    expect(catalogueFontFiles('Comic Sans')).toBeNull();
  });
});
