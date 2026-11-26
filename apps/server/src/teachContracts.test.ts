/**
 * Lead contracts of «למדו אותי פעם אחת» on the server (wave 8 teach; lessons/guard.ts, lessons/routes.ts). These run in GUARDED
 * mode (vitest.config.ts PF_MODE=guarded); open mode (ADR-0036) is lessons/routes.test.ts's open-agent row and proof:teach checks 11, 14.
 * 1. The governance rule of version 1 (teach-verify C12, decisions.md): an agent's apply_lesson is refused 403 lesson_owner_only on
 *    every path — REST commit, dry run, nested apply_transaction, proposal; MCP op tool, apply_transaction, propose_transaction —
 *    for every agent grant (edit, autopilot, propose); the owner's session reaches the op (422 unknown_op while not built). Nothing
 *    changes and no proposal is stored.
 * 2. The derive route: an agent is 403 owner_required before the clip is looked at; the owner gets 404 for an unknown clip and an
 *    honest 501 teach_not_built until W2 builds it.
 * W2 owns this file after the pre-pass and adds the rows of the built route (the todo rows at the end).
 * 3. (W2) The built route: THE SCAN is bounded (always runs); the rows that need core's REAL deriver (W1, lesson.ts) run only once
 *    LESSON_OPS_BUILT is true — before the integration they are skipped (named "needs W1's deriver"), never passed by a stand-in.
 *    The route's own half against a labelled stand-in of the deriver is lessons/routes.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { findClip, LESSON_API_REFUSALS, LESSON_LIMITS, LESSON_OPS_BUILT, LESSON_REFUSALS, lessonArgsOf, partnersOf, validateLessonArgs, type Asset, type DerivedLessonView, type OpCall } from '@pulseframe/core';
import { Auth } from './auth.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { Exporter } from './export.ts';
import { Governance, type Principal } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { Presence } from './presence.ts';
import { Speech } from './speech.ts';
import { Store } from './store.ts';
import { holdsLessonCall } from './lessons/guard.ts';
import { LESSON_SERVER_BUILT, readLessonRows } from './lessons/routes.ts';
import { restoreVersion, saveVersion } from './craft/versions.ts';
import { applyTemplateFor } from './templates.ts';

const USER: Principal = { actor: 'user:owner', kind: 'user', scopes: ['observe', 'edit'] };
let dir: string, cfg: Config, store: Store, auth: Auth, gov: Governance, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, derivatives: Derivatives, ownerCookie: string;
const base = () => `http://127.0.0.1:${cfg.port}`;
const headers = (t: string) => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${t}`, 'content-type': 'application/json' });
const ownerHeaders = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const rest = async (method: string, p: string, body: unknown, h: Record<string, string>) => {
  const r = await app.fetch(new Request(`${base()}/api/v1${p}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  const text = await r.text();
  return { status: r.status, body: (text ? JSON.parse(text) : null) as any };
};
let rpc = 0;
const mcpCall = async (method: string, params: Record<string, unknown>, t: string) => {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...headers(t), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpc, method, params }) }));
  const text = await r.text();
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
};
const toolCode = (t: any): string | undefined => { const j = JSON.parse(t.result?.content?.[0]?.text ?? '{}'); return j.error?.code ?? j.code; };
let n = 1;
const grant = (input: Record<string, unknown>) => gov.createGrant({ name: `g${n++}`, ...input }, USER).token;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-teach-contracts-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 9, speechPython: null, voicePython: null, speechModelsDir: path.join(dir, 'speech-models'), backupDir: null };
  store = new Store(dir);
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

const R = { num: 30, den: 1 };
function seed(name: string) {
  const pid = store.createProject({ name, width: 640, height: 360, frameRate: R }).doc.id;
  const r = store.commit({ projectId: pid, actor: 'user:local', ops: [{ op: 'add_text', args: { text: 'a', start: T.ZERO, duration: T.frameTime(30, R) } }, { op: 'add_text', args: { text: 'b', start: T.frameTime(30, R), duration: T.frameTime(30, R) } }] });
  const [a, b] = r.results.map((x) => x.output!.clipId as string) as [string, string];
  return { pid, a, b };
}
const lesson = (a: string, b: string): OpCall & { args: Record<string, unknown> } => ({ op: 'apply_lesson', args: { sourceClipId: a, targets: [b], parts: [{ key: 'transform', kind: 'transform', steps: [{ op: 'set_clip_transform', args: { clipId: { $slot: 'clip' }, transform: { scale: 1.2 } } }] }] } });
const proposals = (pid: string) => (store.db.prepare('SELECT COUNT(*) AS n FROM proposals WHERE project_id = ?').get(pid) as { n: number }).n;

describe('version 1: an agent\'s apply_lesson is refused (lessons/guard.ts)', () => {
  it('the walker finds apply_lesson at any depth and nothing else', () => {
    expect(holdsLessonCall([{ op: 'apply_lesson', args: {} }])).toBe(true);
    expect(holdsLessonCall([{ op: 'apply_transaction', args: { ops: [{ op: 'set_clip_gain', args: {} }, { op: 'apply_lesson', args: {} }] } }])).toBe(true);
    expect(holdsLessonCall([{ op: 'set_clip_gain', args: { clipId: 'apply_lesson' } }])).toBe(false);
  });
  it('REST: commit, dry run, nested apply_transaction and proposal are 403 lesson_owner_only for edit, autopilot and propose grants; nothing changes', async () => {
    const s = seed('teach-rest');
    const before = store.getProject(s.pid).revision;
    const call = lesson(s.a, s.b);
    for (const mode of ['edit', 'autopilot', 'propose']) {
      const t = grant({ mode });
      for (const [p, body] of [
        [`/projects/${s.pid}/transactions`, { ops: [call] }],
        [`/projects/${s.pid}/operations/validate`, { ops: [call] }],
        [`/projects/${s.pid}/transactions`, { ops: [{ op: 'apply_transaction', args: { ops: [call] } }] }],
        [`/projects/${s.pid}/proposals`, { ops: [call] }],
      ] as const) {
        const r = await rest('POST', p, body, headers(t));
        expect([r.status, r.body?.error?.code, r.body?.error?.message], `${mode} ${p}`).toEqual([403, LESSON_API_REFUSALS.agentRefused.code, LESSON_API_REFUSALS.agentRefused.message()]);
        expect(r.body.error.hint).toBe(LESSON_API_REFUSALS.agentRefused.hint);
      }
    }
    // the built-in agent token as well
    const r = await rest('POST', `/projects/${s.pid}/transactions`, { ops: [call] }, headers(auth.tokens.agent));
    expect([r.status, r.body?.error?.code]).toEqual([403, 'lesson_owner_only']);
    expect(store.getProject(s.pid).revision).toBe(before);
    expect(proposals(s.pid)).toBe(0);
  });
  it('MCP: the apply_lesson op tool, apply_transaction and propose_transaction are refused the same way', async () => {
    const s = seed('teach-mcp');
    const before = store.getProject(s.pid).revision;
    const call = lesson(s.a, s.b);
    const t = grant({ mode: 'edit' });
    const tries = [
      { name: 'apply_lesson', arguments: { projectId: s.pid, ...call.args } },
      { name: 'apply_transaction', arguments: { projectId: s.pid, ops: [call] } },
      { name: 'apply_transaction', arguments: { projectId: s.pid, dryRun: true, ops: [call] } },
      { name: 'propose_transaction', arguments: { projectId: s.pid, ops: [call] } },
    ];
    for (const x of tries) {
      const r = await mcpCall('tools/call', x, t);
      expect(r.result?.isError, x.name).toBe(true);
      expect(toolCode(r), x.name).toBe('lesson_owner_only');
    }
    expect(store.getProject(s.pid).revision).toBe(before);
    expect(proposals(s.pid)).toBe(0);
  });
  it('the owner\'s session reaches the op: its validation answers first, then not-built while lesson.ts is not built', async () => {
    const s = seed('teach-owner');
    const bad = await rest('POST', `/projects/${s.pid}/transactions`, { ops: [{ op: 'apply_lesson', args: { ...lesson(s.a, s.b).args, targets: [s.a] } }] }, ownerHeaders());
    expect([bad.status, bad.body?.error?.code, bad.body?.error?.message]).toEqual([422, 'invalid_args', LESSON_REFUSALS.sourceIsTarget.message(s.a)]);
    const forbidden = await rest('POST', `/projects/${s.pid}/transactions`, { ops: [{ op: 'apply_lesson', args: { ...lesson(s.a, s.b).args, parts: [{ key: 'g', kind: 'gain', steps: [{ op: 'add_person', args: { name: 'x' } }] }] } }] }, ownerHeaders());
    expect([forbidden.status, forbidden.body?.error?.code]).toEqual([403, 'forbidden_op']);
    if (!LESSON_OPS_BUILT) {
      const r = await rest('POST', `/projects/${s.pid}/transactions`, { ops: [lesson(s.a, s.b)] }, ownerHeaders());
      expect([r.status, r.body?.error?.code, r.body?.error?.message]).toEqual([422, 'unknown_op', LESSON_REFUSALS.notBuilt.message()]);
    }
  });
});

describe('GET …/clips/:clipId/lesson (lessons/routes.ts)', () => {
  it('an agent or observer is 403 owner_required before the clip is looked at; the owner gets 404 for an unknown clip and 501 teach_not_built until built', async () => {
    const s = seed('teach-derive');
    for (const t of [grant({ mode: 'edit' }), grant({ mode: 'autopilot' }), auth.tokens.agent, auth.tokens.observer]) {
      for (const clip of [s.a, 'clp_none']) {
        const r = await rest('GET', `/projects/${s.pid}/clips/${clip}/lesson`, undefined, headers(t));
        expect([r.status, r.body?.error?.code]).toEqual([403, 'owner_required']);
      }
    }
    const none = await rest('GET', `/projects/${s.pid}/clips/clp_none/lesson`, undefined, ownerHeaders());
    expect([none.status, none.body?.error?.code]).toEqual([404, 'not_found']);
    const inherited = await rest('GET', `/projects/${s.pid}/clips/constructor/lesson`, undefined, ownerHeaders());
    expect(inherited.status).toBe(404);
    if (!LESSON_OPS_BUILT || !LESSON_SERVER_BUILT) {
      const r = await rest('GET', `/projects/${s.pid}/clips/${s.a}/lesson`, undefined, ownerHeaders());
      expect([r.status, r.body?.error?.code, r.body?.error?.hint]).toEqual([501, 'teach_not_built', LESSON_API_REFUSALS.notBuilt.hint]);
    }
  });
  it('W2 (C3, C-cost): with 1,000 rows in the project the route reads at most the newest 400 (counted with a statement spy) and reads `changes` only for the rows whose ops name the clip or a partner', () => {
    const s = seed('teach-scan-1000');
    const sync = store.db.pragma('synchronous', { simple: true });
    store.db.pragma('synchronous = OFF'); // test speed only: 1,000 commits
    try { for (let i = 0; i < 999; i++) store.commit({ projectId: s.pid, actor: 'user:local', ops: [{ op: 'set_clip_transform', args: { clipId: i % 3 === 0 ? s.a : s.b, transform: { x: (i % 40) / 100 + 0.01 } } }] }); } finally { store.db.pragma(`synchronous = ${sync}`); }
    const current = store.getProject(s.pid).revision;
    expect(current).toBe(1000);
    const prepare = store.db.prepare.bind(store.db);
    const ran: { sql: string; params: unknown[]; rows: number }[] = [];
    const spy = vi.spyOn(store.db, 'prepare').mockImplementation(((sql: string) => {
      const st = prepare(sql) as any;
      for (const m of ['all', 'get'] as const) { const f = st[m].bind(st); st[m] = (...params: unknown[]) => { const out = f(...params); ran.push({ sql, params, rows: Array.isArray(out) ? out.length : out ? 1 : 0 }); return out; }; }
      return st;
    }) as any);
    let out: ReturnType<typeof readLessonRows>;
    try { out = readLessonRows(store, s.pid, [s.a], current); } finally { spy.mockRestore(); }
    expect(out.scanned).toBe(LESSON_LIMITS.scanRows);
    expect(Math.min(...out.rows.map((r) => r.revision))).toBeGreaterThan(current - LESSON_LIMITS.scanRows);
    // A's rows among the newest 400 (revisions 601…1000: A at revision 2 + 3k): 133
    const want = Array.from({ length: current }, (_, r) => r + 1).filter((r) => r > current - LESSON_LIMITS.scanRows && r >= 2 && (r - 2) % 3 === 0);
    expect(out.rows.map((r) => r.revision).sort((x, y) => x - y)).toEqual(want);
    const changesReads = ran.filter((x) => /\bchanges\b/.test(x.sql));
    expect(changesReads.reduce((k, x) => k + x.rows, 0)).toBe(want.length);
    expect(ran.some((x) => /json_each/i.test(x.sql))).toBe(false);
  }, 120_000);

  // ---- the rows below need core's REAL deriver (W1, lesson.ts): skipped until LESSON_OPS_BUILT, never run against a stand-in ----
  const hash = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
  let assets = 1;
  const video = (): Omit<Asset, 'id'> => ({ kind: 'video', name: `v${assets}.mp4`, contentHash: hash(9000 + assets++), byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: null }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture', importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' } } as Omit<Asset, 'id'>);
  const OWNER: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
  const own = (pid: string, ops: OpCall[]) => store.commit({ projectId: pid, actor: 'user:local', ops });
  const media = (pid: string) => {
    const asset = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: video() } }] }).results[0]!.output!.assetId as string;
    const v = own(pid, [{ op: 'add_clip', args: { assetId: asset, start: T.frameTime(90, R), duration: T.frameTime(60, R) } }]).results[0]!.output!.clipId as string;
    const doc = store.getProject(pid).doc;
    return { asset, v, sound: partnersOf(doc, findClip(doc, v)!.clip)[0]?.clip.id ?? null };
  };
  const derive = async (pid: string, clipId: string): Promise<DerivedLessonView> => {
    const r = await rest('GET', `/projects/${pid}/clips/${clipId}/lesson`, undefined, ownerHeaders());
    expect(r.status, JSON.stringify(r.body?.error)).toBe(200);
    return r.body as DerivedLessonView;
  };
  const move = (clipId: string, transform: Record<string, number>): OpCall => ({ op: 'set_clip_transform', args: { clipId, transform } });

  it.runIf(LESSON_OPS_BUILT)('W2 (proof check 2; needs W1\'s deriver): a planted title word and a date-stamp text appear nowhere in the answer; the answer passes validateLessonArgs as apply_lesson args (lessonArgsOf)', async () => {
    const s = seed('teach-words');
    const m = media(s.pid);
    own(s.pid, [{ op: 'trim_clip', args: { clipId: m.v, edge: 'start', to: T.frameTime(100, R) } }]);
    own(s.pid, [{ op: 'apply_look', args: { clipId: m.v, lookId: 'warm-sun' } }]);
    own(s.pid, [{ op: 'set_clip_gain', args: { clipId: m.v, gain: 0.7 } }]);
    own(s.pid, [{ op: 'set_clip_fades', args: { clipId: m.sound!, fadeIn: T.rt(1, 2) } }]); // fades are a sound clip's: its linked partner
    own(s.pid, [{ op: 'add_effect', args: { clipId: m.v, type: 'stylize.date-stamp', params: { text: "'09 3 21" } } }]);
    own(s.pid, [{ op: 'move_clip', args: { clipId: m.v, start: T.frameTime(120, R) } }]);
    own(s.pid, [{ op: 'update_text', args: { clipId: s.a, text: 'נועה', style: { sizeFrac: 0.08 } } }]);
    const onV = await derive(s.pid, m.v), onTitle = await derive(s.pid, s.a);
    for (const view of [onV, onTitle]) {
      const text = JSON.stringify(view);
      for (const planted of ['נועה', "'09 3 21", '09 3 21', m.asset]) expect(text, planted).not.toContain(planted);
      if (view.parts.length) expect(() => validateLessonArgs(lessonArgsOf(view, view.parts.map((p) => p.key), [s.b]))).not.toThrow();
    }
    expect(onV.parts.map((p) => p.kind).filter((k) => ['trim', 'look', 'gain', 'fades'].includes(k))).toEqual(['trim', 'look', 'gain', 'fades']);
    expect(onV.notLearned.some((r) => r.op === 'move_clip' && r.reason === 'placement')).toBe(true);
    expect(onTitle.notLearned.some((r) => r.op === 'update_text') || onTitle.parts.every((p) => p.steps.every((st) => !('text' in st.args)))).toBe(true);
  });

  it.runIf(LESSON_OPS_BUILT)('W2 (C1, C2; needs W1\'s deriver): a version restore, a paste, a template run and an accepted agent proposal end the window as `restored`, `pasted`, `template`, `proposal`; an agent\'s own rows and undone rows are never learned', async () => {
    const s = seed('teach-stops-real');
    const m = media(s.pid);
    // restored: the gain made before the restore is not learned, the one after is
    own(s.pid, [{ op: 'set_clip_gain', args: { clipId: m.v, gain: 0.5 } }]);
    const ver = saveVersion(store, gov, OWNER, s.pid, 'v');
    own(s.pid, [move(m.v, { scale: 1.4 })]);
    restoreVersion(store, gov, OWNER, s.pid, ver.id, {});
    own(s.pid, [{ op: 'set_clip_gain', args: { clipId: m.v, gain: 0.8 } }]);
    const restored = await derive(s.pid, m.v);
    expect(restored.window.stop).toBe('restored');
    expect(restored.parts.map((p) => p.kind)).toEqual(['gain']);
    expect(restored.parts[0]!.steps[0]!.args.gain).toBe(0.8);
    // pasted: the scale set before the paste is not in the lesson
    own(s.pid, [move(s.b, { x: 0.2 })]);
    own(s.pid, [move(s.a, { scale: 1.5 })]);
    own(s.pid, [{ op: 'paste_attributes', args: { fromClipId: s.b, toClipIds: [s.a], groups: ['transform'] } }]);
    own(s.pid, [move(s.a, { y: 0.3 })]);
    const pasted = await derive(s.pid, s.a);
    expect(pasted.window.stop).toBe('pasted');
    expect(pasted.parts.map((p) => p.kind)).toEqual(['transform']);
    expect(pasted.parts[0]!.steps[0]!.args.transform).toEqual({ y: 0.3 });
    // proposal: an agent's accepted proposal stops the window (request_id prp_…)
    const proposer = gov.principalForToken(grant({ mode: 'propose' }))!;
    own(s.pid, [move(s.b, { scale: 1.3 })]);
    gov.decide(gov.propose(proposer, s.pid, [move(s.b, { x: 0.1 })]).proposalId, 'accept', OWNER);
    own(s.pid, [move(s.b, { rotation: 5 })]);
    const proposal = await derive(s.pid, s.b);
    expect(proposal.window.stop).toBe('proposal');
    expect(proposal.parts.flatMap((p) => p.steps.map((st) => st.args.transform))).toEqual([{ rotation: 5 }]);
    // template: the clip a template run made, then moved by the owner
    const run = await applyTemplateFor(store, gov, OWNER, s.pid, 'tpl.quote-card', { media: [m.asset] });
    const slot = store.getProject(s.pid).doc.recipeRuns[run.runId]!.slots!.find((x) => x.key === 'backdrop')!.clipId;
    own(s.pid, [move(slot, { x: 0.05 })]);
    expect((await derive(s.pid, slot)).window.stop).toBe('template');
    // an agent's own rows are never learned; an undone row is never learned
    const t2 = seed('teach-agent-rows');
    gov.commitAs(gov.principalForToken(grant({ mode: 'edit' }))!, { projectId: t2.pid, ops: [move(t2.a, { x: 0.4 })] });
    own(t2.pid, [move(t2.a, { scale: 2 })]);
    store.undo(t2.pid, 'user:local', 'undo');
    const none = await derive(t2.pid, t2.a);
    expect(none.parts).toEqual([]);
  });

  it.runIf(LESSON_OPS_BUILT)('integration (real route, real deriver): the clip\'s creation says `created`; past the 400-row scan the route says `scan_limit` (core said `history_start`)', async () => {
    const s = seed('teach-created');
    own(s.pid, [move(s.a, { x: 0.2 })]);
    expect((await derive(s.pid, s.a)).window).toMatchObject({ stop: 'created', learningRows: 1 });
    const sync = store.db.pragma('synchronous', { simple: true });
    store.db.pragma('synchronous = OFF'); // test speed only
    try { for (let i = 0; i < 405; i++) own(s.pid, [move(s.b, { x: (i % 40) / 100 + 0.01 })]); } finally { store.db.pragma(`synchronous = ${sync}`); }
    own(s.pid, [move(s.a, { y: 0.3 })]);
    const cut = await derive(s.pid, s.a);
    expect(cut.window).toEqual({ stop: 'scan_limit', learningRows: 1, scannedRows: LESSON_LIMITS.scanRows });
    expect(cut.parts.flatMap((p) => p.steps.map((st) => st.args.transform))).toEqual([{ y: 0.3 }]);
  }, 120_000);

  it.runIf(LESSON_OPS_BUILT)('W2 (needs W1\'s deriver): the derive answer is the same for the same revision; a new revision that names the clip changes it', async () => {
    const s = seed('teach-stable');
    own(s.pid, [move(s.a, { x: 0.2 })]);
    const one = await derive(s.pid, s.a), two = await derive(s.pid, s.a);
    expect(two).toEqual(one);
    own(s.pid, [move(s.a, { y: 0.1 })]);
    const three = await derive(s.pid, s.a);
    expect(three.revision).toBe(one.revision + 1);
    expect(three.parts).not.toEqual(one.parts);
  });
});
