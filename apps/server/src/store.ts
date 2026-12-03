/**
 * Authoritative project store (SPEC §6): transactional SQLite, append-only op log,
 * materialized document and a transactional outbox, all written in ONE database transaction.
 * better-sqlite3 is synchronous, so commits for a project are naturally serialized in this process.
 */
import Database from 'better-sqlite3';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { analysisEntityId, applyTransaction, canonical, createProject, diffEntities, entityMap, migrateProject, OpError, referencedIds, sameEntity, transcriptEntityId, type EntityChange, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { moveFileSync } from './fsMove.ts';
import { scrubDeep, scrubPaths } from './pathScrub.ts';
import { docForReader } from './peoplePrivacy.ts';
import { privacyChanged } from './privacyPurge.ts';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details: Record<string, unknown> = {}, public hint?: string) {
    super(message);
  }
  /** The wire form, with absolute paths of this machine replaced (pathScrub.ts): tool text in `message` and `details.tail` holds them. */
  toJSON() {
    return { error: scrubDeep({ code: this.code, message: this.message, details: this.details, hint: this.hint }) };
  }
}

export interface CommitRequest {
  projectId: string;
  ops: OpCall[];
  actor: string;
  label?: string;
  expectedRevision?: number;
  idempotencyKey?: string;
  requestId?: string;
  allowInternal?: boolean;
  dryRun?: boolean;
  /**
   * Revision the caller last saw. Unlike expectedRevision this allows the project to have moved on:
   * the edit is accepted if no entity it reads or changes was modified after baseRevision (semantic rebase).
   */
  baseRevision?: number;
  /** Extra entity ids the caller's intent depends on (beyond those named in op arguments). */
  dependsOn?: string[];
  /** Authorization hook: sees the exact entity diff before anything is written; throw ApiError to refuse. */
  guard?: (ctx: { changes: EntityChange[]; before: ProjectDocument; after: ProjectDocument }) => void;
  /**
   * 'undo' and 'redo' are set only by Store.undo/redo. 'background' (ADR-0023) is a result nobody typed: the import queue's
   * file that finished importing while its owner kept editing, and an automatic analysis of a file (understand/job.ts,
   * actor server:understand). Store.undo's default target skips it (kind IN ('edit','redo')) and it does not abandon a redo
   * (only a later 'edit' does), so Ctrl+Z still undoes the person's own last edit; it is reversed by transaction id, or by
   * removing the file from the library. A record of a file (its analysis or transcript) written ONLY by background commits
   * follows that file when an undo takes the file away (Store.backgroundDependents), so it never refuses that undo.
   */
  kind?: 'edit' | 'undo' | 'redo' | 'background';
  undoes?: string;
}
export interface CommitResult {
  transactionId: string | null;
  revision: number;
  committed: boolean;
  replayed: boolean;
  affectedIds: string[];
  summary: string;
  results: { op: string; summary: string; affectedIds: string[]; output?: Record<string, unknown> }[];
  warnings: string[];
  kind?: 'edit' | 'undo' | 'redo' | 'background';
  undoes?: string;
  rebasedFrom?: number;
}
export interface RevisionEvent { seq: number; projectId: string; revision: number; transactionId: string; actor: string; label: string | null; summary: string; affectedIds: string[]; at: string; kind?: string; /** Operation names, so clients can describe the change in their own language. */ ops?: string[];
  /** The transaction this one reverses (an undo or redo), else null. */ undoes?: string | null;
  /** The undo or redo that reversed this transaction, else null (ADR-0027: the bar previews the exact undo target). A live event is always null: the reversal's own event names it in `undoes`. */ undoneBy?: string | null }
export interface JobRow { id: string; projectId: string; type: string; actor: string; status: string; stage: string | null; attempt: number; input: any; output: any; error: any; createdAt: string; updatedAt: string }

/** The data of a live revision event with its changes ({id, after} per entity), as the event stream sends it; serialised once per event for every listener. */
const withChangesJson = new WeakMap<object, string>();
export function revisionWithChanges(e: RevisionEvent, changes: readonly EntityChange[]): string {
  let json = withChangesJson.get(e);
  if (json === undefined) { json = JSON.stringify({ ...e, changes: changes.map((c) => ({ id: c.id, after: c.after })) }); withChangesJson.set(e, json); }
  return json;
}
/**
 * An idempotency key for the FIRST durable edit commit made inside `fn` (wave 8 autonomy C8): the MCP tools that plan and then
 * commit (make_shorts, apply_template, apply_recipe and the recipes it dispatches to) run inside it, so their one commit records the
 * key without threading it through every planner. Commits that carry their own key, dry runs, undos, redos and background commits
 * never take it; a commit that changes nothing does not use it up. Callers check Store.findTransactionByKey BEFORE planning.
 */
const commitKeyScope = new AsyncLocalStorage<{ key: string; used: boolean }>();
export function withCommitKey<R>(key: string | undefined, fn: () => R): R { return key ? commitKeyScope.run({ key, used: false }, fn) : fn(); }
/** The most background commits a strict commit (expectedRevision) may be behind and still be checked against its plan (Store.sameAsPlanned). */
const STRICT_BACKGROUND_MAX = 64;
const id = (prefix: string, bytes = 8) => `${prefix}_${randomBytes(bytes).toString('base64url').replace(/[-_]/g, 'x')}`;
const now = () => new Date().toISOString();

export class Store {
  readonly db: Database.Database;
  readonly events = new EventEmitter();
  /**
   * Called synchronously from the commit path, after a commit that adds, changes or removes a privacy region (privacyPurge.ts),
   * with the project's revision after it. The server sets it to the render cache's purge (ADR-0024): privacy over speed.
   */
  onPrivacyChange: ((projectId: string, revision: number) => void) | null = null;
  private assetsGoneListeners: ((projectId: string, contentHashes: string[]) => void)[] = [];
  /**
   * Picture search (wave 7 search track; search/contract.ts): called synchronously after every durable commit (an operation, an undo,
   * a redo, a template) in which an asset entity disappeared or changed its content hash, with the content hashes that left this
   * project's document. A listener decides itself whether another current project still holds a hash (the search index keeps a
   * file's rows only while some project does). A listener that throws is logged and never fails the commit. Returns the remover.
   */
  addAssetsGoneListener(fn: (projectId: string, contentHashes: string[]) => void): () => void {
    this.assetsGoneListeners.push(fn);
    return () => { this.assetsGoneListeners = this.assetsGoneListeners.filter((x) => x !== fn); };
  }
  readonly blobDir: string;
  readonly outDir: string;
  readonly tmpDir: string;

