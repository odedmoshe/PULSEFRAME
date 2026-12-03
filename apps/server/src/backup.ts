/**
 * Backup of a data directory that is safe while the server is running.
 * The database is copied with SQLite's online backup (a consistent snapshot, including writes still in the WAL);
 * media and finished exports are immutable files, copied if missing or different in size. Scratch files are skipped.
 * Restore = start a server with PF_DATA_DIR pointing at the copy (or copy it back while the server is stopped).
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { replaceFileSync } from './fsMove.ts';
import { SESSION_TABLE } from './auth.ts';
import path from 'node:path';
import { OWN_TEMPLATE_STORE, SKILLS_FILE, SKILLS_UNREADABLE_FILE, UNDERSTAND_SETTINGS_FILE } from '@pulseframe/core';
import { CONNECTORS_FILE } from './connectors/keys.ts';
import { GENERATE_FILE } from './generate/contract.ts';
import { GENERATE_PRICES_FILE } from './generate/prices.ts';

/** The owner's own templates file (apps/server/src/ownTemplates.ts OWN_TEMPLATES_FILE; core OWN_TEMPLATE_STORE.file). */
const OWN_TEMPLATES_FILE = OWN_TEMPLATE_STORE.file;
/** The owner's rows of the agent's model table (agent/keys.ts AGENT_OWNER_MODELS_FILE; agentKeys.test.ts keeps them equal). */
export const AGENT_OWNER_MODELS_FILE = 'agent-models.json';

/**
 * Files of the data directory a backup never holds: the assistant's key and its config (assistant/contract.ts ASSISTANT_KEY_FILE,
 * ASSISTANT_CONFIG_FILE); the library folder setting and the library's derived index (library/contract.ts LIBRARY_CONFIG_FILE,
 * LIBRARY_INDEX_FILE): after a restore the state is «הספרייה לא מוגדרת»; the owner's review-booth answers (booth/contract.ts
 * OWNER_REVIEW_FILE: machine state of this computer, never carried to another); the in-editor agent's folder (agent/contract.ts
 * AGENT_DIR: provider keys, provider settings and the owner's model rows; wave 8 autonomy decision 3), a DIRECTORY, removed recursively;
 * the backup folder setting itself (BACKUP_SETTINGS_FILE: a path on this computer and the last run's state, never carried to another); the outside services' keys (connectors/keys.ts CONNECTORS_DIR: the Pixabay key, Openverse's client, Wikimedia's contact line; wave 8
 * sources C1), a DIRECTORY too; the publish track's upload sessions (`publish/<jobId>.session`, 0600: a YouTube session address is
 * a credential for that one upload; wave 8 publish pre-pass), a DIRECTORY.
 */
export const NEVER_BACKED_UP = ['backup.json', 'assistant.key', 'assistant.json', 'library.json', 'library-index.sqlite', 'owner-review.json', 'agent', 'connectors', 'engines', 'publish'] as const;
export interface BackupResult { dest: string; /** Projects in the verified database copy. */ projects: number; databaseBytes: number; filesCopied: number; /** Newly copied media files whose content hash was checked against their name. */ filesVerified: number; filesSkipped: number; bytesCopied: number }

/**
 * Put a finished `.part` file in its place. A rename is tried first (the same folder, so the same drive), but a backup folder on
 * another drive, a network share or a disk watched by a virus scanner may refuse it: then the file is copied over and its size
 * checked before the part is removed. Never the only way: a failed rename is not a failed backup.
 */
function finalizeFile(part: string, final: string) {
  try { fs.renameSync(part, final); return; } catch { /* fall through to copy and verify */ }
  const size = fs.statSync(part).size;
  fs.copyFileSync(part, final);
  if (fs.statSync(final).size !== size) { fs.rmSync(final, { force: true }); throw new Error(`short copy of ${path.basename(final)}`); }
  fs.rmSync(part, { force: true });
}

const sha256File = (file: string) => new Promise<string>((resolve, reject) => {
  const h = createHash('sha256');
  fs.createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')));
});

/**
 * Copy what is missing or different in size, without blocking the server (asynchronous copy and hashing).
 * A stored media file is named by the SHA-256 of its content, so every newly copied one is hashed and must match its name:
 * a file damaged at the source or in transit fails the backup instead of being kept as a good copy.
 */
