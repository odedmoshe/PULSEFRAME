/**
 * Lead contracts of «הצעות סאונד» on the server (wave 8 sounddesign): the ten sounds exist in SFX with the pinned seconds and category
 * (D1), the booth registers them as used by sound suggestions (verify C13), the heard rule (C3: restart, another ffmpeg line, a missing
 * `played`, `skip`), and the builders' todo rows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { SOUND_DESIGN_API, SOUND_DESIGN_SOUNDS, BoothItemSchema, type BoothAnswer } from '@pulseframe/core';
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
import { heardOf, SOUND_DESIGN_MCP_TOOLS, SOUND_DESIGN_ROUTES } from './soundDesign/contract.ts';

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
  const gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov);
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov);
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

describe('checks first, then the runtime (501 sounddesign_not_built until W2)', () => {
  it('guarded mode: the owner reaches the runtime on every route; an agent reads but is refused owner_required on apply; an observer cannot apply', async () => {
    for (const route of SOUND_DESIGN_ROUTES) {
      const [m, u, b] = call(route);
      const o = await rest(owner, m, u, b);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, status: 501, code: SOUND_DESIGN_API.notBuilt.code });
      const a = await rest(agent, m, u, b);
      expect({ route, code: a.body?.error?.code }).toEqual({ route, code: m === 'POST' ? SOUND_DESIGN_API.ownerRequired.code : SOUND_DESIGN_API.notBuilt.code });
    }
    const [m, u, b] = call('POST /api/v1/projects/:id/sound-suggestions/apply');
    expect((await rest(observer, m, u, b)).status).toBe(403);
  });
  it('open mode: an agent that may edit gets past S1 to the runtime\'s answer', async () => {
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try {
      const [m, u, b] = call('POST /api/v1/projects/:id/sound-suggestions/apply');
      expect((await rest(agent, m, u, b)).body?.error?.code).toBe(SOUND_DESIGN_API.notBuilt.code);
      expect((await rest(observer, m, u, b)).status).toBe(403);
    } finally { auth.serverMode = before; }
  });
  it('MCP: both tools are listed; apply in guarded mode is refused owner_required for an agent', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools.map((t: { name: string }) => t.name);
    for (const t of SOUND_DESIGN_MCP_TOOLS) expect(tools).toContain(t);
    expect((await rpc(agent, 'tools/call', { name: 'apply_sound_suggestions', arguments: { projectId: pid, ...APPLY } })).result.content[0].text).toContain(SOUND_DESIGN_API.ownerRequired.code);
    expect((await rpc(agent, 'tools/call', { name: 'get_sound_suggestions', arguments: { projectId: pid } })).result.content[0].text).toContain(SOUND_DESIGN_API.notBuilt.code);
  });
});

// W2 (opus): what the server must make pass (plan §5 D4–D8 and verify C3–C6, C10; re-decision 2026-12-02). Write each as a real test.
describe('W2 todo', () => {
  it.todo('sounds route: ten rows; peak measured on this process\'s render (stereo 48 kHz s16, max over channels); contentSha256 equals makeSfx\'s; heard/recipe only for actsAsOwner; unavailable carries sfx_unavailable when ffmpeg is missing');
  it.todo('plan route: a guarded-mode agent\'s answer holds no heard, recipe, droppedBad or booth word; an open-mode agent reads heard/unheard');
  it.todo('D4 guarded: a bad sound is never suggested and the owner sentence counts the dropped ones; unheard is not offered and apply refuses 409 sound_not_heard; an ok whose played differs from this build\'s bytes counts as unheard');
  it.todo('D4 open: an unheard sound is placed, listed heard:false, and one succeeded sounddesign.apply job row with openWarnings[sound_unheard] appears in GET /api/v1/open-warnings; a bad one is still refused 409 sound_marked_bad');
  it.todo('apply: 409 stale_revision at another revision; 422 unknown_suggestion, sound_not_alternative, nothing_chosen; levelStep −6 lowers by 6 dB; one revision, one history entry, logged as the caller');
  it.todo('D5: one undo restores the document byte-identical (canonical JSON); redo equal; D5a/D5b/D5c through the real store');
  it.todo('C5/D8: ducking set on a created track only from fully transcribed tracks; none without a transcript');
});
