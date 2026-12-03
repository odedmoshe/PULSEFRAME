/**
 * Lead contracts of «הצעות סאונד» on the server (wave 8 sounddesign): the ten sounds exist in SFX with the pinned seconds and category
 * (D1), the booth registers them as used by sound suggestions (verify C13), the heard rule (C3: restart, another ffmpeg line, a missing
 * `played`, `skip`), and the server runtime (W2) through the real routes, on W1's real planner and op body.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { canonical, CUE_ALTERNATIVES, SOUND_DESIGN_API, SOUND_DESIGN_SOUNDS, BoothItemSchema, soundDesignRunOf, soundLevel, type BoothAnswer, type SoundDesignPlanView, type SoundDesignSfxId, type SoundDesignSoundsView } from '@pulseframe/core';
import { SFX } from './sfx.ts';
import { autoUsedSfx, boothItems } from './booth/registry.ts';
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
import { heardOf, SOUND_DESIGN_MCP_TOOLS, SOUND_DESIGN_RECORD_JOB_TYPE, SOUND_DESIGN_ROUTES } from './soundDesign/contract.ts';
import { createSoundDesignRuntime, type SoundDesignRuntimeTestSeams } from './soundDesign/runtime.ts';
import { boothRegistry } from './booth/registry.ts';
import { putAnswer, writeOwnerReview } from './booth/store.ts';
import { createSynth, makeSfx, SynthFailure } from './sfx.ts';

const env = { ffmpegLine: 'ffmpeg version 6.1.1-3ubuntu5 Copyright (c) 2000-2023 the FFmpeg developers', picturesRgba: `sha256:${'c'.repeat(64)}` };

describe('the ten sounds (D1)', () => {
  it('each id is in SFX with the pinned seconds and category', () => {
    for (const s of SOUND_DESIGN_SOUNDS) {
      const d = SFX.find((x) => x.id === s.id);
      expect(d, s.id).toBeDefined();
      expect([d!.seconds, d!.category], s.id).toEqual([T.toSeconds(s.seconds), s.category]);
      expect(T.lte(s.peakAt, s.seconds), s.id).toBe(true);
    }
  });
});

describe('booth: the ten sounds are used by sound suggestions (C13)', () => {
  it('autoUsedSfx holds the ten with sounddesign; their items are in more.auto-sounds with usedBy naming sounddesign and still parse', () => {
    const auto = autoUsedSfx();
    const items = new Map(boothItems(env).map((i) => [i.id, i]));
    for (const s of SOUND_DESIGN_SOUNDS) {
      expect([...(auto.get(s.id) ?? [])], s.id).toContain('sounddesign');
      const it = items.get(`sfx:${s.id}`)!;
      expect(it.group, s.id).toBe('more.auto-sounds');
      expect(it.usedBy, s.id).toContain('sounddesign');
      expect(BoothItemSchema.safeParse(it).success, s.id).toBe(true);
    }
  });
});

describe('the heard rule (C3, re-decided)', () => {
  const item = boothItems(env).find((i) => i.id === 'sfx:sfx.thud')!;
  const sha = `sha256:${'a'.repeat(64)}`;
  const ans = (extra: Partial<BoothAnswer>): BoothAnswer => ({ id: item.id, verdict: 'ok', recipe: item.recipe, played: sha, at: '2026-12-02T00:00:00Z', build: 'unknown', ...extra } as BoothAnswer);
  it('ok only with verdict ok, the same recipe and played equal to this process\'s render', () => {
    expect(heardOf(item, ans({}), sha)).toBe('ok');
  });
  it('after a restart (no render here yet), another ffmpeg line (recipe), other bytes, a missing played, skip: unheard; bad stays bad', () => {
    expect(heardOf(item, ans({}), null)).toBe('unheard');
    expect(heardOf(item, ans({ recipe: `sha256:${'b'.repeat(64)}` }), sha)).toBe('unheard');
    const other = boothItems({ ...env, ffmpegLine: 'ffmpeg version 7.1 Copyright (c) the FFmpeg developers' }).find((i) => i.id === item.id)!;
    expect(heardOf(other, ans({}), sha)).toBe('unheard');
    expect(heardOf(item, ans({}), `sha256:${'c'.repeat(64)}`)).toBe('unheard');
    expect(heardOf(item, ans({ played: undefined }), sha)).toBe('unheard');
    expect(heardOf(item, ans({ verdict: 'skip' }), sha)).toBe('unheard');
    expect(heardOf(item, ans({ verdict: 'bad', played: undefined }), null)).toBe('bad');
    expect(heardOf(item, null, sha)).toBe('unheard');
    expect(heardOf(undefined, ans({}), sha)).toBe('unheard');
  });
});

let gov: Governance;
const seams: SoundDesignRuntimeTestSeams = {};
let dir = '', cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, pid = '', ownerCookie = '';
const base = () => `http://127.0.0.1:${cfg.port}`;
type Who = () => Record<string, string>;
const bearer = (token: () => string): Who => () => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${token()}`, 'content-type': 'application/json' });
const agent = bearer(() => auth.tokens.agent), observer = bearer(() => auth.tokens.observer);
const owner: Who = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
let rpcId = 0;
async function rpc(who: Who, method: string, params: unknown): Promise<any> {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...who(), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }));
  const text = await r.text();
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
}
const APPLY = { expectedRevision: 0, keys: ['title:clp_x'] };
const call = (route: string): [string, string, unknown] => { const [m, p] = route.split(' ') as [string, string]; return [m, p.replace(':id', pid), m === 'POST' ? APPLY : undefined]; };

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sounddesign-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 25, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  const soundDesign = createSoundDesignRuntime({ store, gov, dataDir: dir }, seams);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov, undefined, undefined, { soundDesign });
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, undefined, { soundDesign });
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'sound design contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('the sounddesign routes are registered, documented and classified', () => {
  it('every route is in OpenAPI and the people-surface table, none owner-only; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of SOUND_DESIGN_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly: false });
      expect({ route, classified: route in PEOPLE_REST_SURFACES }).toEqual({ route, classified: true });
    }
    for (const t of SOUND_DESIGN_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
});

describe('checks first, then the runtime (W2 built)', () => {
  it('guarded mode: the owner reaches the runtime on every route; an agent reads but is refused owner_required on apply; an observer cannot apply', async () => {
    for (const route of SOUND_DESIGN_ROUTES) {
      const [m, u, b] = call(route);
      const o = await rest(owner, m, u, b);
      // GETs answer; the apply's key is not in the plan of this empty project: the runtime's own refusal
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual(m === 'POST' ? { route, status: 422, code: SOUND_DESIGN_API.unknownSuggestion.code } : { route, status: 200, code: undefined });
      const a = await rest(agent, m, u, b);
      expect({ route, status: a.status, code: a.body?.error?.code }).toEqual(m === 'POST' ? { route, status: 403, code: SOUND_DESIGN_API.ownerRequired.code } : { route, status: 200, code: undefined });
    }
    const [m, u, b] = call('POST /api/v1/projects/:id/sound-suggestions/apply');
    expect((await rest(observer, m, u, b)).status).toBe(403);
  });
  it('open mode: an agent that may edit gets past S1 to the runtime\'s answer', async () => {
    await inOpen(async () => {
      const [m, u, b] = call('POST /api/v1/projects/:id/sound-suggestions/apply');
      expect((await rest(agent, m, u, b)).body?.error?.code).toBe(SOUND_DESIGN_API.unknownSuggestion.code);
      expect((await rest(observer, m, u, b)).status).toBe(403);
    });
  });
  it('MCP: both tools are listed; apply in guarded mode is refused owner_required for an agent; get answers the plan with the sounds', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools.map((t: { name: string }) => t.name);
    for (const t of SOUND_DESIGN_MCP_TOOLS) expect(tools).toContain(t);
    expect((await rpc(agent, 'tools/call', { name: 'apply_sound_suggestions', arguments: { projectId: pid, ...APPLY } })).result.content[0].text).toContain(SOUND_DESIGN_API.ownerRequired.code);
    const got = JSON.parse((await rpc(agent, 'tools/call', { name: 'get_sound_suggestions', arguments: { projectId: pid } })).result.content[0].text);
    expect(got.plan.method).toBe('rules-v1');
    expect(got.sounds.sounds).toHaveLength(10);
  });
});

// ---------------------------------------------------------------------------------------------------------- W2: the runtime
const inOpen = async <R>(f: () => Promise<R>): Promise<R> => {
  const before = auth.serverMode;
  auth.serverMode = () => 'open';
  try { return await f(); } finally { auth.serverMode = before; }
};
/** A synthetic film (made here, deleted with the data folder): four titles 12 s apart on a text track, 30 fps. */
function film(name: string): string {
  const id = store.createProject({ name }).doc.id;
  store.commit({ projectId: id, actor: 'user:local', ops: [2, 14, 26, 38].map((s) => ({ op: 'add_text', args: { text: `title ${s}`, start: T.rt(s, 1), duration: T.rt(1, 1) } })) });
  return id;
}
const sounds = async (who: Who): Promise<SoundDesignSoundsView> => (await rest(who, 'GET', '/api/v1/sound-design/sounds')).body;
const planOf = async (who: Who, id: string): Promise<SoundDesignPlanView> => { const r = await rest(who, 'GET', `/api/v1/projects/${id}/sound-suggestions`); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const apply = (who: Who, id: string, body: unknown) => rest(who, 'POST', `/api/v1/projects/${id}/sound-suggestions/apply`, body);
/** Booth answers written as the booth's PUT stores them (LABELLED synthetic answers: nobody listened). */
async function answer(verdicts: Partial<Record<SoundDesignSfxId, 'ok' | 'bad' | 'skip'>>, played: 'this-build' | 'other' = 'this-build'): Promise<void> {
  writeOwnerReview(dir, { version: 1, answers: [] });
  const rows = (await sounds(owner)).sounds;
  const items = new Map((await boothRegistry()).map((i) => [i.id, i]));
  for (const [id, verdict] of Object.entries(verdicts)) {
    const row = rows.find((r) => r.sfxId === id)!;
    const item = items.get(row.boothItemId)!;
    putAnswer(dir, { id: item.id, verdict: verdict!, recipe: item.recipe, played: played === 'this-build' ? row.contentSha256! : `sha256:${'d'.repeat(64)}`, at: '2026-12-02T00:00:00Z', build: 'synthetic' } as BoothAnswer);
  }
}
const allOk = () => answer(Object.fromEntries(SOUND_DESIGN_SOUNDS.map((s) => [s.id, 'ok'])) as Record<SoundDesignSfxId, 'ok'>);
const docOf = (id: string) => canonical(store.wholeProject(id).doc);
const assetsWith = (id: string, hash: string) => Object.values(store.wholeProject(id).doc.assets).filter((a) => a.contentHash === hash).length;

describe('W2: sounds, plan, apply', () => {
  it('sounds route: ten rows; peak measured on this process\'s render (stereo 48 kHz s16, max over channels); contentSha256 equals makeSfx\'s; heard/recipe only for actsAsOwner; unavailable carries sfx_unavailable when ffmpeg is missing', async () => {
    const o = await sounds(owner);
    expect(o.sounds.map((r) => r.sfxId)).toEqual(SOUND_DESIGN_SOUNDS.map((s) => s.id));
    expect(o.unavailable).toBeNull();
    expect(o.boothBuilt).toBe(true);
    for (const r of o.sounds) {
      expect(r.contentSha256, r.sfxId).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(r.peakDbfs, r.sfxId).not.toBeNull();
      expect(r.peakDbfs!, r.sfxId).toBeLessThanOrEqual(0);
      expect(typeof r.recipe, r.sfxId).toBe('string');
      expect(['ok', 'bad', 'unheard'], r.sfxId).toContain(r.heard);
    }
    // the peak, read here from the stored file's own samples (both channels), equals the route's number
    const thud = o.sounds.find((r) => r.sfxId === 'sfx.thud')!;
    const made = await makeSfx(store, 'sfx.thud', 'user:local');
    expect(made.contentHash).toBe(thud.contentSha256);
    const wav = fs.readFileSync(store.blobPath(made.contentHash));
    let max = 0;
    for (let i = 44; i + 1 < wav.length; i += 2) max = Math.max(max, Math.abs(wav.readInt16LE(i)));
    expect(wav.readUInt16LE(22)).toBe(2); // stereo
    expect(wav.readUInt32LE(24)).toBe(48000);
    expect(thud.peakDbfs).toBeCloseTo(20 * Math.log10(max / 32768), 9);
    // a credential that does not act as the owner: numbers and ids only
    const a = await sounds(agent);
    for (const r of a.sounds) { expect(r, r.sfxId).not.toHaveProperty('heard'); expect(r, r.sfxId).not.toHaveProperty('recipe'); }
    expect(a.sounds.map((r) => r.contentSha256)).toEqual(o.sounds.map((r) => r.contentSha256));
    // ffmpeg that cannot start: sfx.ts's own refusal, never a made-up state (a runner that fails like a missing program)
    const missing = createSynth(async () => { throw new SynthFailure('unavailable', '', 'ENOENT'); });
    const rt = createSoundDesignRuntime({ store, gov, dataDir: dir }, { ...seams, synth: missing });
    const v = await rt.sounds({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, { ownerView: true, unheardAllowed: false, mode: 'guarded' });
    expect(v.unavailable?.code).toBe('sfx_unavailable');
    expect(v.sounds.every((r) => r.peakDbfs === null && r.contentSha256 === null && r.heard === 'unheard')).toBe(true);
  });

  it('plan route: a guarded-mode agent\'s answer holds no heard, recipe, droppedBad or booth word; an open-mode agent reads heard/unheard', async () => {
    const id = film('reader');
    await answer({ 'sfx.thud': 'bad', 'sfx.chime': 'bad' });
    const a = await planOf(agent, id);
    const text = JSON.stringify(a);
    for (const w of ['"heard"', 'recipe', 'droppedBad', 'unheard', 'booth', 'marked']) expect(text, w).not.toContain(w);
    expect(a.mode).toBe('guarded');
    // guarded reader (lead note after W1): nothing offered, a note that says why without any answer
    expect(a.plan.suggestions).toEqual([]);
    expect(a.note).toContain('guarded_reader');
    // open mode: the stamped agent acts as the owner
    await inOpen(async () => {
      const s = await sounds(agent);
      expect(s.sounds.find((r) => r.sfxId === 'sfx.thud')!.heard).toBe('bad');
      const p = await planOf(agent, id);
      expect(p.mode).toBe('open');
      expect(p.plan.droppedBad).toBeTypeOf('number');
      for (const x of p.plan.suggestions) { expect(x.sfxId).not.toBe('sfx.thud'); expect(x.reasons).toContain('unheard'); }
    });
  });
  it('plan route, open mode, a read-only credential (not stamped, does not act as the owner): suggestions are listed but never called unheard (it is not told the booth state either way)', async () => {
    const id = film('observer-open');
    await allOk();
    await inOpen(async () => {
      const p = await planOf(observer, id);
      expect(p.mode).toBe('open');
      expect(p.plan.suggestions.length).toBeGreaterThan(0);
      expect(JSON.stringify(p), 'the owner heard every sound: "unheard" would be untrue').not.toContain('unheard');
      expect(p.plan).not.toHaveProperty('droppedBad');
    });
  });

  it('D4 guarded: a bad sound is never suggested and the owner sentence counts the dropped ones; unheard is not offered and apply refuses 409 sound_not_heard; an ok whose played differs from this build\'s bytes counts as unheard', async () => {
    const id = film('guarded');
    await allOk();
    const before = await planOf(owner, id);
    const s = before.plan.suggestions[0]!;
    expect(s.reasons).not.toContain('unheard');
    // the cue's sound marked bad: never suggested again; every alternative bad too: dropped and counted for the owner
    await answer({ ...Object.fromEntries(SOUND_DESIGN_SOUNDS.map((x) => [x.id, 'ok'])), [s.sfxId]: 'bad' });
    const p1 = await planOf(owner, id);
    expect(p1.plan.suggestions.some((x) => x.sfxId === s.sfxId)).toBe(false);
    for (const x of p1.plan.suggestions) expect(x.alternatives).not.toContain(s.sfxId);
    await answer({ ...Object.fromEntries(SOUND_DESIGN_SOUNDS.map((x) => [x.id, 'ok'])), ...Object.fromEntries(CUE_ALTERNATIVES[s.kind].map((x) => [x, 'bad'])) });
    const p2 = await planOf(owner, id);
    expect(p2.plan.suggestions.some((x) => x.key === s.key)).toBe(false);
    expect(p2.plan.droppedBad).toBeGreaterThanOrEqual(1);
    // nothing answered: not offered in guarded mode, and applying the key by name is refused sound_not_heard
    writeOwnerReview(dir, { version: 1, answers: [] });
    const p3 = await planOf(owner, id);
    expect(p3.plan.suggestions).toEqual([]);
    const r = await apply(owner, id, { expectedRevision: p3.revision, keys: [s.key] });
    expect([r.status, r.body.error.code]).toEqual([409, SOUND_DESIGN_API.notHeard.code]);
    // «טוב» answered for other bytes than this build renders: unheard, same refusal
    await answer(Object.fromEntries(SOUND_DESIGN_SOUNDS.map((x) => [x.id, 'ok'])), 'other');
    expect((await sounds(owner)).sounds.every((x) => x.heard === 'unheard')).toBe(true);
    expect((await apply(owner, id, { expectedRevision: p3.revision, keys: [s.key] })).body.error.code).toBe(SOUND_DESIGN_API.notHeard.code);
    expect(store.getProject(id).revision).toBe(p3.revision);
  });

  it('D4 open: an unheard sound is placed, listed heard:false, and one succeeded sounddesign.apply job row with openWarnings[sound_unheard] appears in GET /api/v1/open-warnings; a bad one is still refused 409 sound_marked_bad', async () => {
    const id = film('open');
    writeOwnerReview(dir, { version: 1, answers: [] });
    await inOpen(async () => {
      const p = await planOf(owner, id);
      const s = p.plan.suggestions[0]!;
      expect(s.reasons).toContain('unheard');
      // a bad replacement is refused in open mode too
      const alt = CUE_ALTERNATIVES[s.kind].find((x) => x !== s.sfxId)!;
      await answer({ [alt]: 'bad' });
      const bad = await apply(owner, id, { expectedRevision: p.revision, keys: [s.key], replace: { [s.key]: alt } });
      expect([bad.status, bad.body.error.code]).toEqual([409, SOUND_DESIGN_API.markedBad.code]);
      const r = await apply(owner, id, { expectedRevision: p.revision, keys: [s.key] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.placed).toEqual([expect.objectContaining({ key: s.key, sfxId: s.sfxId, heard: false })]);
      expect(r.body.openWarnings).toHaveLength(1);
      expect(r.body.openWarnings[0]).toMatchObject({ code: 'sound_unheard', count: 1 });
      const ow = await rest(owner, 'GET', '/api/v1/open-warnings');
      const rows = ow.body.entries.filter((e: { type: string; projectId: string }) => e.type === SOUND_DESIGN_RECORD_JOB_TYPE && e.projectId === id);
      expect(rows).toHaveLength(1);
      expect(rows[0].warning.code).toBe('sound_unheard');
      expect(store.getJob(rows[0].jobId).status).toBe('succeeded');
    });
  });

  it('apply: 409 stale_revision at another revision; 422 unknown_suggestion, sound_not_alternative, nothing_chosen; levelStep −6 lowers by 6 dB; one revision, one history entry, logged as the caller', async () => {
    const id = film('apply');
    await allOk();
    const p = await planOf(owner, id);
    const [s1, s2] = p.plan.suggestions;
    expect(s2, 'the film offers at least two suggestions').toBeDefined();
    expect((await apply(owner, id, { expectedRevision: p.revision + 1, keys: [s1!.key] })).body.error.code).toBe(SOUND_DESIGN_API.staleRevision.code);
    expect((await apply(owner, id, { expectedRevision: p.revision, keys: ['title:clp_nope'] })).body.error.code).toBe(SOUND_DESIGN_API.unknownSuggestion.code);
    const notAlt = SOUND_DESIGN_SOUNDS.map((x) => x.id).find((x) => !CUE_ALTERNATIVES[s1!.kind].includes(x))!;
    const na = await apply(owner, id, { expectedRevision: p.revision, keys: [s1!.key], replace: { [s1!.key]: notAlt } });
    expect([na.status, na.body.error.code]).toEqual([422, SOUND_DESIGN_API.notAlternative.code]);
    expect((await apply(owner, id, { expectedRevision: p.revision, keys: [s1!.key], levelStep: { [s2!.key]: -6 } })).body.error.code).toBe(SOUND_DESIGN_API.unknownSuggestion.code);
    // nothing chosen: the body schema refuses an empty list first (400); the runtime's own answer is nothing_chosen
    expect((await apply(owner, id, { expectedRevision: p.revision, keys: [] })).status).toBe(400);
    const rt = createSoundDesignRuntime({ store, gov, dataDir: dir }, seams);
    await expect(rt.apply({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, id, { expectedRevision: p.revision, keys: [] }, { ownerView: true, unheardAllowed: false, mode: 'guarded' })).rejects.toMatchObject({ code: SOUND_DESIGN_API.nothingChosen.code, status: 422 });
    expect(store.getProject(id).revision).toBe(p.revision);
    const peaks = new Map((await sounds(owner)).sounds.map((x) => [x.sfxId, x.peakDbfs]));
    const r = await apply(owner, id, { expectedRevision: p.revision, keys: [s1!.key, s2!.key], levelStep: { [s2!.key]: -6 } });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.revision).toBe(p.revision + 1);
    const g1 = r.body.placed.find((x: { key: string }) => x.key === s1!.key), g2 = r.body.placed.find((x: { key: string }) => x.key === s2!.key);
    expect(g1.gain).toBe(soundLevel(s1!.sfxId, peaks.get(s1!.sfxId)!).gain);
    expect(g2.gain).toBe(soundLevel(s2!.sfxId, peaks.get(s2!.sfxId)!, -6).gain);
    expect(soundLevel(s2!.sfxId, peaks.get(s2!.sfxId)!, -6).gainDb).toBe(soundLevel(s2!.sfxId, peaks.get(s2!.sfxId)!).gainDb - 6);
    const doc = store.wholeProject(id).doc;
    const clipGain = (cid: string) => Object.values(doc.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((c) => c.id === cid) as { gain?: number; start: T.RationalTime } | undefined;
    expect(clipGain(g2.clipId)?.gain).toBe(g2.gain);
    expect(T.eq(clipGain(g1.clipId)!.start, s1!.start)).toBe(true);
    const events = store.eventsSince(id, p.revision);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ actor: 'user:local', ops: ['apply_sound_suggestions'] });
    // a placed key is served: not offered again, and applying it again is unknown
    const after = await planOf(owner, id);
    expect(after.plan.suggestions.some((x) => x.key === s1!.key)).toBe(false);
    expect(after.plan.runId).toBe(r.body.runId);
    expect(after.plan.trackId).toBe(r.body.trackId);
  });

  it('apply behind ONLY by a background commit (an automatic analysis or import that finished on its own) goes ahead, as Store.commit accepts it (ADR-0043 amendment)', async () => {
    const id = film('apply-behind-bg');
    await allOk();
    const p = await planOf(owner, id);
    const s1 = p.plan.suggestions[0]!;
    const late = { kind: 'audio', name: 'arrived-later.wav', contentHash: `sha256:${'e'.repeat(64)}`, byteSize: 10, container: 'wav', mimeType: 'audio/wav', duration: T.rt(1, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'fixture', importedAt: '2026-12-02T00:00:00.000Z', importedBy: 'test' } };
    store.commit({ projectId: id, actor: 'user:local', allowInternal: true, kind: 'background', ops: [{ op: 'import_asset', args: { asset: late } }] });
    const r = await apply(owner, id, { expectedRevision: p.revision, keys: [s1.key] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.revision).toBe(p.revision + 2);
  });

  it('D5: one undo restores the document byte-identical (canonical JSON); redo equal; D5a/D5b/D5c through the real store', async () => {
    await allOk();
    // D5b: a new asset is removed by undo and back on redo
    const id = film('undo');
    const p = await planOf(owner, id);
    const s = p.plan.suggestions[0]!;
    const hash = (await sounds(owner)).sounds.find((x) => x.sfxId === s.sfxId)!.contentSha256!;
    const before = docOf(id);
    const r = await apply(owner, id, { expectedRevision: p.revision, keys: [s.key] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const applied = docOf(id);
    expect(assetsWith(id, hash)).toBe(1);
    expect((await rest(owner, 'POST', `/api/v1/projects/${id}/undo`, {})).status).toBe(200);
    expect(docOf(id)).toBe(before);
    expect(assetsWith(id, hash)).toBe(0);
    expect((await rest(owner, 'POST', `/api/v1/projects/${id}/redo`, {})).status).toBe(200);
    expect(docOf(id)).toBe(applied);
    // D5c: a second apply with the same sound → still one asset with that content
    const q = await planOf(owner, id);
    const same = q.plan.suggestions.find((x) => x.sfxId === s.sfxId) ?? q.plan.suggestions.find((x) => CUE_ALTERNATIVES[x.kind].includes(s.sfxId));
    expect(same, 'a second suggestion that can take the same sound').toBeDefined();
    const r2 = await apply(owner, id, { expectedRevision: q.revision, keys: [same!.key], ...(same!.sfxId === s.sfxId ? {} : { replace: { [same!.key]: s.sfxId } }) });
    expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    expect(assetsWith(id, hash)).toBe(1);
    // D5a: the sound already in the project before the apply stays after undo, document byte-identical
    const id2 = film('undo-a');
    const made = await makeSfx(store, s.sfxId, 'user:local');
    store.commit({ projectId: id2, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: made } }] });
    const p2 = await planOf(owner, id2);
    const k = p2.plan.suggestions.find((x) => x.sfxId === s.sfxId)!;
    const b2 = docOf(id2);
    expect((await apply(owner, id2, { expectedRevision: p2.revision, keys: [k.key] })).status).toBe(200);
    expect(assetsWith(id2, hash)).toBe(1);
    expect((await rest(owner, 'POST', `/api/v1/projects/${id2}/undo`, {})).status).toBe(200);
    expect(docOf(id2)).toBe(b2);
    expect(assetsWith(id2, hash)).toBe(1);
  });

  it('C5/D8: ducking set on a created track only from the plan\'s fully transcribed tracks; none without a transcript or on an existing track', async () => {
    await allOk();
    const id = film('duck');
    // the speech-source decision is the planner's (W1, C5); here the server's half: what it passes to the op
    const speech = { sources: [] as string[] };
    const planner = (await import('@pulseframe/core')).planSoundSuggestions;
    const sent: unknown[] = [];
    const spyGov = new Proxy(gov, { get: (t, k) => (k === 'commitAs' ? (p: never, req: { ops: { args: unknown }[] }) => { sent.push(req.ops[0]!.args); return t.commitAs(p, req as never); } : (t as never)[k]) });
    const rt2 = createSoundDesignRuntime({ store, gov: spyGov, dataDir: dir }, { ...seams, planner: (d, i) => ({ ...planner(d, i), speechSources: speech.sources }) });
    const me = { actor: 'user:local', kind: 'user' as const, scopes: ['observe', 'edit'] as ('observe' | 'edit')[] };
    const ctx = { ownerView: true, unheardAllowed: false, mode: 'guarded' as const };
    // no transcript anywhere: created track, duck null
    const pl = await rt2.plan(me, id, undefined, ctx);
    await rt2.apply(me, id, { expectedRevision: pl.revision, keys: [pl.plan.suggestions[0]!.key] }, ctx);
    expect(sent.at(-1)).toMatchObject({ track: { create: true }, duck: null });
    // a fully transcribed source named by the plan, but the track exists now: duck null (ducking is set only when the op creates it)
    speech.sources = ['trk_speech'];
    const pl2 = await rt2.plan(me, id, undefined, ctx);
    await rt2.apply(me, id, { expectedRevision: pl2.revision, keys: [pl2.plan.suggestions[0]!.key] }, ctx);
    expect(sent.at(-1)).toMatchObject({ track: { trackId: expect.any(String) }, duck: null });
    // a fresh film whose plan names a source: created track with duck on exactly those tracks
    const id2 = film('duck-2');
    const pl3 = await rt2.plan(me, id2, undefined, ctx);
    const keys = [pl3.plan.suggestions[0]!.key];
    // trk_speech is a forced name not in this film: the real op refuses it through set_ducking's own check (nothing committed)
    await expect(rt2.apply(me, id2, { expectedRevision: pl3.revision, keys }, ctx)).rejects.toThrow();
    expect(sent.at(-1)).toMatchObject({ track: { create: true }, duck: { sourceTrackIds: ['trk_speech'] } });
  });

  // «הציעו שוב» through the real op: its `served` check skips exactly the args.again keys whose recorded clip is gone
  it('«הציעו שוב» (again: true): a sound removed by hand is listed removedByHand, unknown without the flag, placed again with it, and recorded on the same run', async () => {
    await allOk();
    const id = film('again');
    const p = await planOf(owner, id);
    const s = p.plan.suggestions[0]!;
    const r = await apply(owner, id, { expectedRevision: p.revision, keys: [s.key] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const clipId = r.body.placed[0].clipId;
    store.commit({ projectId: id, actor: 'user:local', ops: [{ op: 'delete_clip', args: { clipId } }] });
    const q = await planOf(owner, id);
    expect(q.plan.removedByHand.map((x) => x.key)).toContain(s.key);
    expect(q.plan.suggestions.some((x) => x.key === s.key)).toBe(false);
    expect((await apply(owner, id, { expectedRevision: q.revision, keys: [s.key] })).body.error.code).toBe(SOUND_DESIGN_API.unknownSuggestion.code);
    const again = await apply(owner, id, { expectedRevision: q.revision, keys: [s.key], again: true });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.runId).toBe(r.body.runId);
    const run = soundDesignRunOf(store.wholeProject(id).doc)!;
    expect(run.params.cues[s.key]!.clipId).toBe(again.body.placed[0].clipId);
    // a key whose clip is still live is not "again": it stays served
    expect((await apply(owner, id, { expectedRevision: again.body.revision, keys: [s.key], again: true })).body.error.code).toBe(SOUND_DESIGN_API.unknownSuggestion.code);
  });

  it('D11 open: an edit-grant agent applies over MCP as one undoable step logged as itself', async () => {
    await allOk();
    const id = film('mcp');
    await inOpen(async () => {
      const p = await planOf(agent, id);
      const res = await rpc(agent, 'tools/call', { name: 'apply_sound_suggestions', arguments: { projectId: id, expectedRevision: p.revision, keys: [p.plan.suggestions[0]!.key] } });
      const out = JSON.parse(res.result.content[0].text);
      expect(out.revision, res.result.content[0].text).toBe(p.revision + 1);
      expect(store.eventsSince(id, p.revision)).toEqual([expect.objectContaining({ actor: 'agent:local', ops: ['apply_sound_suggestions'] })]);
    });
  });
});