async function copyTree(src: string, dest: string, r: BackupResult, root = src) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const a = path.join(src, e.name), b = path.join(dest, e.name);
    if (e.isDirectory()) { await copyTree(a, b, r, root); continue; }
    if (!e.isFile()) continue;
    const size = fs.statSync(a).size;
    if (fs.existsSync(b) && fs.statSync(b).size === size) { r.filesSkipped++; continue; } // content-addressed / finished files do not change
    const part = `${b}.part`;
    await fs.promises.copyFile(a, part);
    try {
      if (fs.statSync(part).size !== size) throw new Error(`short copy of ${path.relative(root, a)}`);
      if (/^[0-9a-f]{64}$/.test(e.name)) {
        const got = await sha256File(part);
        if (got !== e.name) throw new Error(`${path.relative(root, a)} does not match its content hash (the file is damaged at the source or was damaged while copying)`);
        r.filesVerified++;
      }
    } catch (err) { fs.rmSync(part, { force: true }); throw err; }
    finalizeFile(part, b);
    r.filesCopied++; r.bytesCopied += size;
  }
}

/**
 * Whether `dest` is the data folder or inside it. Windows names are case-insensitive and take either slash: `d:\\APP\\.data\\bk`
 * is inside `D:\\app\\.data` there (a plain string test let it through; whole-system audit 2026-12-02). `p` = path.win32 in tests.
 */
export function destInsideData(src: string, dest: string, p: path.PlatformPath = path): boolean {
  const fold = (x: string) => (p === path.win32 ? p.resolve(x).toLowerCase() : p.resolve(x));
  const rel = p.relative(fold(src), fold(dest));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel));
}
/**
 * Opens a database of the BACKUP (never the live one) read-only and closes it again without leaving a trace: a read-only open of a
 * WAL-mode file makes SQLite create `-wal` and `-shm` beside it and leave them on close. Side files that were not there before are
 * removed after the close when the `-wal` is empty (nothing in it to lose). Before this (sweep 2, 2026-12-02) every snapshot carried
 * two side files, a dropped snapshot left its two behind for good, and "check a backup without changing it" added files to it.
 */
function openBackupDb(file: string): { db: Database.Database; done: () => void } {
  const had = SIDE_FILES.filter((x) => fs.existsSync(file + x));
  const done = () => dropSideFiles(file, had);
  let db: Database.Database;
  try { db = new Database(file, { readonly: true, fileMustExist: true }); } catch (e) { done(); throw e; }
  return { db, done: () => { db.close(); done(); } };
}
const SIDE_FILES = ['-wal', '-shm'] as const;
/** Removes SQLite's side files of a backup database not in use (except those listed in `keep`); a `-wal` with content is left, with its `-shm`. */
function dropSideFiles(file: string, keep: readonly string[] = []): void {
  const wal = `${file}-wal`;
  if (!keep.includes('-wal') && fs.existsSync(wal) && fs.statSync(wal).size > 0) return;
  for (const x of SIDE_FILES) if (!keep.includes(x)) fs.rmSync(file + x, { force: true });
}

