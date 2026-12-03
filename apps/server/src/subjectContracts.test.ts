/**
 * Lead contracts of «עקבו אחרי הדמות» on the server (wave 8 subject): the plan route and its MCP tool are registered, documented and
 * classified; the checks come first (scope, project, body 400, format 404) then the plan (built: SUBJECT_PLAN_BUILT; the 501 rows run only in a build without it).
 * W2 owns this file after the pre-pass and turns the todo rows into checks.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, SUBJECT_MCP_TOOLS, SUBJECT_OPS_BUILT, SUBJECT_PLAN_BUILT, SUBJECT_PLAN_NOTE, SUBJECT_PLAN_ROUTE, SUBJECT_ROUTE_REFUSALS, type FormatReframePlanView, type FormatReframeShot, type FormatReframeWarning, type OpCall } from '@pulseframe/core';
import { Auth } from './auth.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { Exporter } from './export.ts';
import { Governance } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { buildOpenApi } from './openapi.ts';
import { PEOPLE_MCP_TOOLS, PEOPLE_REST_SURFACES } from './peopleSurfaces.ts';
import { Presence } from './presence.ts';
import { Store } from './store.ts';

let dir = '', cfg: Config, store: Store, auth: Auth, gov: Governance, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, pid = '', ownerCookie = '';
const base = () => `http://127.0.0.1:${cfg.port}`;
type Who = () => Record<string, string>;
const bearer = (token: () => string): Who => () => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${token()}`, 'content-type': 'application/json' });
const agent = bearer(() => auth.tokens.agent), observer = bearer(() => auth.tokens.observer);
const owner: Who = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }));
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const R = { num: 30, den: 1 };
const fr = (k: number) => T.frameTime(k, R);
let rpcId = 0;
async function rpc(who: Who, method: string, params: unknown): Promise<any> {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...who(), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }));
  const text = await r.text();
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
}
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-subject-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 29, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov);
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'subject contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });


const route = (variantId: string) => SUBJECT_PLAN_ROUTE.split(' ')[1]!.replace(':id', pid).replace(':variantId', variantId);
let variantId = '';
describe('the plan route is registered, documented and classified', () => {
  it('in OpenAPI (observe, not owner-only), the people-surface table and the MCP tool list', async () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    const [method, p] = SUBJECT_PLAN_ROUTE.split(' ') as [string, string];
    const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
    expect({ documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ documented: true, ownerOnly: false });
    expect(PEOPLE_REST_SURFACES['POST /api/v1/projects/:id/variants/:variantId/reframe-plan']).toEqual(['reader-document']);
    for (const t of SUBJECT_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toEqual(['reader-document']);
    const list = await rpc(agent, 'tools/list', {});
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain('plan_format_reframe');
  });
});

describe.runIf(!SUBJECT_PLAN_BUILT)('checks first, then 501 subject_not_built (until W2)', () => {
  it('an observer, an agent and the owner reach 501 for a real format; 404 for an unknown format; 400 for a bad body; nothing is committed', async () => {
    const r = await rest(owner, 'POST', `/api/v1/projects/${pid}/transactions`, { ops: [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }] });
    expect(r.status).toBe(200);
    const rev = store.getProject(pid).revision;
    variantId = Object.keys(store.getProject(pid).doc.variants)[0]!;
    for (const who of [observer, agent, owner]) {
      const a = await rest(who, 'POST', route(variantId), { framing: 1.2 });
      expect([a.status, a.body?.error?.code]).toEqual([501, 'subject_not_built']);
      expect(a.body.error.hint).toMatch(/set_variant_override/);
    }
    expect((await rest(agent, 'POST', route('var_none'), {})).status).toBe(404);
    expect((await rest(agent, 'POST', route(variantId), { framing: 3 })).status).toBe(400);
    expect((await rest(agent, 'POST', route(variantId), { sequenceId: 'seq_none' })).status).toBe(404);
    expect(store.getProject(pid).revision).toBe(rev);
  });
  it('MCP plan_format_reframe answers the same refusal', async () => {
    const out = await rpc(agent, 'tools/call', { name: 'plan_format_reframe', arguments: { projectId: pid, variantId } });
    expect(JSON.stringify(out)).toContain('subject_not_built');
  });
});
/** A second project with a real plan to make: a 1920×1080 video (blob-free fixture asset) in three clips on V1 — one with a covering
 * motion track, one rotated — a still, and a picture on V2 that follows the track; a 9:16 format. */