  /**
   * @param maxStorageBytes Ceiling for everything in the data directory, in bytes (config `maxStorageBytes`; 0 = none). It lives
   * here, with the directory it limits, so that every path that adds files (uploads, imports, exports, generated pictures, sounds
   * and speech) reads the same number: a REST route and its MCP tool call the same function and cannot disagree (storage.ts).
   */
  constructor(public dataDir: string, public maxStorageBytes = 0) {
    for (const d of ['', 'blobs', 'out', 'tmp']) fs.mkdirSync(path.join(dataDir, d), { recursive: true, mode: 0o700 });
    this.blobDir = path.join(dataDir, 'blobs');
    this.outDir = path.join(dataDir, 'out');
    this.tmpDir = path.join(dataDir, 'tmp');
    this.db = new Database(path.join(dataDir, 'pulseframe.sqlite'));
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = FULL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, doc TEXT NOT NULL, initial_doc TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS transactions (
        project_id TEXT NOT NULL REFERENCES projects(id), revision INTEGER NOT NULL, id TEXT NOT NULL, actor TEXT NOT NULL, label TEXT,
        idempotency_key TEXT, request_id TEXT, id_seed TEXT NOT NULL, allow_internal INTEGER NOT NULL, ops TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY (project_id, revision));
      CREATE UNIQUE INDEX IF NOT EXISTS tx_idem ON transactions(project_id, actor, idempotency_key) WHERE idempotency_key IS NOT NULL;
      CREATE TABLE IF NOT EXISTS outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, published_at TEXT);
      CREATE TABLE IF NOT EXISTS blobs (hash TEXT PRIMARY KEY, size INTEGER NOT NULL, mime TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, type TEXT NOT NULL, actor TEXT NOT NULL, status TEXT NOT NULL, stage TEXT, attempt INTEGER NOT NULL DEFAULT 0,
        input TEXT NOT NULL, output TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS entity_versions (project_id TEXT NOT NULL, entity_id TEXT NOT NULL, revision INTEGER NOT NULL, deleted INTEGER NOT NULL, actor TEXT NOT NULL, PRIMARY KEY (project_id, entity_id));
    `);
    // Storage migrations (PRAGMA user_version). v1: undo metadata and per-transaction entity changes.
    const version = this.db.pragma('user_version', { simple: true }) as number;
    if (version < 1) {
      const cols = new Set((this.db.prepare("SELECT name FROM pragma_table_info('transactions')").all() as any[]).map((c) => c.name));
      for (const [name, ddl] of [['kind', "TEXT NOT NULL DEFAULT 'edit'"], ['undoes', 'TEXT'], ['undone_by', 'TEXT'], ['changes', "TEXT NOT NULL DEFAULT '[]'"]] as const)
        if (!cols.has(name)) this.db.exec(`ALTER TABLE transactions ADD COLUMN ${name} ${ddl}`);
      this.db.pragma('user_version = 1');
    }
  }

  // ---------- projects ----------
  createProject(opts: { name: string; width?: number; height?: number; frameRate?: { num: number; den: number }; formatPending?: boolean }): { doc: ProjectDocument; revision: number } {
    const doc = createProject({ id: id('prj'), ...opts });
    const json = JSON.stringify(doc);
    this.db.prepare('INSERT INTO projects (id, revision, doc, initial_doc, created_at, updated_at) VALUES (?, 0, ?, ?, ?, ?)').run(doc.id, json, json, now(), now());
    this.events.emit('projects', { projectId: doc.id, change: 'created' }); // the set of projects changed (not part of any project's history)
    return { doc, revision: 0 };
  }
  /** Create a project from an existing document (archive import). It gets a new id and starts its own history at revision 0. */
  importProject(source: ProjectDocument): { doc: ProjectDocument; revision: number } {
    const doc = { ...source, id: id('prj') };
    const json = JSON.stringify(doc);
    this.db.prepare('INSERT INTO projects (id, revision, doc, initial_doc, created_at, updated_at) VALUES (?, 0, ?, ?, ?, ?)').run(doc.id, json, json, now(), now());
    this.events.emit('projects', { projectId: doc.id, change: 'created' }); // the set of projects changed (not part of any project's history)
    return { doc, revision: 0 };
  }
  /**
   * A copy of a project under a new id: the document (and so every asset record) with a new name, its own history from revision 0.
   * No media is copied: files are content-addressed blobs shared by every project that names their hash (blobPath(hash)), and
   * derivatives are keyed by the same hash. The stored (whole) document is copied, so nothing is lost; the answer holds no document.
   */
  duplicateProject(projectId: string, name?: string): { doc: ProjectDocument; revision: number } {
    const { doc } = this.wholeProject(projectId);
    const suffix = ' — עותק';
    return this.importProject({ ...doc, name: (name ?? `${doc.name.slice(0, 80 - suffix.length)}${suffix}`).slice(0, 80) });
  }
  listProjects() {
    return (this.db.prepare('SELECT id, revision, doc, updated_at FROM projects ORDER BY updated_at DESC').all() as any[]).map((r) => ({ id: r.id, name: JSON.parse(r.doc).name as string, revision: r.revision as number, updatedAt: r.updated_at as string }));
  }
  /**
   * The project as the credential of the current request may read it (ADR-0021, people section; peoplePrivacy.ts): for a
   * credential without the people scope the document comes without birth dates, so nothing computed from it for that
   * credential (a summary, a frame, a preflight report) can hold one. Outside a request, and for the owner, the whole
   * document. NEVER write back what this returns: writes read wholeProject.
   */
  getProject(projectId: string): { doc: ProjectDocument; revision: number } {
    const p = this.wholeProject(projectId);
    return { doc: docForReader(p.doc), revision: p.revision };
  }
  /**
   * The stored document, whoever asks. For the store's own writes (commit, undo) and for the few checks that must see what a
   * film would be rendered from (peoplePrivacy.ts assertMayTakeRendered). Its document is never put into an answer.
   */
  wholeProject(projectId: string): { doc: ProjectDocument; revision: number } {
    const row = this.db.prepare('SELECT doc, revision FROM projects WHERE id = ?').get(projectId) as any;
    if (!row) throw new ApiError(404, 'project_not_found', `project ${projectId} not found`, { projectId }, 'Call list_projects.');
    return { doc: migrateProject(JSON.parse(row.doc)), revision: row.revision };
  }
  /** Rebuild any revision purely from the initial document and the op log (also the crash/replay check). Answers as getProject does: what the current request's credential may read. */
  replay(projectId: string, revision?: number): { doc: ProjectDocument; revision: number } {
    const row = this.db.prepare('SELECT initial_doc, revision FROM projects WHERE id = ?').get(projectId) as any;
    if (!row) throw new ApiError(404, 'project_not_found', `project ${projectId} not found`, { projectId });
    const target = revision ?? row.revision;
    if (!Number.isInteger(target) || target < 0 || target > row.revision) throw new ApiError(404, 'revision_not_found', `revision ${revision} does not exist (latest ${row.revision})`, { latest: row.revision });
    let doc = migrateProject(JSON.parse(row.initial_doc));
    const txs = this.db.prepare('SELECT ops, id_seed, actor, allow_internal FROM transactions WHERE project_id = ? AND revision <= ? ORDER BY revision').all(projectId, target) as any[];
    for (const t of txs) doc = applyTransaction(doc, JSON.parse(t.ops), { idSeed: t.id_seed, actor: t.actor, allowInternal: !!t.allow_internal }).doc;
    // Re-parse so key order is canonical (same normalisation as getProject) and the result is schema-checked.
    return { doc: docForReader(migrateProject(doc)), revision: target };
  }

  // ---------- commits ----------
  commit(req: CommitRequest): CommitResult {
    const scoped = !req.idempotencyKey && !req.dryRun && (req.kind ?? 'edit') === 'edit' ? commitKeyScope.getStore() : undefined;
    if (scoped && !scoped.used) req = { ...req, idempotencyKey: scoped.key };
    let live: { seq: number; changes: EntityChange[] } | null = null;
    const run = this.db.transaction((): CommitResult & { privacyChanged?: true } => {
      const { doc, revision } = this.wholeProject(req.projectId); // a write: the whole document, whoever commits
      if (req.idempotencyKey && !req.dryRun) {
        const prior = this.db.prepare('SELECT id, revision, ops, result FROM transactions WHERE project_id = ? AND actor = ? AND idempotency_key = ?').get(req.projectId, req.actor, req.idempotencyKey) as any;
        if (prior) {
          if (canonical(JSON.parse(prior.ops)) !== canonical(req.ops)) throw new ApiError(409, 'idempotency_key_reused', 'idempotencyKey was already used with different operations', { transactionId: prior.id });
          return { ...JSON.parse(prior.result), transactionId: prior.id, revision: prior.revision, committed: true, replayed: true };
        }
      }
      // Strict mode: a stated expectedRevision must be current — or behind only by background commits that leave this edit
      // exactly as it was planned (strictBehindBackground below; checked once the ops are applied).
      const staleRevision = () => new ApiError(409, 'stale_revision', `expectedRevision ${req.expectedRevision} is not the current revision ${revision}`, { expectedRevision: req.expectedRevision, currentRevision: revision }, 'Re-read the timeline at the current revision and resubmit, or send baseRevision to allow a safe rebase.');
      const behindBackground = req.expectedRevision !== undefined && req.expectedRevision !== revision ? this.backgroundSince(req.projectId, req.expectedRevision, revision) : null;
      if (req.expectedRevision !== undefined && req.expectedRevision !== revision && !behindBackground) throw staleRevision();
      // Rebase mode: accept a stale base only if nothing this edit reads or writes changed since the caller looked.
      const stale = req.baseRevision !== undefined && req.baseRevision < revision;
      if (req.baseRevision !== undefined && (req.baseRevision > revision || req.baseRevision < 0)) throw new ApiError(400, 'invalid_request', `baseRevision ${req.baseRevision} is ahead of the current revision ${revision}`);
      const newer = (ids: Iterable<string>) => {
        const out: { entityId: string; changedAtRevision: number; by: string; deleted: boolean }[] = [];
        for (const e of ids) {
          const v = this.entityVersion(req.projectId, e);
          if (v && v.revision > req.baseRevision!) out.push({ entityId: e, changedAtRevision: v.revision, by: v.actor, deleted: v.deleted });
        }
        return out;
      };
      const conflict = (c: ReturnType<typeof newer>) => new ApiError(409, 'conflict', `${c.length} item(s) this edit depends on changed after revision ${req.baseRevision}`, { baseRevision: req.baseRevision, currentRevision: revision, conflicts: c }, 'Re-read those items, decide again, and resubmit with the new baseRevision.');
      if (stale) {
        const live = entityMap(doc);
        const refs = referencedIds(req.ops.map((o) => o.args), (s) => live.has(s) || !!this.entityVersion(req.projectId, s));
        for (const d of req.dependsOn ?? []) refs.add(d);
        const c = newer(refs);
        if (c.length) throw conflict(c);
      }
      const idSeed = randomBytes(5).toString('hex');
      let applied;
      try {
        applied = applyTransaction(doc, req.ops, { idSeed, actor: req.actor, allowInternal: req.allowInternal });
      } catch (e) {
        if (e instanceof OpError) throw new ApiError(e.code === 'forbidden_op' ? 403 : e.code === 'not_found' ? 404 : 422, e.code, e.message, e.details, e.hint);
        throw e;
      }
      const changes = diffEntities(doc, applied.doc);
      if (behindBackground && !this.sameAsPlanned(doc, behindBackground, req, idSeed, changes)) throw staleRevision();
      if (stale) {
        const c = newer(changes.map((x) => x.id));
        if (c.length) throw conflict(c);
      }
      req.guard?.({ changes, before: doc, after: applied.doc });
      const privacy = !req.dryRun && changes.length > 0 && privacyChanged(changes, doc, applied.doc);
      const affectedIds = [...new Set([...applied.affectedIds, ...changes.map((c) => c.id)])];
      const base = { affectedIds, summary: applied.summary, results: applied.results, warnings: [] as string[], ...(req.kind && req.kind !== 'edit' ? { kind: req.kind, undoes: req.undoes } : {}), ...(stale ? { rebasedFrom: req.baseRevision } : {}) };
      if (req.dryRun) return { ...base, transactionId: null, revision, committed: false, replayed: false };
      if (changes.length === 0) return { ...base, transactionId: null, revision, committed: false, replayed: false, warnings: ['no_change'] };
      const txId = id('tx');
      const next = revision + 1;
      const at = now();
      this.db.prepare('UPDATE projects SET doc = ?, revision = ?, updated_at = ? WHERE id = ? AND revision = ?').run(JSON.stringify(applied.doc), next, at, req.projectId, revision);
      this.db
        .prepare('INSERT INTO transactions (project_id, revision, id, actor, label, idempotency_key, request_id, id_seed, allow_internal, ops, result, created_at, kind, undoes, changes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(req.projectId, next, txId, req.actor, req.label ?? null, req.idempotencyKey ?? null, req.requestId ?? null, idSeed, req.allowInternal ? 1 : 0, JSON.stringify(req.ops), JSON.stringify(base), at, req.kind ?? 'edit', req.undoes ?? null, JSON.stringify(changes));
      if (req.undoes) this.db.prepare('UPDATE transactions SET undone_by = ? WHERE project_id = ? AND id = ?').run(txId, req.projectId, req.undoes);
      const setVersion = this.db.prepare('INSERT INTO entity_versions (project_id, entity_id, revision, deleted, actor) VALUES (?,?,?,?,?) ON CONFLICT(project_id, entity_id) DO UPDATE SET revision = excluded.revision, deleted = excluded.deleted, actor = excluded.actor');
      for (const c of changes) setVersion.run(req.projectId, c.id, next, c.after ? 0 : 1, req.actor);
      const event: Omit<RevisionEvent, 'seq'> = { projectId: req.projectId, revision: next, transactionId: txId, actor: req.actor, label: req.label ?? null, summary: applied.summary, affectedIds, at, kind: req.kind ?? 'edit', ops: [...new Set(req.ops.map((o) => o.op))], undoes: req.undoes ?? null, undoneBy: null };
      const seq = Number(this.db.prepare('INSERT INTO outbox (project_id, kind, payload, created_at) VALUES (?, ?, ?, ?)').run(req.projectId, 'revision', JSON.stringify(event), at).lastInsertRowid);
      live = { seq, changes };
      return { ...base, transactionId: txId, revision: next, committed: true, replayed: false, ...(privacy ? { privacyChanged: true } : {}) };
    });
    const { privacyChanged: purge, ...result } = run.immediate();
    // Only once the transaction is durable: the event published for this row carries the states it left (liveChanges).
    if (live) { const { seq, changes } = live as { seq: number; changes: EntityChange[] }; if (this.liveBySeq.size > 64) this.liveBySeq.clear(); this.liveBySeq.set(seq, changes); }
    // Picture search (wave 7): content hashes that left this project's document go to the listeners (addAssetsGoneListener)
    if (live && this.assetsGoneListeners.length) {
      const gone = new Set<string>();
      for (const c of (live as { changes: EntityChange[] }).changes) {
        const before = c.before?.kind === 'asset' ? c.before.asset.contentHash : null;
        const after = c.after?.kind === 'asset' ? c.after.asset.contentHash : null;
        if (before && before !== after) gone.add(before);
      }
      if (gone.size) for (const fn of this.assetsGoneListeners) { try { fn(req.projectId, [...gone]); } catch (e) { console.error('an assets-gone listener failed', e); } }
    }
    // In the same commit path, before anyone is told of the revision: pictures rendered before the change may show what is now hidden.
    if (purge && this.onPrivacyChange) {
      try { this.onPrivacyChange(req.projectId, result.revision); } catch (e) { console.error('privacy purge of the render cache failed', e); }
    }
    if (result.committed && !result.replayed) this.drainOutbox();
    if (scoped && result.committed) scoped.used = true;
    return result;
  }

  /**
   * A strict commit (expectedRevision, the command bar's ADR-0027 commit and every planner that sends it) that is behind ONLY by
   * background commits (ADR-0023 / ADR-0043 amendment: an import that finished on its own, an automatic analysis): the stored
   * `changes` of those commits, oldest first, when there are at most STRICT_BACKGROUND_MAX of them and none is anything else;
   * null otherwise (the caller answers stale_revision as before).
   */
  /**
   * For a planner that checks expectedRevision itself before doing slow work (making a file): whether `expectedRevision` is current or
   * behind ONLY by background commits, i.e. whether Store.commit's strict mode could still accept a commit against it (the commit
   * itself then checks the edit is exactly as planned). False means stale_revision now.
   */
  strictMayProceed(projectId: string, expectedRevision: number): boolean {
    const { revision } = this.getProject(projectId);
    return expectedRevision === revision || this.backgroundSince(projectId, expectedRevision, revision) !== null;
  }
  private backgroundSince(projectId: string, expectedRevision: number, revision: number): EntityChange[][] | null {
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0 || expectedRevision > revision || revision - expectedRevision > STRICT_BACKGROUND_MAX) return null;
    const rows = this.db.prepare('SELECT kind, changes FROM transactions WHERE project_id = ? AND revision > ? ORDER BY revision').all(projectId, expectedRevision) as { kind: string; changes: string }[];
    if (rows.length !== revision - expectedRevision || rows.some((r) => r.kind !== 'background')) return null;
    return rows.map((r) => JSON.parse(r.changes) as EntityChange[]);
  }
  /**
   * The rule that lets such a commit through: the same ops, with the same id seed, change exactly the same entities from exactly
   * the same states to exactly the same states on the document the caller planned against (expectedRevision: the current one with
   * the background commits' `before` states put back) as on the current one. So what was previewed is what lands, byte for byte:
   * an edit that reads or writes anything a background commit changed differs and stays stale. Undo stays exact (the stored diff
   * is the one against the current document, as for every commit).
   */
  private sameAsPlanned(doc: ProjectDocument, background: EntityChange[][], req: CommitRequest, idSeed: string, changes: EntityChange[]): boolean {
    const first = new Map<string, unknown>();
    for (const tx of background) for (const c of tx) if (!first.has(c.id)) first.set(c.id, c.before);
    const touched = new Set(first.keys());
    if (changes.some((c) => touched.has(c.id))) return false;
    try {
      const planned = first.size ? applyTransaction(doc, [{ op: 'restore_entities', args: { targets: [...first].map(([id, state]) => ({ id, state })) } }], { idSeed, actor: req.actor, allowInternal: true }).doc : doc;
      const there = diffEntities(planned, applyTransaction(planned, req.ops, { idSeed, actor: req.actor, allowInternal: req.allowInternal }).doc);
      const key = (x: EntityChange[]) => canonical([...x].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
      return key(there) === key(changes);
    } catch {
      return false;
    }
  }

  /** Revision at which an entity last changed (and whether that change deleted it). null = unchanged since creation. */
  entityVersion(projectId: string, entityId: string): { revision: number; deleted: boolean; actor: string } | null {
    const r = this.db.prepare('SELECT revision, deleted, actor FROM entity_versions WHERE project_id = ? AND entity_id = ?').get(projectId, entityId) as any;
    return r ? { revision: r.revision, deleted: !!r.deleted, actor: r.actor } : null;
  }

  /**
   * Undo/redo as a compensating transaction (SPEC §6). Per-actor stack. The target's entities are
   * restored only if each is still exactly as the target left it; otherwise the undo is refused with
   * the list of conflicts, and unrelated later edits by anyone are never touched.
   */
  undo(projectId: string, actor: string, mode: 'undo' | 'redo', transactionId?: string, guard?: CommitRequest['guard'], anyActor = false): CommitResult {
    let composite = null as string[] | null; // set below when the target is an undoActor composite or its redo (wave 8 autonomy C6)
    const run = this.db.transaction((): CommitRequest => {
      const { doc } = this.wholeProject(projectId); // the stored states are compared with the whole document
      const kinds = mode === 'undo' ? "('edit','redo')" : "('undo')";
      const target = (transactionId
        ? (anyActor ? this.db.prepare(`SELECT * FROM transactions WHERE project_id = ? AND id = ?`).get(projectId, transactionId) : this.db.prepare(`SELECT * FROM transactions WHERE project_id = ? AND id = ? AND actor = ?`).get(projectId, transactionId, actor))
        : this.db.prepare(`SELECT * FROM transactions WHERE project_id = ? AND actor = ? AND kind IN ${kinds} AND undone_by IS NULL ORDER BY revision DESC LIMIT 1`).get(projectId, actor)) as any;
      if (!target) throw new ApiError(409, mode === 'undo' ? 'nothing_to_undo' : 'nothing_to_redo', `no transaction of yours is available to ${mode}`);
      if (target.undone_by) throw new ApiError(409, 'already_undone', `transaction ${target.id} was already reversed by ${target.undone_by}`);
      if (mode === 'redo') {
        if (target.kind !== 'undo') throw new ApiError(409, 'not_redoable', 'only an undo can be redone');
        // A new edit by the same actor after the undo abandons the redo branch (standard stack semantics).
        const later = this.db.prepare("SELECT 1 FROM transactions WHERE project_id = ? AND actor = ? AND kind = 'edit' AND revision > ?").get(projectId, target.actor, target.revision);
        if (later) throw new ApiError(409, 'nothing_to_redo', 'you edited after undoing; that redo is no longer available');
      }
      const changes: EntityChange[] = JSON.parse(target.changes);
      const live = entityMap(doc);
      // an entity changed afterwards ONLY by background commits (an automatic analysis of the same file) is merged, not refused
      const restored = new Map<string, unknown>();
      for (const c of changes) {
        if (sameEntity(live.get(c.id) ?? null, c.after)) { restored.set(c.id, c.before); continue; }
        const m = this.mergeBackground(projectId, c.id, c.before, c.after, live.get(c.id) ?? null, target.revision);
        if (m !== undefined) restored.set(c.id, m);
      }
      const conflicts = changes.filter((c) => !restored.has(c.id)).map((c) => ({ entityId: c.id, ...(this.entityVersion(projectId, c.id) ?? {}) }));
      if (conflicts.length) throw new ApiError(409, 'undo_conflict', `cannot ${mode}: ${conflicts.length} item(s) were changed afterwards`, { transactionId: target.id, conflicts }, 'Those later changes are kept. Undo them first, or edit manually.');
      const label = `${mode === 'undo' ? 'Undo' : 'Redo'}: ${target.label ?? JSON.parse(target.result).summary}`.slice(0, 200);
      // a composite's redo clears its marks; a Ctrl+Z of that redo marks the same transactions again (lead decision 5)
      const tr = JSON.parse(target.result) as { undoesAll?: string[]; redoesAll?: string[] };
      composite = (mode === 'redo' ? tr.undoesAll : tr.redoesAll) ?? null;
      const targets: { id: string; state: unknown }[] = changes.map((c) => ({ id: c.id, state: restored.get(c.id) ?? null }));
      targets.push(...this.backgroundDependents(projectId, live, targets, target.revision));
      return { projectId, actor, label, allowInternal: true, kind: mode, undoes: target.id, ops: [{ op: 'restore_entities', args: { targets } }] };
    });
    const req = run.immediate();
    try {
      // the redo of an undoActor composite (wave 8 autonomy C6): restores the composed last states AND, in the same SQLite
      // transaction, clears every undone_by mark the composite set (the composite itself is marked by commit as usual)
      if (composite) {
        const targets = composite;
        return this.db.transaction(() => {
          const r = this.commit({ ...req, guard });
          if (r.committed && r.transactionId) {
            if (mode === 'redo') {
              const clear = this.db.prepare('UPDATE transactions SET undone_by = NULL WHERE project_id = ? AND id = ? AND undone_by = ?');
              for (const t of targets) clear.run(projectId, t, req.undoes);
              this.db.prepare("UPDATE transactions SET result = json_set(result, '$.redoesAll', json(?)) WHERE project_id = ? AND id = ?").run(JSON.stringify(targets), projectId, r.transactionId);
            } else { // Ctrl+Z of a composite's redo: every target is reversed again, so it is marked again, by this undo (its redo clears them)
              const mark = this.db.prepare('UPDATE transactions SET undone_by = ? WHERE project_id = ? AND id = ? AND undone_by IS NULL');
              for (const t of targets) mark.run(r.transactionId, projectId, t);
              this.db.prepare("UPDATE transactions SET result = json_set(result, '$.undoesAll', json(?)) WHERE project_id = ? AND id = ?").run(JSON.stringify(targets), projectId, r.transactionId);
            }
          }
          return r;
        }).immediate();
      }
      return this.commit({ ...req, guard });
    } catch (e) {
      // Restoring would produce an invalid timeline (e.g. the space is now occupied): a conflict, not a server error.
      if (e instanceof ApiError && e.code === 'invalid_result') throw new ApiError(409, 'undo_conflict', `cannot ${mode}: ${e.message}`, { transactionId: req.undoes });
      throw e;
    }
  }

  /**
   * «ביטול הכול» (wave 8 autonomy Part 2; verifier C6). LEAD PRE-PASS: the contract; BUILDER W1 (opus) writes the body here and the
   * composite branch of undo('redo') above, and nothing else in this file.
   *  1. Walk EVERY transaction of `actor` with revision > sinceRevision (kinds edit, undo, redo, background), in revision order, and
   *     compose per entity its FIRST `before` and its LAST `after` from the stored `changes` (an undo or redo by the same actor is
   *     part of the walk, so the run's own undos never read as conflicts and never yield a wrong state).
   *  2. CONFLICT (never erase someone else's edit): any transaction by ANOTHER actor with revision in [the entity's first touch, now]
   *     whose stored `changes` name that entity, or a current state unequal to the composed last `after`. Default: nothing is
   *     applied and 409 undo_conflict lists {entityId, changedAtRevision, by}. `partial: true` («ביטול מה שאפשר») skips exactly the
   *     conflicting entities and restores the rest.
   *  3. ONE transaction: restore_entities with each entity's first `before` (allowInternal, kind 'undo', label «ביטול ריצת סוכן»
   *     or «ביטול כל העריכות של <actor>»), committed by `byActor` (the caller: the owner, or the run's own actor). In the SAME SQLite
   *     transaction every reversed transaction gets undone_by = the composite id, and the composite's stored result carries
   *     `undoesAll: [ids]` (`undoes` holds the first id, so ADR-0027 receipts still read one). A redo of the composite clears every
   *     undone_by it set and restores the composed last `after`s (W1's branch in undo()).
   *  4. Nothing to undo → { transactionId: null, … } (not an error). dryRun computes 1–2 and writes nothing.
   *  Files the actor made stay in the library, as with every undo; jobs and non-op effects are the caller's (UndoAllAnswer.notUndone).
   */
  undoActor(projectId: string, actor: string, sinceRevision: number, opts: { byActor: string; dryRun?: boolean; partial?: boolean; guard?: CommitRequest['guard'] }): { transactionId: string | null; revision: number; undoes: string[]; entities: number; conflicts: { entityId: string; changedAtRevision: number; by: string }[] } {
    type Row = { id: string; revision: number; actor: string; kind: string; undone_by: string | null; result: string; changes: string };
    const parse = (r: Row) => JSON.parse(r.result) as { undoesAll?: string[]; redoesAll?: string[] };
    const plan = () => {
      const { doc, revision } = this.wholeProject(projectId);
      const mine = this.db.prepare('SELECT id, revision, actor, kind, undone_by, result, changes FROM transactions WHERE project_id = ? AND actor = ? AND revision > ? ORDER BY revision').all(projectId, actor, sinceRevision) as Row[];
      // a composite of an earlier undoActor (and its redo) committed BY this actor is not one of its edits
      const own = mine.filter((r) => { const x = parse(r); return !x.undoesAll && !x.redoesAll; });
      const ids = new Set(own.map((r) => r.id));
      // an edit reversed by SOMEONE ELSE (an earlier «ביטול הכול», the owner's single undo) is already gone; one reversed by this
      // actor's own undo stays in the walk with that undo, so the pair composes to nothing (C6: its own undos never read as conflicts)
      const walk = own.filter((r) => !r.undone_by || ids.has(r.undone_by));
      const first = new Map<string, { before: unknown; rev: number }>();
      const last = new Map<string, unknown>();
      const lastRev = new Map<string, number>();
      for (const t of walk) for (const c of JSON.parse(t.changes) as EntityChange[]) {
        if (!first.has(c.id)) first.set(c.id, { before: c.before, rev: t.revision });
        last.set(c.id, c.after);
        lastRev.set(c.id, t.revision);
      }
      const walked = new Set(walk.map((r) => r.id));
      const conflicts = new Map<string, { entityId: string; changedAtRevision: number; by: string }>();
      if (first.size) {
        const minRev = Math.min(...[...first.values()].map((f) => f.rev));
        const others = this.db.prepare('SELECT id, revision, actor, kind, undone_by, result, changes FROM transactions WHERE project_id = ? AND actor != ? AND revision > ? ORDER BY revision').all(projectId, actor, minRev) as Row[];
        for (const o of others) {
          const x = parse(o);
          // an earlier composite over these very edits and its redo: the current-state check below decides (they leave the run's states)
          if ([...(x.undoesAll ?? []), ...(x.redoesAll ?? [])].some((t) => walked.has(t))) continue;
          for (const c of JSON.parse(o.changes) as EntityChange[]) {
            const f = first.get(c.id);
            // a background commit after the actor's LAST touch is left to the merge below (mergeBackground)
            if (f && o.revision > f.rev && !(o.kind === 'background' && o.revision > lastRev.get(c.id)!)) conflicts.set(c.id, { entityId: c.id, changedAtRevision: o.revision, by: o.actor });
          }
        }
      }
      const live = entityMap(doc);
      const targets: { id: string; state: unknown }[] = [];
      for (const [eid, f] of first) {
        const after = last.get(eid) ?? null;
        if (!conflicts.has(eid) && !sameEntity(live.get(eid) ?? null, after as never)) {
          const m = this.mergeBackground(projectId, eid, f.before, after, live.get(eid) ?? null, lastRev.get(eid)!);
          if (m !== undefined) { if (!sameEntity(m as never, live.get(eid) ?? null)) targets.push({ id: eid, state: m }); continue; }
          const v = this.entityVersion(projectId, eid);
          conflicts.set(eid, { entityId: eid, changedAtRevision: v?.revision ?? revision, by: v?.actor ?? 'unknown' });
        }
        if (conflicts.has(eid)) continue;
        if (sameEntity(f.before as never, after as never)) continue; // composed to nothing (made and removed, or undone by itself)
        targets.push({ id: eid, state: f.before });
      }
      targets.push(...this.backgroundDependents(projectId, live, targets, sinceRevision));
      return { revision, undoes: walk.map((r) => r.id), targets, conflicts: [...conflicts.values()].sort((a, b) => a.changedAtRevision - b.changedAtRevision || a.entityId.localeCompare(b.entityId)) };
    };
    const p = this.db.transaction(plan).immediate();
    const out = { transactionId: null as string | null, revision: p.revision, undoes: p.undoes, entities: p.targets.length, conflicts: p.conflicts };
    if (opts.dryRun) return out;
    if (p.conflicts.length && !opts.partial)
      throw new ApiError(409, 'undo_conflict', `cannot undo every edit of ${actor}: ${p.conflicts.length} item(s) were changed by someone else in between`, { actor, sinceRevision, conflicts: p.conflicts }, 'Those later changes are kept. Undo what can be undone (partial), or undo them first.');
    if (!p.targets.length || !p.undoes.length) return out;
    const label = (actor.startsWith('agent:run_') ? `ביטול ריצת סוכן ${actor.slice('agent:'.length)}` : `ביטול כל העריכות של ${actor}`).slice(0, 200);
    try {
      // ONE SQLite transaction: the composite commit, every reversed transaction marked undone_by it, and its list stored (C6)
      return this.db.transaction(() => {
        const r = this.commit({ projectId, actor: opts.byActor, label, allowInternal: true, kind: 'undo', undoes: p.undoes[0], guard: opts.guard, ops: [{ op: 'restore_entities', args: { targets: p.targets } }] });
        if (!r.committed || !r.transactionId) return { ...out, revision: r.revision };
        const mark = this.db.prepare('UPDATE transactions SET undone_by = ? WHERE project_id = ? AND id = ?');
        for (const t of p.undoes) mark.run(r.transactionId, projectId, t);
        this.db.prepare("UPDATE transactions SET result = json_set(result, '$.undoesAll', json(?)) WHERE project_id = ? AND id = ?").run(JSON.stringify(p.undoes), projectId, r.transactionId);
        return { ...out, transactionId: r.transactionId, revision: r.revision };
      }).immediate();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid_result') throw new ApiError(409, 'undo_conflict', `cannot undo every edit of ${actor}: ${e.message}`, { actor, sinceRevision, conflicts: p.conflicts }, 'Undo what can be undone (partial), or edit manually.');
      throw e;
    }
  }
  /**
   * The state an undo restores for a file's record (kind 'analysis') that BACKGROUND commits alone changed after
   * `afterRevision`: the reversed transaction's `before`, with the parts those commits wrote (scene cuts, notes…) kept as they
   * are now. undefined = not mergeable (another kind of entity, a non-background change, or both touched the same part): the
   * caller's honest conflict stands. The undo's own diff then holds the merged state, so its redo is exact.
   */
  private mergeBackground(projectId: string, eid: string, before: unknown, after: unknown, live: unknown, afterRevision: number): unknown {
    type A = { kind: 'analysis'; analysis: Record<string, unknown> };
    const isA = (x: unknown): x is A => (x as { kind?: string } | null)?.kind === 'analysis';
    if (!isA(live) || (before !== null && !isA(before)) || (after !== null && !isA(after))) return undefined;
    const rows = (this.db.prepare('SELECT kind, changes FROM transactions WHERE project_id = ? AND revision > ? AND changes LIKE ?').all(projectId, afterRevision, `%${JSON.stringify(eid)}%`) as { kind: string; changes: string }[])
      .filter((r) => (JSON.parse(r.changes) as EntityChange[]).some((c) => c.id === eid));
    if (!rows.length || rows.some((r) => r.kind !== 'background')) return undefined;
    const B = (before as A | null)?.analysis ?? {}, Af = (after as A | null)?.analysis ?? {}, L = live.analysis;
    const eq = (x: unknown, y: unknown) => (x === undefined || y === undefined ? x === y : canonical(x) === canonical(y));
    const keys = (...o: Record<string, unknown>[]) => [...new Set(o.flatMap((x) => Object.keys(x)))].filter((k) => k !== 'assetId');
    const since = keys(Af, L).filter((k) => !eq(Af[k], L[k]));
    const mine = new Set(keys(B, Af).filter((k) => !eq(B[k], Af[k])));
    if (since.some((k) => mine.has(k))) return undefined;
    const merged: Record<string, unknown> = { ...B, assetId: L.assetId };
    for (const k of since) { if (L[k] === undefined) delete merged[k]; else merged[k] = L[k]; }
    return keys(merged).some((k) => merged[k] !== undefined) ? { kind: 'analysis', analysis: merged } : null;
  }

  /**
   * Records of a file that an undo takes away (its analysis, its transcript) which only BACKGROUND commits wrote after
   * `afterRevision` (an automatic analysis: kind 'background'): they go with the file in the same compensating transaction,
   * so a measurement nobody asked for never refuses the person's undo, and the redo (restoring that undo's `before` states)
   * brings both back exactly. A record anyone wrote by hand (kind 'edit') is left out, so that undo stays an honest conflict.
   */
  private backgroundDependents(projectId: string, live: Map<string, unknown>, targets: { id: string; state: unknown }[], afterRevision: number): { id: string; state: null }[] {
    const out: { id: string; state: null }[] = [];
    const have = new Set(targets.map((t) => t.id));
    const touching = this.db.prepare('SELECT kind, changes FROM transactions WHERE project_id = ? AND revision > ? AND changes LIKE ?');
    for (const t of targets) {
      if (t.state !== null || (live.get(t.id) as { kind?: string } | undefined)?.kind !== 'asset') continue;
      for (const eid of [analysisEntityId(t.id), transcriptEntityId(t.id)]) {
        if (have.has(eid) || !live.has(eid)) continue;
        const rows = (touching.all(projectId, afterRevision, `%${JSON.stringify(eid)}%`) as { kind: string; changes: string }[])
          .filter((r) => (JSON.parse(r.changes) as EntityChange[]).some((c) => c.id === eid));
        if (rows.length && rows.every((r) => r.kind === 'background')) { out.push({ id: eid, state: null }); have.add(eid); }
      }
    }
    return out;
  }

  /** The transaction an actor committed with this idempotency key, if any: tools that plan before committing check it FIRST (wave 8 autonomy C8), so a resend never re-plans on a moved document. */
  findTransactionByKey(projectId: string, actor: string, key: string): CommitResult | null {
    const r = this.db.prepare('SELECT id, revision, result FROM transactions WHERE project_id = ? AND actor = ? AND idempotency_key = ?').get(projectId, actor, key) as { id: string; revision: number; result: string } | undefined;
    return r ? { ...JSON.parse(r.result), transactionId: r.id, revision: r.revision, committed: true, replayed: true } : null;
  }

  /** Publish committed-but-unpublished outbox rows in order. Safe to call any time, including after a crash. */
  drainOutbox(): number {
    const rows = this.db.prepare('SELECT seq, kind, payload FROM outbox WHERE published_at IS NULL ORDER BY seq').all() as any[];
    for (const r of rows) {
      const e = { seq: r.seq, ...JSON.parse(r.payload) };
      const changes = this.liveBySeq.get(r.seq);
      if (changes) { this.liveBySeq.delete(r.seq); this.liveOf.set(e, changes); }
      this.events.emit(r.kind, e);
      this.db.prepare('UPDATE outbox SET published_at = ? WHERE seq = ?').run(now(), r.seq);
    }
    return rows.length;
  }
  /**
   * The entity states a live revision event's transaction left, by entity id (null = removed): the transaction's own diff
   * (diffEntities, the same changes stored for undo), handed to the event stream so that a reader with the whole document at the
   * revision before can apply it instead of reading the whole document again (apps/web/src/editor/sync.ts). Kept in memory for
   * the event object published right after the commit only: replayed events, events published after a restart and events
   * of other kinds have none, and the reader reads the whole document as before. Never stored, never sent to a reader without
   * the people scope (they may not read entity states whole: apps/server/src/http.ts).
   */
  liveChanges(e: object): readonly EntityChange[] | undefined { return this.liveOf.get(e); }
  private readonly liveBySeq = new Map<number, EntityChange[]>();
  private readonly liveOf = new WeakMap<object, EntityChange[]>();
  /** Committed revision events after `sinceRevision`, for reconnect/resync. */
  eventsSince(projectId: string, sinceRevision: number): RevisionEvent[] {
    return (this.db.prepare('SELECT revision, id, actor, label, result, created_at, kind, ops, undoes, undone_by FROM transactions WHERE project_id = ? AND revision > ? ORDER BY revision').all(projectId, sinceRevision) as any[]).map((t) => {
      const r = JSON.parse(t.result);
      return { seq: 0, projectId, revision: t.revision, transactionId: t.id, actor: t.actor, label: t.label, summary: r.summary, affectedIds: r.affectedIds, at: t.created_at, kind: t.kind, ops: [...new Set((JSON.parse(t.ops) as { op: string }[]).map((o) => o.op))], undoes: t.undoes ?? null, undoneBy: t.undone_by ?? null };
    });
  }

  // ---------- blobs ----------
  blobPath(hash: string) {
    const hex = hash.replace(/^sha256:/, '');
    if (!/^[0-9a-f]{64}$/.test(hex)) throw new ApiError(400, 'bad_hash', 'malformed content hash');
    return path.join(this.blobDir, hex);
  }
  putBlob(hash: string, tmpFile: string, size: number, mime: string) {
    const dest = this.blobPath(hash);
    // content-addressed: a file already at `dest` holds these bytes. On Windows the move may be refused for a moment (a scanner
    // holds the fresh file) or cross drives (a temp file on E:): fsMove.ts retries and copies. A refusal because a twin of the
    // same content landed meanwhile (and is open for reading) keeps that twin when it is whole.
    if (fs.existsSync(dest)) fs.rmSync(tmpFile, { force: true });
    else {
      try { moveFileSync(tmpFile, dest); } catch (e) {
        let twin = false;
        try { twin = fs.statSync(dest).size === size; } catch { /* not there */ }
        if (!twin) throw e;
        fs.rmSync(tmpFile, { force: true });
      }
    }
    this.db.prepare('INSERT OR IGNORE INTO blobs (hash, size, mime, created_at) VALUES (?,?,?,?)').run(hash, size, mime, now());
  }

  /**
   * Run a write that removes private words from rows so that they also leave the FILES: inside one transaction with SQLite's
   * secure_delete on (freed bytes of the changed rows are overwritten with zeros, not left in the page), and with the write-ahead
   * log folded into the database and cut to nothing afterwards (the log held the earlier versions of those pages). A backup
   * made after this holds none of them. The checkpoint is best effort: a reader in another connection can hold it back until
   * the next one. Not promised: what a filesystem or a disk keeps of blocks it has freed.
   */
  erasing<R>(write: () => R): R {
    const was = this.db.pragma('secure_delete', { simple: true });
    this.db.pragma('secure_delete = ON');
    try { return this.db.transaction(write)(); }
    finally {
      this.db.pragma(`secure_delete = ${was === 2 ? 'FAST' : was ? 'ON' : 'OFF'}`);
      try { this.db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* another connection reads: the next checkpoint folds it */ }
    }
  }

  // ---------- jobs ----------
  private jobRow = (r: any): JobRow => ({ id: r.id, projectId: r.project_id, type: r.type, actor: r.actor, status: r.status, stage: r.stage, attempt: r.attempt, input: JSON.parse(r.input), output: r.output && JSON.parse(r.output), error: r.error && JSON.parse(r.error), createdAt: r.created_at, updatedAt: r.updated_at });
  createJob(projectId: string, type: string, actor: string, input: unknown): JobRow {
    const jobId = id('job');
    this.db.prepare('INSERT INTO jobs (id, project_id, type, actor, status, input, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)').run(jobId, projectId, type, actor, 'queued', JSON.stringify(input), now(), now());
    return this.getJob(jobId);
  }
  getJob(jobId: string): JobRow {
    const r = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    if (!r) throw new ApiError(404, 'job_not_found', `job ${jobId} not found`, { jobId });
    return this.jobRow(r);
  }
  /**
   * What open mode did instead of refusing (autonomy.ts `warnsOpen`), as recorded on jobs: one row per warning of each job's input
   * (at admission) and output (found while it ran), newest first. A warning the same job recorded twice is listed once.
   */
  openWarningLog(limit = 200): { jobId: string; projectId: string; type: string; capabilityId: string | null; actor: string; at: string; warning: { code: string; he?: string; en?: string; [k: string]: unknown } }[] {
    const rows = this.db.prepare("SELECT * FROM jobs WHERE input LIKE '%openWarnings%' OR output LIKE '%openWarnings%' ORDER BY updated_at DESC LIMIT ?").all(Math.max(1, Math.min(1000, limit))) as any[];
    const out: ReturnType<Store['openWarningLog']> = [];
    for (const r of rows) {
      const j = this.jobRow(r);
      const seen = new Set<string>();
      for (const w of [...(j.input?.openWarnings ?? []), ...(j.output?.openWarnings ?? [])] as { code?: unknown }[]) {
        if (!w || typeof w.code !== 'string') continue;
        const key = JSON.stringify(w);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ jobId: j.id, projectId: j.projectId, type: j.type, capabilityId: typeof j.input?.capabilityId === 'string' ? j.input.capabilityId : null, actor: j.actor, at: j.createdAt, warning: w as { code: string } });
      }
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }
  updateJob(jobId: string, patch: { status?: string; stage?: string | null; output?: unknown; error?: unknown; attempt?: number }) {
    // a job's error and stage are shown to people and agents (REST, MCP, the event stream): tool text in them loses this machine's paths
    if (patch.error !== undefined && patch.error !== null) patch = { ...patch, error: scrubDeep(patch.error) };
    if (typeof patch.stage === 'string') patch = { ...patch, stage: scrubPaths(patch.stage) };
    const j = this.getJob(jobId);
    this.db.prepare('UPDATE jobs SET status = ?, stage = ?, output = ?, error = ?, attempt = ?, updated_at = ? WHERE id = ?').run(
      patch.status ?? j.status, patch.stage === undefined ? j.stage : patch.stage, JSON.stringify(patch.output ?? j.output ?? null), JSON.stringify(patch.error ?? j.error ?? null), patch.attempt ?? j.attempt, now(), jobId);
    this.events.emit('job', this.getJob(jobId));
  }
  /** Jobs that were running when the process died restart from their immutable input. */
  recoverJobs(type = 'export'): JobRow[] {
    this.db.prepare("UPDATE jobs SET status = 'queued', stage = 'recovered-after-restart', updated_at = ? WHERE status = 'running' AND type = ?").run(now(), type);
    return (this.db.prepare("SELECT * FROM jobs WHERE status = 'queued' AND type = ? ORDER BY created_at").all(type) as any[]).map(this.jobRow);
  }
  /** Unfinished jobs of a type, untouched (the owner decides how to reconcile them). */
  openJobs(type: string): JobRow[] {
    return (this.db.prepare("SELECT * FROM jobs WHERE type = ? AND status IN ('queued','running','cancel-requested') ORDER BY created_at").all(type) as any[]).map(this.jobRow);
  }
  findJobByKey(type: string, actor: string, key: string): JobRow | null {
    const r = this.db.prepare("SELECT * FROM jobs WHERE type = ? AND actor = ? AND json_extract(input, '$.idempotencyKey') = ?").get(type, actor, key);
    return r ? this.jobRow(r) : null;
  }
  lastSucceeded(type: string, capabilityId: string, graphDigest: string): JobRow | null {
    const r = this.db.prepare("SELECT * FROM jobs WHERE type = ? AND status = 'succeeded' AND json_extract(input, '$.capabilityId') = ? AND json_extract(input, '$.graphDigest') = ? ORDER BY updated_at DESC LIMIT 1").get(type, capabilityId, graphDigest);
    return r ? this.jobRow(r) : null;
  }
  close() {
    this.db.close();
  }
}