export async function backupDataDir(src: string, dest: string): Promise<BackupResult> {
  const dbFile = path.join(src, 'pulseframe.sqlite');
  if (!fs.existsSync(dbFile)) throw new Error(`${src} is not a PULSEFRAME data directory (no pulseframe.sqlite)`);
  if (destInsideData(src, dest)) throw new Error('the backup destination must be outside the data directory');
  fs.mkdirSync(dest, { recursive: true, mode: 0o700 });
  const r: BackupResult = { dest: path.resolve(dest), projects: 0, databaseBytes: 0, filesCopied: 0, filesVerified: 0, filesSkipped: 0, bytesCopied: 0 };
  // 1. database first: everything it refers to already exists on disk, and files are never modified afterwards
  const out = path.join(dest, 'pulseframe.sqlite');
  for (const stale of [out, `${out}-wal`, `${out}-shm`]) fs.rmSync(stale, { force: true });
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try { await db.backup(out); } finally { db.close(); }
  // Browser sessions are machine state of this running editor, never carried by a backup (ADR-0002 amendment 2026-12-02): their rows
  // leave the copy before it is checked; a restore therefore asks for the owner link once.
  { const w = new Database(out, { fileMustExist: true }); try { if (w.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(SESSION_TABLE)) w.prepare(`DELETE FROM ${SESSION_TABLE}`).run(); w.pragma('wal_checkpoint(TRUNCATE)'); } finally { w.close(); } }
  r.databaseBytes = fs.statSync(out).size;
  // Read the copy back: a backup that cannot be opened or fails SQLite's own integrity check is reported as a failure, not kept as if good.
  const { db: copy, done: copyDone } = openBackupDb(out);
  try {
    const verdict = copy.pragma('integrity_check', { simple: true });
    if (verdict !== 'ok') throw new Error(`the database copy failed its integrity check: ${String(verdict).slice(0, 200)}`);
    r.projects = (copy.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n;
  } finally { copyDone(); }
  // 2. media (and their derivatives) and finished exports
  for (const d of ['blobs', 'out']) await copyTree(path.join(src, d), path.join(dest, d), r);
  // 3. credentials
  const tokens = path.join(src, 'tokens.json');
  if (fs.existsSync(tokens)) { fs.copyFileSync(tokens, path.join(dest, 'tokens.json')); fs.chmodSync(path.join(dest, 'tokens.json'), 0o600); }
  // 3b. the owner's templates saved from their films (wave 8 owntemplate, verifier C1): owner work, nothing private by construction
  //     (built by whitelist). Copied EVERY time (tmp + rename), never by copyTree's size test: the file is rewritten in place and
  //     may keep its length. A destination copy is removed when the source has none, so a restore never brings back deleted ones.
  const own = path.join(src, OWN_TEMPLATES_FILE), ownOut = path.join(dest, OWN_TEMPLATES_FILE);
  if (fs.existsSync(own)) {
    const part = `${ownOut}.part`;
    fs.copyFileSync(own, part);
    try { fs.chmodSync(part, 0o600); } catch { /* Windows */ }
    finalizeFile(part, ownOut);
  } else fs.rmSync(ownOut, { force: true });
  // 3c. the owner's rows of the agent's model table (wave 8 agent, lead's answer 5): the owner's edits, nothing secret; copied the
  //     same way. The keys and provider settings under agent/ are NOT copied (NEVER_BACKED_UP below).
  const models = path.join(src, AGENT_OWNER_MODELS_FILE), modelsOut = path.join(dest, AGENT_OWNER_MODELS_FILE);
  if (fs.existsSync(models)) { fs.copyFileSync(models, `${modelsOut}.part`); try { fs.chmodSync(`${modelsOut}.part`, 0o600); } catch { /* Windows */ } finalizeFile(`${modelsOut}.part`, modelsOut); } else fs.rmSync(modelsOut, { force: true });
  // 3d. the outside services' settings (wave 8 sources, D8: connectors/keys.ts CONNECTORS_FILE; the download limit, no secret): copied
  //     every time like 3b (rewritten in place); removed from the destination when the source has none. Its keys are never copied (4).
  const con = path.join(src, CONNECTORS_FILE), conOut = path.join(dest, CONNECTORS_FILE);
  if (fs.existsSync(con)) {
    const part = `${conOut}.part`;
    fs.copyFileSync(con, part);
    try { fs.chmodSync(part, 0o600); } catch { /* Windows */ }
    finalizeFile(part, conOut);
  } else fs.rmSync(conOut, { force: true });
  // 3e. the settings of «מה יש בקליפ» (wave 8 understand: core UNDERSTAND_SETTINGS_FILE; auto, density, the chosen describing model, no
  //     secret): copied every time like 3b; removed from the destination when the source has none. The notes are database rows (step 1).
  const und = path.join(src, UNDERSTAND_SETTINGS_FILE), undOut = path.join(dest, UNDERSTAND_SETTINGS_FILE);
  if (fs.existsSync(und)) {
    const part = `${undOut}.part`;
    fs.copyFileSync(und, part);
    try { fs.chmodSync(part, 0o600); } catch { /* Windows */ }
    finalizeFile(part, undOut);
  } else fs.rmSync(undOut, { force: true });
  // 3f. the saved skills «מיומנויות» (wave 8 skills, verify C9: core SKILLS_FILE; owner work, no words of a clip, no secret) and every
  //     unreadable store the server set aside (`skills.unreadable-<n>.json`, kept for the owner): copied every time like 3b; a
  //     destination copy whose source is gone is removed, so a restore never brings back a deleted skill.
  const skillNames = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => n === SKILLS_FILE || SKILLS_UNREADABLE_FILE.test(n)) : []);
  const skillSrc = new Set(skillNames(src));
  for (const n of skillNames(dest)) if (!skillSrc.has(n)) fs.rmSync(path.join(dest, n), { force: true });
  for (const n of skillSrc) {
    const out = path.join(dest, n), part = `${out}.part`;
    fs.copyFileSync(path.join(src, n), part);
    try { fs.chmodSync(part, 0o600); } catch { /* Windows */ }
    finalizeFile(part, out);
  }
  // 3g. the settings of «יצירה» (wave 8 generate): the owner's spending limits (generate/contract.ts GENERATE_FILE) and the owner's price
  //     rows (generate/prices.ts GENERATE_PRICES_FILE); no secret (the service key lives under connectors/, never copied). Copied every
  //     time like 3d; removed from the destination when the source has none.
  for (const name of [GENERATE_FILE, GENERATE_PRICES_FILE]) {
    const from = path.join(src, name), out = path.join(dest, name);
    if (fs.existsSync(from)) {
      const part = `${out}.part`;
      fs.copyFileSync(from, part);
      try { fs.chmodSync(part, 0o600); } catch { /* Windows */ }
      finalizeFile(part, out);
    } else fs.rmSync(out, { force: true });
  }
  // 4. never: the language assistant's key and config (ADR-0027, lead decision 9) — the owner enters them again after a restore.
  //    Nothing above copies them; a copy left in the destination by hand is removed so a backup never holds one.
  for (const name of NEVER_BACKED_UP) fs.rmSync(path.join(dest, name), { force: true, recursive: true }); // 'agent', 'connectors' and 'engines' are folders (C12; sources C1; engines: run folders, caches and the speech engine's install are machine state)
  return r;
}

