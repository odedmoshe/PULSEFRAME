/**
 * The file store of «מיומנויות» (wave 8 skills; skills-verify C8/C9; core skillContract.ts STORE). BUILDER W2.
 * `<dataDir>/skills.json` (core SKILLS_FILE, SkillsFileSchema): `{version: 1, skills: [entry…]}` in insertion order, no timestamps
 * (byte-stable backups, as own templates). Keys are ids, never names (exFAT is case-insensitive).
 *
 * - READ: every read parses the file and checks each entry with core readSkillEntry (cached by mtime, size and inode). An entry that
 *   fails is listed unavailable with its reason and never run.
 * - UNREADABLE FILE (C9: warn and continue, never a refusal): a file that is not JSON or not a skills file (empty after a power loss,
 *   truncated) is RENAMED to the first free `skills.unreadable-<n>.json` (kept; backup.ts step 3f copies it), and the store starts
 *   empty. Every set-aside file still in the data folder is named in the `store_set_aside` warning of list and save.
 * - WRITE: tmp file → fsync → rename; a rename refused by the system (EPERM / EACCES / EBUSY: a virus scanner on Windows) is retried,
 *   then the tmp file is copied over and its size compared (backup.ts finalizeFile's pattern); 0600 where the system has modes (chmod
 *   in try). Entries this build could not read (a future format, a broken entry) are written back AS THEY ARE, never dropped.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readSkillEntry, SKILL_LIMITS, SKILLS_FILE, SKILLS_UNREADABLE_FILE, SkillsFileSchema, skillsUnreadableFile } from '@pulseframe/core';

export type SkillEntryRead = ReturnType<typeof readSkillEntry>;
export interface StoredSkill { index: number; raw: unknown; read: SkillEntryRead; /** the entry's id, or a stand-in for an entry whose id cannot be read */ id: string }
export interface SkillsRead { entries: StoredSkill[]; /** set-aside files in the data folder (oldest first), named in store_set_aside */ setAside: string[] }

export const skillsPath = (dataDir: string): string => path.join(dataDir, SKILLS_FILE);
/** The id listed for an entry whose own id cannot be read (it is never written back under this id). */
export const unreadableEntryId = (index: number): string => `skl_unreadable${index + 1}`;

/** The file-system calls the writer makes; a test replaces them (labelled) to make a rename fail. */
export const skillsIo = {
  rename: (a: string, b: string): void => fs.renameSync(a, b),
  copy: (a: string, b: string): void => fs.copyFileSync(a, b),
  /** milliseconds to wait between rename tries */
  retryWaitMs: 50,
  renameTries: 3,
};

const cache = new Map<string, { mtimeMs: number; size: number; ino: number; entries: StoredSkill[] }>();
const sleep = (ms: number) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** The set-aside files of the data folder, by number. */
export function setAsideFiles(dataDir: string): string[] {
  let names: string[];
  try { names = fs.readdirSync(dataDir); } catch { return []; }
  const n = (f: string) => Number(/(\d+)/.exec(f)?.[1] ?? 0);
  return names.filter((f) => SKILLS_UNREADABLE_FILE.test(f)).sort((a, b) => n(a) - n(b));
}
function setAside(dataDir: string, file: string): string {
  for (let n = 1; n < 1_000_000; n++) {
    const name = skillsUnreadableFile(n);
    const dest = path.join(dataDir, name);
    if (fs.existsSync(dest)) continue;
    finalize(file, dest);
    return name;
  }
  throw new Error('no free name to set the unreadable skills file aside');
}

/** The raw entries of the file, or null when there is no file. Throws `Unreadable` when the file is not a skills file. */
class Unreadable extends Error {}
function rawFile(file: string): unknown[] | null {
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
  let json: unknown;
  try { json = JSON.parse(text); } catch { throw new Unreadable(); }
  const parsed = SkillsFileSchema.safeParse(json);
  if (!parsed.success) throw new Unreadable();
  return parsed.data.skills;
}

/** Every stored entry, usable or not, in insertion order (an unreadable file is set aside first). */
export function readSkills(dataDir: string): SkillsRead {
  const file = skillsPath(dataDir);
  let st: fs.Stats | null = null;
  try { st = fs.statSync(file); } catch { cache.delete(file); }
  if (st) {
    const hit = cache.get(file);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size && hit.ino === st.ino) return { entries: hit.entries, setAside: setAsideFiles(dataDir) };
  }
  let raws: unknown[] = [];
  try { raws = rawFile(file) ?? []; } catch (e) {
    if (!(e instanceof Unreadable)) throw e;
    cache.delete(file);
    setAside(dataDir, file);
    return { entries: [], setAside: setAsideFiles(dataDir) };
  }
  const entries = raws.map((raw, index): StoredSkill => {
    const read = readSkillEntry(raw);
    return { index, raw, read, id: read.ok ? read.def.id : (read.id ?? unreadableEntryId(index)) };
  });
  if (st) { const now = fs.statSync(file); cache.set(file, { mtimeMs: now.mtimeMs, size: now.size, ino: now.ino, entries }); }
  return { entries, setAside: setAsideFiles(dataDir) };
}

/** The usable entries (the ones that count against SKILL_LIMITS.saved). */
export const usableCount = (r: SkillsRead): number => r.entries.filter((e) => e.read.ok).length;
/** Room for one more entry: below SKILL_LIMITS.saved usable entries, and below the file's own entry cap. */
export const hasRoom = (r: SkillsRead): boolean => usableCount(r) < SKILL_LIMITS.saved && r.entries.length < SKILL_LIMITS.saved * 2;

/** rename, retried on the refusals a scanner causes; then copy and compare sizes (backup.ts finalizeFile). */
function finalize(part: string, final: string): void {
  let last: unknown = null;
  for (let i = 0; i < skillsIo.renameTries; i++) {
    try { skillsIo.rename(part, final); return; } catch (e) {
      last = e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY') throw e;
      if (i < skillsIo.renameTries - 1) sleep(skillsIo.retryWaitMs);
    }
  }
  void last;
  const size = fs.statSync(part).size;
  skillsIo.copy(part, final);
  if (fs.statSync(final).size !== size) throw new Error(`short copy of ${path.basename(final)}`);
  fs.rmSync(part, { force: true });
}

/** Write the entries as given (raw entries this build could not read included): tmp, fsync, rename (retry, then copy), 0600. */
export function writeSkills(dataDir: string, raws: readonly unknown[]): void {
  const file = skillsPath(dataDir), tmp = `${file}.tmp`;
  fs.mkdirSync(dataDir, { recursive: true });
  const body = SkillsFileSchema.parse({ version: 1, skills: [...raws] });
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, `${JSON.stringify(body)}\n`); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  try { finalize(tmp, file); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
  try { fs.chmodSync(file, 0o600); } catch { /* no file modes (Windows, exFAT) */ }
  try { const d = fs.openSync(dataDir, 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch { /* a folder cannot be synced on every system */ }
  cache.delete(file);
}
