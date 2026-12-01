/**
 * The derive route of «למדו אותי פעם אחת» (wave 8 teach, lessons/routes.ts): THE SCAN (teach-verify C3, "C-cost") and the plumbing
 * around core's deriveLesson. Core's deriver (W1, lesson.ts) is built in a sibling worktree at the same time, so the route's own
 * half is tested here against a LABELLED TEST DOUBLE of deriveLesson that records what the route hands it and answers a fixed,
 * empty lesson. What the deriver does with the rows (the window stops of C1/C2, folds, words) is NOT tested here: those rows run
 * against the real deriver in teachContracts.test.ts once LESSON_OPS_BUILT, and in proof:teach.
 * What this file pins: the rows of the window stops (creation, a version restore, a paste, a template run, an accepted agent
 * proposal, an agent's own edit, undo and redo) reach the deriver as LessonTxRow with the columns mapped; at most the newest 400
 * rows are read, through the primary key; `changes` is read only for the rows that passed the ops pre-filter; the answer carries
 * projectId, the current revision and scannedRows; the gate is the A13 policy gate (open agents derive, guarded agents do not).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { findClip, LESSON_LIMITS, LESSON_METHOD, partnersOf, type Asset, type DerivedLesson, type LessonTxRow, type ProjectDocument } from '@pulseframe/core';

/** LABELLED TEST DOUBLE of core deriveLesson (W1 builds the real one in lesson.ts): records its inputs, answers an empty lesson. */
const standIn = vi.hoisted(() => ({ calls: [] as { doc: unknown; rows: unknown[]; clipId: string; owner: string }[] }));
vi.mock('@pulseframe/core', async (importOriginal) => {
  const real = await importOriginal<typeof import('@pulseframe/core')>();
  const deriveLesson = (doc: ProjectDocument, rows: readonly LessonTxRow[], clipId: string, owner = 'user:local'): DerivedLesson => {
    standIn.calls.push({ doc, rows: [...rows], clipId, owner });
    return { clipId, revision: -1, parts: [], notLearned: [], window: { stop: 'history_start', learningRows: 0, scannedRows: -1 }, method: real.LESSON_METHOD };
  };
  return { ...real, LESSON_OPS_BUILT: true, deriveLesson };
});

import { Auth } from '../auth.ts';
import { Capabilities } from '../capabilities.ts';
import { loadConfig, type Config } from '../config.ts';
import { Derivatives } from '../derive.ts';
import { Exporter } from '../export.ts';
import { Governance, type Principal } from '../governance.ts';
import { createApp } from '../http.ts';
import { createMcp } from '../mcp.ts';
import { Presence } from '../presence.ts';
import { Speech } from '../speech.ts';
import { Store } from '../store.ts';
import { restoreVersion, saveVersion } from '../craft/versions.ts';
import { applyTemplateFor } from '../templates.ts';
import { deriveLessonFor, LESSON_SERVER_BUILT, lessonScanIds, readLessonRows } from './routes.ts';

