/**
 * Windows file moves (whole-system audit 2026-12-02): a rename refused for a moment (EPERM/EBUSY: a virus scanner holds the fresh
 * file), a rename across drives (EXDEV: library on E:, data folder on D:), and Store.putBlob going through both. The refusals are
 * injected through moveIo (labelled test seam); nothing here runs on Windows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveFileSync, moveIo, replaceFileSync } from './fsMove.ts';
import { Store } from './store.ts';

const real = { ...moveIo };
const realFsRename = fs.renameSync;
/** stands in for the operating system's rename in the putBlob tests (restored after each test) */
let fsRename: typeof fs.renameSync = realFsRename;
beforeEach(() => { fsRename = realFsRename; (fs as { renameSync: typeof fs.renameSync }).renameSync = (a, b) => fsRename(a, b); });
afterEach(() => { (fs as { renameSync: typeof fs.renameSync }).renameSync = realFsRename; });
const dirs: string[] = [];
const tmpdir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-move-')); dirs.push(d); return d; };
const err = (code: string) => Object.assign(new Error(code), { code });
/** rename refused with `code` the first `times` calls (then the real rename) */
const refuse = (code: string, times = Infinity) => { let n = 0; moveIo.rename = (a, b) => { if (n++ < times) throw err(code); real.rename(a, b); }; };
beforeEach(() => { moveIo.sleep = () => {}; });
afterEach(() => { Object.assign(moveIo, real); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('moveFileSync / replaceFileSync', () => {
  it('retries a rename refused for a moment (EBUSY, EPERM) and then renames', () => {
    const d = tmpdir(); fs.writeFileSync(path.join(d, 'a'), 'x');
    refuse('EBUSY', 3);
    expect(moveFileSync(path.join(d, 'a'), path.join(d, 'b'))).toBe('renamed');
    expect(fs.readFileSync(path.join(d, 'b'), 'utf8')).toBe('x');
    expect(fs.existsSync(path.join(d, 'a'))).toBe(false);
  });
  it('copies across drives (EXDEV): the target is whole, its time is now, the source is gone, no part file is left', () => {
    const d = tmpdir(); const src = path.join(d, 'src'); fs.writeFileSync(src, Buffer.alloc(70_000, 7));
    const old = new Date('2001-01-01T00:00:00Z'); fs.utimesSync(src, old, old);
    let first = true; moveIo.rename = (a, b) => { if (first) { first = false; throw err('EXDEV'); } real.rename(a, b); };
    const dest = path.join(d, 'out', 'dest'); fs.mkdirSync(path.dirname(dest));
    expect(moveFileSync(src, dest)).toBe('copied');
    expect(fs.statSync(dest).size).toBe(70_000);
    expect(Date.now() - fs.statSync(dest).mtimeMs).toBeLessThan(60_000);
    expect(fs.existsSync(src)).toBe(false);
    expect(fs.readdirSync(path.dirname(dest))).toEqual(['dest']);
  });
  it('an error that is not a moment\'s refusal is thrown at once', () => {
    const d = tmpdir(); fs.writeFileSync(path.join(d, 'a'), 'x');
    let calls = 0; moveIo.rename = () => { calls++; throw err('ENOENT'); };
    expect(() => moveFileSync(path.join(d, 'a'), path.join(d, 'b'))).toThrow('ENOENT');
    expect(calls).toBe(1);
  });
  it('replaceFileSync copies over a target held open for longer than the retries (EPERM every time)', () => {
    const d = tmpdir(); fs.writeFileSync(path.join(d, 'final.json'), '{"old":1}'); fs.writeFileSync(path.join(d, 'final.json.tmp'), '{"new":22}');
    refuse('EPERM');
    replaceFileSync(path.join(d, 'final.json.tmp'), path.join(d, 'final.json'));
    expect(fs.readFileSync(path.join(d, 'final.json'), 'utf8')).toBe('{"new":22}');
    expect(fs.existsSync(path.join(d, 'final.json.tmp'))).toBe(false);
  });
});

describe('Store.putBlob on Windows file systems', () => {
  const hash = `sha256:${'b'.repeat(64)}`;
  it('stores a temp file from another drive (rename fails EXDEV)', () => {
    const d = tmpdir(); const s = new Store(path.join(d, 'data'));
    try {
      const tmp = path.join(d, 'elsewhere.bin'); fs.writeFileSync(tmp, 'media');
      // the operating system refuses (fs.renameSync itself, as Windows would), not only the seam
      let first = true;
      fsRename = (a, b) => { if (first) { first = false; throw err('EXDEV'); } realFsRename(a, b); };
      s.putBlob(hash, tmp, 5, 'video/mp4');
      expect(fs.readFileSync(s.blobPath(hash), 'utf8')).toBe('media');
      expect(fs.existsSync(tmp)).toBe(false);
    } finally { s.close(); }
  });
  it('a rename refused because a twin of the same content just landed keeps the stored file and drops the temp file', () => {
    const d = tmpdir(); const s = new Store(path.join(d, 'data'));
    try {
      const tmp = path.join(s.tmpDir, 'twin.bin'); fs.writeFileSync(tmp, 'media');
      // the twin arrives between the existence check and the rename; Windows then refuses the replace (EPERM: open for reading)
      let twin = false;
      fsRename = (_a, b) => { if (!twin) { twin = true; fs.writeFileSync(b, 'media'); } throw err('EPERM'); };
      s.putBlob(hash, tmp, 5, 'video/mp4');
      expect(fs.readFileSync(s.blobPath(hash), 'utf8')).toBe('media');
      expect(fs.existsSync(tmp)).toBe(false);
    } finally { s.close(); }
  });
});