export interface VerifyResult { dir: string; databases: { file: string; ok: boolean; projects: number | null; error?: string }[]; mediaChecked: number; mediaDamaged: string[]; mediaMissing: string[]; ok: boolean }

/**
 * Check an existing backup without changing it: every database in it (the current one and each dated snapshot) must open and
 * pass SQLite's integrity check; every stored media file must match the content hash it is named by; and every media file the
 * current database refers to must be present. This re-reads all media, so it takes as long as hashing the whole backup.
 */
export async function verifyBackup(dir: string): Promise<VerifyResult> {
  const main = path.join(dir, 'pulseframe.sqlite');
  if (!fs.existsSync(main)) throw new Error(`${dir} is not a PULSEFRAME backup (no pulseframe.sqlite)`);
  const r: VerifyResult = { dir: path.resolve(dir), databases: [], mediaChecked: 0, mediaDamaged: [], mediaMissing: [], ok: false };
  const referenced = new Set<string>();
  for (const file of [main, ...listSnapshots(dir).map((n) => path.join(dir, 'snapshots', n))]) {
    const rel = path.relative(dir, file);
    try {
      const { db, done } = openBackupDb(file);
      try {
        const verdict = db.pragma('integrity_check', { simple: true });
        if (verdict !== 'ok') throw new Error(`integrity check: ${String(verdict).slice(0, 160)}`);
        const projects = (db.prepare('SELECT COUNT(*) AS n FROM projects').get() as { n: number }).n;
        if (file === main) for (const row of db.prepare('SELECT hash FROM blobs').all() as { hash: string }[]) referenced.add(row.hash.replace(/^sha256:/, ''));
        r.databases.push({ file: rel, ok: true, projects });
      } finally { done(); }
    } catch (e) { r.databases.push({ file: rel, ok: false, projects: null, error: String(e instanceof Error ? e.message : e).slice(0, 200) }); }
  }
  const blobs = path.join(dir, 'blobs');
  const present = new Set<string>();
  if (fs.existsSync(blobs))
    for (const e of fs.readdirSync(blobs, { withFileTypes: true })) {
      if (!e.isFile() || !/^[0-9a-f]{64}$/.test(e.name)) continue;
      present.add(e.name);
      r.mediaChecked++;
      if ((await sha256File(path.join(blobs, e.name))) !== e.name) r.mediaDamaged.push(e.name);
    }
  for (const h of referenced) if (!present.has(h)) r.mediaMissing.push(h);
  r.ok = r.databases.every((d) => d.ok) && r.mediaDamaged.length === 0 && r.mediaMissing.length === 0;
  return r;
}