const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const R = { num: 30, den: 1 };
let dir: string, cfg: Config, store: Store, auth: Auth, gov: Governance, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, derivatives: Derivatives, ownerCookie: string;
const base = () => `http://127.0.0.1:${cfg.port}`;
const bearer = (t: string) => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${t}` });
const ownerHeaders = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie });
const get = async (p: string, h: Record<string, string>) => { const r = await app.fetch(new Request(`${base()}/api/v1${p}`, { headers: h })); return { status: r.status, body: (await r.json()) as any }; };
let n = 1;
const grant = (input: Record<string, unknown>) => gov.createGrant({ name: `g${n++}`, ...input }, OWNER).token;
const hash = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
const video = (name: string): Omit<Asset, 'id'> => ({ kind: 'video', name, contentHash: hash(n++), byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: null }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture', importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' } } as Omit<Asset, 'id'>);

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-teach-routes-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 9, speechPython: null, voicePython: null, speechModelsDir: path.join(dir, 'speech-models'), backupDir: null };
  store = new Store(dir);
  store.db.pragma('synchronous = OFF'); // test speed only (1,000 commits below); durability is not under test here
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  derivatives = new Derivatives(store);
  gov = new Governance(store);
  auth.resolveGrant = (t) => gov.principalForToken(t);
  const speech = new Speech(store, cfg);
  mcp = createMcp(store, auth, exporter, capabilities, new Presence(), gov, speech, derivatives);
  app = createApp(cfg, store, auth, exporter, capabilities, derivatives, new Presence(), mcp, gov, undefined, speech);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
});
afterAll(async () => {
  (app as any).browserExport?.stop();
  await mcp.close();
  await capabilities.stop();
  await derivatives.stop();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => { standIn.calls.length = 0; });

const commit = (pid: string, ops: { op: string; args: Record<string, unknown> }[], actor = 'user:local', extra: Record<string, unknown> = {}) => store.commit({ projectId: pid, actor, ops, ...extra });
/** Two titles (A, B) and, when `media`, a video clip V with its linked sound clip S. */
function seed(name: string, media = false) {
  const pid = store.createProject({ name, width: 640, height: 360, frameRate: R }).doc.id;
  const r = commit(pid, [{ op: 'add_text', args: { text: 'a', start: T.ZERO, duration: T.frameTime(30, R) } }, { op: 'add_text', args: { text: 'b', start: T.frameTime(30, R), duration: T.frameTime(30, R) } }]);
  const [a, b] = r.results.map((x) => x.output!.clipId as string) as [string, string];
  if (!media) return { pid, a, b, v: '', s: '', asset: '' };
  const asset = commit(pid, [{ op: 'import_asset', args: { asset: video('v.mp4') } }], 'user:local', { allowInternal: true }).results[0]!.output!.assetId as string;
  const v = commit(pid, [{ op: 'add_clip', args: { assetId: asset, start: T.ZERO, duration: T.frameTime(60, R) } }]).results[0]!.output!.clipId as string;
  const doc = store.getProject(pid).doc;
  const s = partnersOf(doc, findClip(doc, v)!.clip)[0]!.clip.id;
  return { pid, a, b, v, s, asset };
}
const move = (clipId: string, x: number) => ({ op: 'set_clip_transform', args: { clipId, transform: { x } } });

describe('THE SCAN (C3, C-cost): readLessonRows', () => {
  it('with 1,000 rows only the newest 400 are covered, through the primary key; changes is read only for the rows whose ops name the clip', () => {
    const s = seed('teach-scan');
    for (let i = 0; i < 1000; i++) commit(s.pid, [move(i % 2 === 0 ? s.a : s.b, (i % 50) / 100 + 0.01)]);
    const current = store.getProject(s.pid).revision;
    expect(current).toBe(1001);
    // statement spy: every SQL text prepared during the scan and the parameters it ran with
    const seen: { sql: string; params: unknown[] }[] = [];
    const prepare = store.db.prepare.bind(store.db);
    const spy = vi.spyOn(store.db, 'prepare').mockImplementation(((sql: string) => {
      const st = prepare(sql);
      const wrap = (m: 'all' | 'get') => { const f = (st as any)[m].bind(st); (st as any)[m] = (...params: unknown[]) => { seen.push({ sql, params }); return f(...params); }; };
      wrap('all'); wrap('get');
      return st;
    }) as any);
    let out: ReturnType<typeof readLessonRows>;
    try { out = readLessonRows(store, s.pid, [s.a], current); } finally { spy.mockRestore(); }
    // A was moved on the even commits (revisions 2, 4, …, 1000): 200 of them lie in the newest 400 (602…1001)
    expect(out.scanned).toBe(LESSON_LIMITS.scanRows);
    expect(out.rows.length).toBe(200);
    expect(out.rows.every((r) => r.revision > current - LESSON_LIMITS.scanRows)).toBe(true);
    expect(out.rows.map((r) => r.revision)).toEqual([...out.rows.map((r) => r.revision)].sort((x, y) => y - x)); // newest first
    expect(out.rows.every((r) => r.ops.every((o) => o.args.clipId === s.a))).toBe(true);
    // no statement parses changes as JSON, and the filtering SELECT does not read the changes column
    expect(seen.some((x) => /json_each|json_extract/i.test(x.sql))).toBe(false);
    const head = seen.filter((x) => /instr\(ops/.test(x.sql));
    expect(head.length).toBe(1);
    expect(head[0]!.sql).not.toMatch(/\bchanges\b/);
    expect(head[0]!.params.slice(0, 3)).toEqual([s.pid, current - LESSON_LIMITS.scanRows, current]);
    // the changes column only for the 200 rows that passed, by revision
    const reads = seen.filter((x) => /\bchanges\b/.test(x.sql));
    const asked = reads.flatMap((x) => x.params.slice(1) as number[]).sort((x, y) => x - y);
    expect(asked).toEqual(out.rows.map((r) => r.revision).sort((x, y) => x - y));
    // the range is a search on the primary key, not a scan of the project's rows
    const plan = store.db.prepare(`EXPLAIN QUERY PLAN ${head[0]!.sql}`).all(...head[0]!.params) as { detail: string }[];
    expect(plan.map((p) => p.detail).join(' | ')).toMatch(/SEARCH transactions USING (INDEX \S+|PRIMARY KEY) \(project_id=\? AND revision>\? AND revision<\?\)/);
    // every passed row carries its own change of A (read in the second SELECT)
    expect(out.rows.every((r) => r.changes.some((c) => c.id === s.a))).toBe(true);
  }, 120_000);

  it('a clip nobody touched in the newest 400 rows reads no changes at all; an empty id list reads nothing', () => {
    const s = seed('teach-scan-quiet');
    for (let i = 0; i < 450; i++) commit(s.pid, [move(s.b, (i % 50) / 100 + 0.01)]);
    const current = store.getProject(s.pid).revision;
    const out = readLessonRows(store, s.pid, [s.a], current);
    expect(out).toEqual({ rows: [], scanned: LESSON_LIMITS.scanRows });
    expect(readLessonRows(store, s.pid, [], current).rows).toEqual([]);
  }, 60_000);

  it('maps the columns: requestId, undoes, undoneBy, results (result.results) and changes; a short history is scanned whole', () => {
    const s = seed('teach-map');
    commit(s.pid, [move(s.a, 0.2)], 'user:local', { label: 'move', requestId: 'req_1' });
    const undo = store.undo(s.pid, 'user:local', 'undo');
    const current = store.getProject(s.pid).revision;
    const out = readLessonRows(store, s.pid, [s.a], current);
    expect(out.scanned).toBe(current);
    const [u, e, created] = out.rows;
    expect(u).toMatchObject({ id: undo.transactionId, kind: 'undo', actor: 'user:local', undoneBy: null });
    expect(e).toMatchObject({ kind: 'edit', label: 'move', requestId: 'req_1', undoes: null, undoneBy: undo.transactionId, ops: [move(s.a, 0.2)] });
    expect(u!.undoes).toBe(e!.id);
    expect(e!.results).toEqual([expect.objectContaining({ op: 'set_clip_transform' })]);
    expect(e!.changes.find((c) => c.id === s.a)).toMatchObject({ before: { kind: 'clip', clip: { id: s.a } }, after: { kind: 'clip', clip: { id: s.a, transform: { x: 0.2 } } } });
    // the row that MADE A does not name it in its ops: it passes on its answer (affectedIds), so the window can stop at `created`
    expect(created!.ops.map((o) => o.op)).toEqual(['add_text', 'add_text']);
    expect(created!.changes.find((c) => c.id === s.a)?.before).toBeNull();
  });

  it('the ids are the clip and its linked partners in the current document', () => {
    const s = seed('teach-partners', true);
    expect(lessonScanIds(store, s.pid, s.v).sort()).toEqual([s.v, s.s].sort());
    expect(lessonScanIds(store, s.pid, s.a)).toEqual([s.a]);
    commit(s.pid, [{ op: 'set_clip_gain', args: { clipId: s.s, gain: 0.7 } }]);
    const rows = readLessonRows(store, s.pid, lessonScanIds(store, s.pid, s.v), store.getProject(s.pid).revision).rows;
    expect(rows[0]!.ops).toEqual([{ op: 'set_clip_gain', args: { clipId: s.s, gain: 0.7 } }]);
  });
});

describe('the rows of the window stops reach the deriver (C1, C2; the deriver itself is W1\'s)', () => {
  it('a version restore, a paste of attributes, an accepted agent proposal, an agent\'s own edit, undo and redo', () => {
    const s = seed('teach-stops', true);
    commit(s.pid, [{ op: 'set_clip_gain', args: { clipId: s.v, gain: 0.5 } }]);
    const ver = saveVersion(store, gov, OWNER, s.pid, 'before the look');
    commit(s.pid, [move(s.v, 0.1)]);
    const restored = restoreVersion(store, gov, OWNER, s.pid, ver.id, {});
    commit(s.pid, [move(s.a, 0.3)]);
    commit(s.pid, [{ op: 'paste_attributes', args: { fromClipId: s.a, toClipIds: [s.v], groups: ['transform'] } }]);
    const proposer = gov.principalForToken(grant({ mode: 'propose' }))!;
    const prp = gov.propose(proposer, s.pid, [move(s.v, 0.25)], 'a nudge');
    gov.decide(prp.proposalId, 'accept', OWNER);
    const editor = gov.principalForToken(grant({ mode: 'edit' }))!;
    gov.commitAs(editor, { projectId: s.pid, ops: [move(s.v, 0.15)] });
    commit(s.pid, [move(s.v, 0.05)]);
    store.undo(s.pid, 'user:local', 'undo');
    store.undo(s.pid, 'user:local', 'redo');

    const view = deriveLessonFor(store, gov, OWNER, s.pid, s.v);
    expect(standIn.calls.length).toBe(1);
    const call = standIn.calls[0]!;
    expect([call.clipId, call.owner]).toEqual([s.v, 'user:local']);
    expect(call.doc).toEqual(store.getProject(s.pid).doc);
    const rows = call.rows as LessonTxRow[];
    const ops = (r: LessonTxRow) => r.ops.map((o) => o.op).join(',');
    // newest first: redo, undo, the owner's move, the agent's own edit, the accepted proposal, the paste, the restore, …, the creation
    expect(rows.map((r) => r.revision)).toEqual([...rows.map((r) => r.revision)].sort((x, y) => y - x));
    expect(rows[0]).toMatchObject({ kind: 'redo' });
    expect(rows[1]).toMatchObject({ kind: 'undo', undoneBy: rows[0]!.id });
    expect(rows[2]).toMatchObject({ kind: 'edit', actor: 'user:local', undoneBy: rows[1]!.id });
    expect(rows.find((r) => r.actor === editor.actor)).toMatchObject({ kind: 'edit', ops: [move(s.v, 0.15)] });
    const accepted = rows.find((r) => r.requestId?.startsWith('prp_'));
    expect(accepted).toMatchObject({ actor: 'user:local', kind: 'edit', ops: [move(s.v, 0.25)] });
    expect(rows.find((r) => ops(r) === 'paste_attributes')).toBeTruthy();
    const restore = rows.find((r) => r.id === restored.transactionId);
    expect(restore).toMatchObject({ kind: 'edit', actor: 'user:local' });
    expect(ops(restore!)).toBe('restore_entities');
    expect(restore!.changes.some((c) => c.id === s.v)).toBe(true);
    expect(ops(rows.at(-1)!)).toBe('add_clip');
    expect(rows.at(-1)!.changes.find((c) => c.id === s.v)?.before).toBeNull();
    // A's own move (it names neither V nor S) is not among them
    expect(rows.some((r) => r.ops.some((o) => o.args.clipId === s.a && o.op === 'set_clip_transform'))).toBe(false);
    // the answer: the route's fields over the deriver's
    expect(view).toMatchObject({ projectId: s.pid, clipId: s.v, revision: store.getProject(s.pid).revision, method: LESSON_METHOD, window: { stop: 'history_start', scannedRows: store.getProject(s.pid).revision } });
  });

  it('a template run that made the clip reaches the deriver (it names the clip only in its answer)', async () => {
    const s = seed('teach-template', true);
    const run = await applyTemplateFor(store, gov, OWNER, s.pid, 'tpl.quote-card', { media: [s.asset] });
    const doc = store.getProject(s.pid).doc;
    const slot = doc.recipeRuns[run.runId]!.slots!.find((x) => x.key === 'backdrop')!.clipId;
    commit(s.pid, [move(slot, 0.1)]);
    deriveLessonFor(store, gov, OWNER, s.pid, slot);
    const rows = standIn.calls[0]!.rows as LessonTxRow[];
    expect(rows.map((r) => r.ops.map((o) => o.op).join(','))).toEqual(['set_clip_transform', 'apply_template']);
    expect(rows[1]!.changes.find((c) => c.id === slot)?.before).toBeNull();
  });

  it('past 400 rows the stop the deriver cannot see is said: history_start becomes scan_limit; each revision reads again (no cache)', () => {
    const s = seed('teach-cut');
    for (let i = 0; i < 405; i++) commit(s.pid, [move(s.b, (i % 50) / 100 + 0.01)]);
    commit(s.pid, [move(s.a, 0.4)]);
    const one = deriveLessonFor(store, gov, OWNER, s.pid, s.a);
    expect(one.window).toEqual({ stop: 'scan_limit', learningRows: 0, scannedRows: LESSON_LIMITS.scanRows });
    commit(s.pid, [move(s.a, 0.45)]);
    const two = deriveLessonFor(store, gov, OWNER, s.pid, s.a);
    expect(two.revision).toBe(one.revision + 1);
    expect(standIn.calls.map((c) => c.rows.length)).toEqual([1, 2]);
  }, 60_000);
});

describe('the gate (A13 policy gate, lessons/routes.ts)', () => {
  it('REST: the owner\'s session gets the answer; a guarded agent and the observer get 403 owner_required; 404 for an unknown clip', async () => {
    expect(LESSON_SERVER_BUILT).toBe(true);
    const s = seed('teach-gate');
    commit(s.pid, [move(s.a, 0.2)]);
    const ok = await get(`/projects/${s.pid}/clips/${s.a}/lesson`, ownerHeaders());
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ projectId: s.pid, clipId: s.a, revision: store.getProject(s.pid).revision, window: { scannedRows: store.getProject(s.pid).revision } });
    for (const t of [grant({ mode: 'edit' }), auth.tokens.agent, auth.tokens.observer]) {
      const r = await get(`/projects/${s.pid}/clips/${s.a}/lesson`, bearer(t));
      expect([r.status, r.body?.error?.code]).toEqual([403, 'owner_required']);
    }
    expect((await get(`/projects/${s.pid}/clips/clp_none/lesson`, ownerHeaders())).status).toBe(404);
    expect(standIn.calls.length).toBe(1);
  });
  it('an agent the open server stamped (open: true) derives through the same function, as the owner\'s rows ("user:local")', () => {
    const s = seed('teach-open');
    commit(s.pid, [move(s.a, 0.2)]);
    const agent = { ...gov.principalForToken(grant({ mode: 'edit' }))!, open: true as const };
    const view = deriveLessonFor(store, gov, agent, s.pid, s.a);
    expect(view.projectId).toBe(s.pid);
    expect(standIn.calls[0]!.owner).toBe('user:local');
  });
});