function planWorld() {
  const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
  const video = { kind: 'video' as const, name: 'disc.mp4', contentHash: `sha256:${'5'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(300, 30), video: { width: 1920, height: 1080, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, provenance: prov };
  const image = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'6'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.rt(0, 1), image: { width: 1920, height: 1080, codec: 'png', hasAlpha: false }, provenance: prov };
  const id = store.createProject({ name: 'subject plan', width: 1920, height: 1080 }).doc.id;
  const c = (ops: OpCall[]) => store.commit({ projectId: id, actor: 'test', allowInternal: true, ops });
  const a = c([{ op: 'import_asset', args: { asset: video } }, { op: 'import_asset', args: { asset: image } }]);
  const vid = a.results[0]!.output!.assetId as string, img = a.results[1]!.output!.assetId as string;
  const v2 = c([{ op: 'add_track', args: { kind: 'video', name: 'V2' } }]).results[0]!.output!.trackId as string;
  const placed = c([
    { op: 'add_clip', args: { assetId: vid, trackId: 'trk_video', start: fr(0), sourceIn: fr(0), duration: fr(90) } },
    { op: 'add_clip', args: { assetId: vid, trackId: 'trk_video', start: fr(90), sourceIn: fr(90), duration: fr(60) } },
    { op: 'add_clip', args: { assetId: img, trackId: 'trk_video', start: fr(150), duration: fr(30) } },
    { op: 'add_clip', args: { assetId: vid, trackId: v2, start: fr(0), sourceIn: fr(0), duration: fr(60) } },
    { op: 'create_motion_track', args: { assetId: vid, kind: 'point', frame: 0, x: 3500, y: 5000, name: 'disc' } },
    { op: 'add_variant', args: { profileId: 'vertical-9x16' } },
  ]);
  const [tracked, rotated, still, follower] = [0, 1, 2, 3].map((i) => placed.results[i]!.output!.clipId as string) as [string, string, string, string];
  const mt = placed.results[4]!.output!.motionTrackId as string, vf = placed.results[5]!.output!.variantId as string;
  const n = 300;
  c([
    { op: 'attach_motion_track', args: { motionTrackId: mt, from: 0, x: Array.from({ length: n }, (_, i) => Math.round(3500 + (i * 3000) / (n - 1))), y: Array(n).fill(5000), q: Array(n).fill(90), st: Array(n).fill(1), method: 'test', params: {}, createdAt: '2026-12-02T00:00:00Z' } },
    { op: 'set_clip_transform', args: { clipId: rotated, transform: { rotation: 15 } } },
    { op: 'set_clip_follow', args: { clipId: follower, follow: { motionTrackId: mt, targetTrackId: 'trk_video', scale: false, smooth: 0 } } },
  ]);
  return { id, vid, img, mt, vf, tracked, rotated, still, follower };
}
const planRoute = (projectId: string, variantId: string) => SUBJECT_PLAN_ROUTE.split(' ')[1]!.replace(':id', projectId).replace(':variantId', variantId);

describe.runIf(SUBJECT_PLAN_BUILT)('W2: the route plans for real (check 12)', () => {
  it('hand track and centre; rotated and follow clips skipped with warnings; still centred; revision, sequence and note; nothing committed; observer, agent and owner alike', async () => {
    const w = planWorld();
    const rev = store.getProject(w.id).revision;
    for (const who of [observer, agent, owner]) {
      const r = await rest(who, 'POST', planRoute(w.id, w.vf), {});
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect({ revision: r.body.revision, sequenceId: r.body.sequenceId, variantId: r.body.variantId, note: r.body.note }).toEqual({ revision: rev, sequenceId: store.getProject(w.id).doc.mainSequenceId, variantId: w.vf, note: SUBJECT_PLAN_NOTE });
      expect(r.body.operations.map((o: OpCall) => [o.op, (o.args as { clipId: string }).clipId])).toEqual([['set_variant_keyframes', w.tracked], ['set_variant_override', w.still]]);
      expect(r.body.shots.map((s: FormatReframeShot) => [s.clipId, s.source, s.motionTrackId])).toEqual([[w.tracked, 'track', w.mt], [w.still, 'centre', null]]);
      expect(r.body.warnings.map((x: FormatReframeWarning) => [x.code, x.clipId])).toEqual([['rotated_skipped', w.rotated], ['still_centred', w.still], ['follow_skipped', w.follower]]);
    }
    // the centre for the file when asked; a track id of another file is refused with its words and next step
    const centre = await rest(agent, 'POST', planRoute(w.id, w.vf), { subjects: { [w.vid]: 'centre' } });
    expect(centre.body.operations.map((o: OpCall) => o.op)).toEqual(['set_variant_override', 'set_variant_override']);
    const bad = await rest(agent, 'POST', planRoute(w.id, w.vf), { subjects: { [w.img]: w.mt } });
    expect([bad.status, bad.body.error.code, bad.body.error.message, bad.body.error.hint]).toEqual([422, 'subject_track_invalid', SUBJECT_ROUTE_REFUSALS.badSubject.message(w.img), SUBJECT_ROUTE_REFUSALS.badSubject.hint]);
    // the checks before the plan keep their order and answers
    expect((await rest(agent, 'POST', planRoute(w.id, 'var_none'), {})).status).toBe(404);
    expect((await rest(agent, 'POST', planRoute(w.id, w.vf), { framing: 3 })).status).toBe(400);
    expect((await rest(agent, 'POST', planRoute(w.id, w.vf), { sequenceId: 'seq_none' })).status).toBe(404);
    expect(store.getProject(w.id).revision).toBe(rev);
  });
  it('422 plan_too_large above 200 operations (planned in parts with clipIds) and 422 format_keys_cap, each with its words', async () => {
    const w = planWorld();
    // 200 more centred stills: 202 operations in all
    store.commit({ projectId: w.id, actor: 'test', ops: Array.from({ length: MAX_FORMAT_PLAN_OPS }, (_, i) => ({ op: 'add_clip', args: { assetId: w.img, trackId: 'trk_video', start: fr(180 + i * 30), duration: fr(30) } })) });
    const big = await rest(agent, 'POST', planRoute(w.id, w.vf), {});
    expect([big.status, big.body.error.code, big.body.error.message, big.body.error.hint]).toEqual([422, 'plan_too_large', SUBJECT_ROUTE_REFUSALS.planTooLarge.message(MAX_FORMAT_PLAN_OPS + 2, MAX_FORMAT_PLAN_OPS), SUBJECT_ROUTE_REFUSALS.planTooLarge.hint]);
    const part = await rest(agent, 'POST', planRoute(w.id, w.vf), { clipIds: [w.tracked, w.still] });
    expect([part.status, part.body.operations.length]).toEqual([200, 2]);
    // the cap: another format holding keys right at it (written into the stored document directly: no op reaches the cap in a test this small)
    const w2 = planWorld();
    store.commit({ projectId: w2.id, actor: 'test', ops: [{ op: 'add_variant', args: { profileId: 'square-1x1' } }] });
    const proj = store.getProject(w2.id);
    const sq = Object.keys(proj.doc.variants).find((v) => v !== w2.vf)!;
    const doc = structuredClone(proj.doc);
    doc.variants[sq]!.overrides[w2.tracked] = { keyframes: { x: Array.from({ length: MAX_FORMAT_KEYS_TOTAL }, (_, i) => ({ time: fr(i), value: 0, easing: 'linear' as const })) } };
    const realGet = store.getProject.bind(store);
    store.getProject = ((id: string) => (id === w2.id ? { ...realGet(id), doc } : realGet(id))) as typeof store.getProject;
    try {
      const cap = await rest(agent, 'POST', planRoute(w2.id, w2.vf), {});
      expect([cap.status, cap.body.error.code, cap.body.error.hint]).toEqual([422, 'format_keys_cap', SUBJECT_ROUTE_REFUSALS.cap.hint]);
      expect(cap.body.error.details.max).toBe(MAX_FORMAT_KEYS_TOTAL);
    } finally { store.getProject = realGet; }
  });
});

describe.runIf(SUBJECT_PLAN_BUILT)('W2: MCP and REST give the same plan and, applied, the same document (check 16)', () => {
  const applyBoth = async (bodyOf: (w: ReturnType<typeof planWorld>) => Record<string, unknown>) => {
    const docs: unknown[] = [];
    for (const via of ['rest', 'mcp'] as const) {
      const w = planWorld();
      const body = bodyOf(w);
      let plan: FormatReframePlanView;
      if (via === 'rest') plan = (await rest(owner, 'POST', planRoute(w.id, w.vf), body)).body;
      else plan = JSON.parse((await rpc(agent, 'tools/call', { name: 'plan_format_reframe', arguments: { projectId: w.id, variantId: w.vf, ...body } })).result.content[0].text);
      if (via === 'rest') { const r = await rest(owner, 'POST', `/api/v1/projects/${w.id}/transactions`, { ops: plan.operations, expectedRevision: plan.revision }); expect(r.status, JSON.stringify(r.body)).toBe(200); }
      else { const r = await rpc(agent, 'tools/call', { name: 'apply_transaction', arguments: { projectId: w.id, ops: plan.operations, expectedRevision: plan.revision } }); expect(r.result.isError ?? false, JSON.stringify(r.result)).toBe(false); }
      const d = store.getProject(w.id).doc; // ids differ per project: compared after renaming them
      const ids = [w.id, w.vid, w.img, w.mt, w.vf, w.tracked, w.rotated, w.still, w.follower];
      let text = JSON.stringify({ variant: d.variants[w.vf], plan: { ...plan, revision: 0, sequenceId: '' } });
      ids.forEach((id, k) => { text = text.split(id).join(`<id${k}>`); });
      docs.push(JSON.parse(text));
    }
    expect(docs[1]).toEqual(docs[0]);
    return docs[0] as { variant: { overrides: Record<string, { keyframes?: unknown; transform?: unknown }> } };
  };
  it('the centre for every file (fixed positions only): one transaction each way, the same format afterwards', async () => {
    const out = await applyBoth((w) => ({ subjects: { [w.vid]: 'centre' }, framing: 1.2 }));
    expect(Object.keys(out.variant.overrides).sort()).toEqual(['<id5>', '<id7>']);
    expect(out.variant.overrides['<id5>']).toEqual({ transform: { x: 0, y: 0, scale: 1.2 } });
  });
  it.runIf(SUBJECT_OPS_BUILT)('with the hand track (set_variant_keyframes applied for real): the same format afterwards', async () => {
    const out = await applyBoth(() => ({ framing: 1.1 }));
    expect(Object.values(out.variant.overrides).some((o) => o.keyframes)).toBe(true);
  });
});