export interface PruneResult { dir: string; kept: number; unreferenced: { files: number; bytes: number }; removed: boolean }

/**
 * Media in a backup that no database in it knows about any more (not the current one, not any retained snapshot): files left
 * behind after storage clean-up on the live installation and after old snapshots were dropped. Reports them; removes them only
 * with `apply`. A file is kept if ANY database in the backup lists it, so every retained snapshot stays restorable.
 * Refuses to act when a database in the backup cannot be read (it could not tell what that database needs).
 */
export function pruneBackup(dir: string, apply = false): PruneResult {
  const main = path.join(dir, 'pulseframe.sqlite');
  if (!fs.existsSync(main)) throw new Error(`${dir} is not a PULSEFRAME backup (no pulseframe.sqlite)`);
  const needed = new Set<string>();
  for (const file of [main, ...listSnapshots(dir).map((n) => path.join(dir, 'snapshots', n))]) {
    let opened: ReturnType<typeof openBackupDb>;
    try { opened = openBackupDb(file); } catch (e) { throw new Error(`${path.relative(dir, file)} cannot be opened, so nothing was removed: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`); }
    try { for (const row of opened.db.prepare('SELECT hash FROM blobs').all() as { hash: string }[]) needed.add(row.hash.replace(/^sha256:/, '')); }
    catch (e) { throw new Error(`${path.relative(dir, file)} cannot be read, so nothing was removed: ${String(e instanceof Error ? e.message : e).slice(0, 160)}`); }
    finally { opened.done(); }
  }
  const blobs = path.join(dir, 'blobs');
  const r: PruneResult = { dir: path.resolve(dir), kept: 0, unreferenced: { files: 0, bytes: 0 }, removed: false };
  if (!fs.existsSync(blobs)) return r;
  const extra: string[] = [];
  for (const e of fs.readdirSync(blobs, { withFileTypes: true })) {
    if (!e.isFile() || !/^[0-9a-f]{64}$/.test(e.name)) continue;
    if (needed.has(e.name)) { r.kept++; continue; }
    r.unreferenced.files++; r.unreferenced.bytes += fs.statSync(path.join(blobs, e.name)).size;
    extra.push(e.name);
  }
  if (apply) { for (const n of extra) fs.rmSync(path.join(blobs, n), { force: true }); r.removed = true; }
  return r;
}

/** Name of a dated database snapshot; sorts by time. */
const snapName = (at: number) => `pulseframe-${new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')}.sqlite`;
const SNAP_RE = /^pulseframe-\d{8}T\d{6}Z\.sqlite$/;
export const listSnapshots = (dest: string): string[] => {
  const d = path.join(dest, 'snapshots');
  return fs.existsSync(d) ? fs.readdirSync(d).filter((n) => SNAP_RE.test(n)).sort() : [];
};

/**
 * A backup with history: the destination is a restorable data directory (as `backupDataDir` leaves it) plus
 * `snapshots/pulseframe-<UTC time>.sqlite`, one database per run, of which the newest `keep` are retained.
 * Media and exports in the destination are never deleted by this, so every retained snapshot finds its files.
 * To go back to an older state: stop the server and copy that snapshot over `pulseframe.sqlite` in the copy.
 */
export async function backupWithHistory(src: string, dest: string, keep: number, now = Date.now()): Promise<BackupResult & { snapshot: string; snapshots: string[]; removed: string[] }> {
  const r = await backupDataDir(src, dest);
  const dir = path.join(dest, 'snapshots');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const snapshot = snapName(now);
  const part = path.join(dir, `${snapshot}.part`), final = path.join(dir, snapshot);
  fs.copyFileSync(path.join(dest, 'pulseframe.sqlite'), part);
  finalizeFile(part, final);
  // Copy, then verify: the snapshot must open and pass SQLite's integrity check BEFORE any older one is removed. A damaged new
  // snapshot is deleted and the run fails, so the older ones (the only good copies) stay.
  try {
    const { db, done } = openBackupDb(final);
    try {
      const verdict = db.pragma('integrity_check', { simple: true });
      if (verdict !== 'ok') throw new Error(`the new snapshot failed its integrity check: ${String(verdict).slice(0, 200)}`);
      db.prepare('SELECT COUNT(*) AS n FROM projects').get();
    } finally { done(); }
  } catch (e) { fs.rmSync(final, { force: true }); for (const x of SIDE_FILES) fs.rmSync(final + x, { force: true }); throw e; }
  const all = listSnapshots(dest);
  const removed = all.slice(0, Math.max(0, all.length - Math.max(1, Math.floor(keep))));
  for (const n of removed) for (const f of [n, ...SIDE_FILES.map((x) => n + x)]) fs.rmSync(path.join(dir, f), { force: true });
  return { ...r, snapshot, snapshots: listSnapshots(dest), removed };
}

export const BACKUP_SETTINGS_FILE = 'backup.json';
export const BACKUP_SCHEDULES = ['off', 'daily', 'weekly'] as const;
export type BackupSchedule = (typeof BACKUP_SCHEDULES)[number];
export const SCHEDULE_HOURS: Record<BackupSchedule, number> = { off: 0, daily: 24, weekly: 168 };
export const DEFAULT_BACKUP_KEEP = 7;
/** Why a run failed, as a code the editor puts in words (the raw message is kept beside it for the log). */
export type BackupErrorCode = 'folder_missing' | 'no_space' | 'no_permission' | 'damaged' | 'other';
export function backupErrorCode(e: unknown): BackupErrorCode {
  const code = (e as { code?: string } | null)?.code ?? '';
  const msg = e instanceof Error ? e.message : String(e);
  if (['ENOENT', 'ENOTDIR', 'EEXIST', 'ENODEV', 'ENXIO', 'EIO', 'ENETUNREACH', 'EHOSTDOWN', 'ENAMETOOLONG'].includes(code)) return 'folder_missing';
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'no_space';
  if (['EACCES', 'EPERM', 'EROFS'].includes(code)) return 'no_permission';
  if (/integrity|content hash|short copy/.test(msg)) return 'damaged';
  return 'other';
}

/** What the owner chose in Settings (<dataDir>/backup.json, 0600) and what the last run left: never backed up, a machine's own state. */
export interface BackupStored { dir?: string | null; schedule?: BackupSchedule; keep?: number; last?: { at: number; ok: boolean; error: string | null; errorCode: BackupErrorCode | null; okAt: number | null; bytes: number | null } }
export class BackupSettingsFile {
  readonly file: string;
  constructor(dataDir: string) { this.file = path.join(dataDir, BACKUP_SETTINGS_FILE); }
  read(): BackupStored {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8')) as BackupStored;
      const last = j.last && typeof j.last.at === 'number' ? { at: j.last.at, ok: j.last.ok === true, error: typeof j.last.error === 'string' ? j.last.error : null, errorCode: (j.last.errorCode as BackupErrorCode | null) ?? null, okAt: typeof j.last.okAt === 'number' ? j.last.okAt : null, bytes: typeof j.last.bytes === 'number' ? j.last.bytes : null } : undefined;
      return {
        ...(typeof j.dir === 'string' || j.dir === null ? { dir: j.dir } : {}),
        ...(BACKUP_SCHEDULES.includes(j.schedule as BackupSchedule) ? { schedule: j.schedule as BackupSchedule } : {}),
        ...(Number.isInteger(j.keep) && j.keep! >= 1 ? { keep: j.keep } : {}),
        ...(last ? { last } : {}),
      };
    } catch { return {}; }
  }
  write(v: BackupStored) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(v, null, 1)}\n`, { mode: 0o600 });
    replaceFileSync(tmp, this.file);
  }
  update(patch: Partial<BackupStored>) { const v = { ...this.read(), ...patch }; this.write(v); return v; }
}
/** The folder, schedule and keep-count in force: the owner's choice in Settings, else the environment's (PF_BACKUP_DIR, PF_BACKUP_EVERY_HOURS, PF_BACKUP_KEEP). */
export function effectiveBackup(stored: BackupStored, cfg: { backupDir: string | null; backupEveryHours: number; backupKeep: number }) {
  const dir = stored.dir === undefined ? cfg.backupDir : stored.dir ? path.resolve(stored.dir) : null;
  const everyHours = stored.schedule ? SCHEDULE_HOURS[stored.schedule] : cfg.backupEveryHours;
  const schedule: BackupSchedule | 'custom' = everyHours === 0 ? 'off' : everyHours === 24 ? 'daily' : everyHours === 168 ? 'weekly' : 'custom';
  return { dir, everyHours, schedule, keep: stored.keep ?? cfg.backupKeep, dirSource: (stored.dir === undefined ? (cfg.backupDir ? 'env' : 'none') : 'settings') as 'env' | 'settings' | 'none' };
}
const treeBytes = (d: string): number => { let n = 0; try { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); n += e.isDirectory() ? treeBytes(f) : e.isFile() ? fs.statSync(f).size : 0; } } catch { /* a folder that vanished counts as nothing */ } return n; };

export interface BackupStatus {
  enabled: boolean; everyHours: number; keep: number; lastAt: number | null; lastOk: boolean | null; lastError: string | null; nextAt: number | null; snapshots: number; running: boolean;
  /** The folder (null = none chosen), where that choice came from, and the schedule word. */
  dir: string | null; dirSource: 'env' | 'settings' | 'none'; schedule: BackupSchedule | 'custom';
  /** The last run that succeeded (time and size of the whole backup folder) and why the last run failed, as a code the editor puts in words. */
  lastOkAt: number | null; lastBytes: number | null; lastErrorCode: BackupErrorCode | null;
  /** A run is due or was asked for and is waiting for a running export to finish. */
  waiting: boolean;
}

export interface BackupSchedulerOptions { settings?: BackupSettingsFile; /** The configuration the settings file falls back to. */ cfg?: { backupDir: string | null; backupEveryHours: number; backupKeep: number }; /** True while an export runs: a backup waits (set by the server). */ isBusy?: () => boolean; /** How often a waiting backup looks again (default 15 s). */ pollMs?: number }

/** Runs `backupWithHistory` on an interval while the server is up. A failed run is recorded and retried at the next interval; it never stops the server and never blocks editing. */
export class BackupScheduler {
  private timer: NodeJS.Timeout | null = null;
  private current: Promise<void> | null = null;
  private last: { at: number; ok: boolean; error: string | null; errorCode: BackupErrorCode | null; okAt: number | null; bytes: number | null } | null = null;
  private nextAt: number | null = null;
  private waiting = false;
  private stopping = false;
  isBusy: () => boolean;
  private readonly settings: BackupSettingsFile | undefined;
  private readonly cfg: BackupSchedulerOptions['cfg'];
  private readonly pollMs: number;
  private dirSource: 'env' | 'settings' | 'none' = 'env';
  constructor(private src: string, private dest: string | null, private everyHours: number, private keep: number, private log: (m: string) => void = (m) => console.error(m), opts: BackupSchedulerOptions = {}) {
    this.isBusy = opts.isBusy ?? (() => false);
    this.settings = opts.settings; this.cfg = opts.cfg; this.pollMs = opts.pollMs ?? 15_000;
    this.checkDest(dest);
    const l = this.settings?.read().last;
    if (l) this.last = l;
    if (this.settings && this.cfg) this.dirSource = effectiveBackup(this.settings.read(), this.cfg).dirSource;
    else this.dirSource = dest ? 'env' : 'none';
  }
  private checkDest(dest: string | null) {
    if (!dest) return;
    if (destInsideData(this.src, dest)) throw new Error('PF_BACKUP_DIR must be outside the data directory');
  }
  get enabled() { return !!this.dest && this.everyHours > 0; }
  start() {
    if (!this.enabled || this.timer) return;
    const ms = this.everyHours * 3600_000;
    // the first run is due one interval after the newest existing snapshot (immediately if there is none or it is older)
    const newest = listSnapshots(this.dest!).at(-1);
    const m = newest?.match(/^pulseframe-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/);
    const newestAt = m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!) : 0;
    const schedule = (delay: number) => {
      this.nextAt = Date.now() + delay;
      this.timer = setTimeout(() => { void this.runNow().finally(() => { if (this.timer) schedule(ms); }); }, delay);
      this.timer.unref();
    };
    schedule(Math.min(ms, Math.max(1000, newestAt + ms - Date.now())));
  }
  /** The owner changed the folder, the schedule or the number kept in Settings: stored, and in force at once (the timer restarts). */
  configure(patch: { dir?: string | null; schedule?: BackupSchedule; keep?: number }) {
    if (!this.settings || !this.cfg) throw new Error('backup settings are not available on this server');
    if (patch.dir) this.checkDest(patch.dir);
    const prev = this.settings.read();
    const next: BackupStored = { ...prev, ...(patch.dir !== undefined ? { dir: patch.dir ? path.resolve(patch.dir) : null } : {}), ...(patch.schedule ? { schedule: patch.schedule } : {}), ...(patch.keep ? { keep: patch.keep } : {}) };
    // choosing a folder with no schedule yet means «every day» (the default), never silently off
    if (patch.dir && !next.schedule && this.everyHours === 0 && !this.dest) next.schedule = 'daily';
    this.settings.write(next);
    const eff = effectiveBackup(next, this.cfg);
    if (this.timer) clearTimeout(this.timer);
    this.timer = null; this.nextAt = null;
    this.dest = eff.dir; this.everyHours = eff.everyHours; this.keep = eff.keep; this.dirSource = eff.dirSource;
    this.start();
  }
  private async idle() {
    while (this.isBusy() && !this.stopping) { this.waiting = true; await new Promise((r) => setTimeout(r, this.pollMs)); }
    this.waiting = false;
  }
  /** Run a backup now (also used by the timer). Concurrent calls share one run. A running export is waited for first. */
  runNow(): Promise<void> {
    if (!this.dest) return Promise.reject(new Error('no backup folder is chosen'));
    const dest = this.dest;
    this.current ??= (async () => {
      await this.idle();
      if (this.stopping) return; // the server is closing: a waiting backup is dropped, not started
      try {
        await backupWithHistory(this.src, dest, this.keep);
        const at = Date.now();
        this.last = { at, ok: true, error: null, errorCode: null, okAt: at, bytes: treeBytes(dest) };
      } catch (e) {
        const error = String(e instanceof Error ? e.message : e);
        this.last = { at: Date.now(), ok: false, error, errorCode: backupErrorCode(e), okAt: this.last?.okAt ?? null, bytes: this.last?.bytes ?? null };
        this.log(`[backup] failed: ${error}`);
      }
      try { this.settings?.update({ last: this.last! }); } catch { /* the state file is a convenience; the run's result stands */ }
    })().finally(() => { this.current = null; this.waiting = false; });
    return this.current;
  }
  status(): BackupStatus {
    // the time and size of the last good backup survive a restart in backup.json; a folder written by an older run still shows its newest snapshot
    const snaps = this.dest ? listSnapshots(this.dest) : [];
    return {
      enabled: this.enabled, everyHours: this.everyHours, keep: this.keep, lastAt: this.last?.at ?? null, lastOk: this.last?.ok ?? null, lastError: this.last?.error ?? null, nextAt: this.timer ? this.nextAt : null, snapshots: snaps.length, running: !!this.current,
      dir: this.dest, dirSource: this.dest ? this.dirSource : 'none', schedule: this.everyHours === 0 ? 'off' : this.everyHours === 24 ? 'daily' : this.everyHours === 168 ? 'weekly' : 'custom',
      lastOkAt: this.last?.okAt ?? null, lastBytes: this.last?.bytes ?? null, lastErrorCode: this.last?.ok === false ? this.last.errorCode : null, waiting: this.waiting,
    };
  }
  async stop() { this.stopping = true; if (this.timer) clearTimeout(this.timer); this.timer = null; await this.current; }
}
