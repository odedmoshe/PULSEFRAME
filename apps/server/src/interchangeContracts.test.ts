/**
 * Lead contracts of «ייצוא/ייבוא ציר זמן» on the server (wave 8 interchange): the routes are registered, documented and classified; the
 * checks come first (scope, project, propose refused, body cap 413) and then the runtime (built: export answers 200, a file that is not
 * an OTIO timeline is 422 ix_unreadable); the MCP tools are listed and the internal op is not (verify C7: no op enters the tool list); the builders' todo rows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { INTERCHANGE_API, INTERCHANGE_PURE_BUILT, IX_LIMITS, TIMELINE_IMPORT_OP, TIMELINE_IMPORT_OP_BUILT, type OpCall } from '@pulseframe/core';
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
import { INTERCHANGE_MCP_TOOLS, INTERCHANGE_ROUTES } from './interchange/contract.ts';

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
let rpcId = 0;
async function rpc(who: Who, method: string, params: unknown): Promise<any> {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...who(), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }));
  const text = await r.text();
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
}
const BODY = { content: '{"OTIO_SCHEMA":"Timeline.1"}', fileName: 'cut.otio' };
const call = (route: string): [string, string, unknown] => {
  const [m, p] = route.split(' ') as [string, string];
  const u = p.replace(':id', pid);
  return m === 'GET' ? [m, `${u}?format=otio`, undefined] : [m, u, BODY];
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-interchange-contract-'));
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
  pid = store.createProject({ name: 'interchange contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('the interchange routes are registered, documented and classified', () => {
  it('every route is in OpenAPI and the people-surface table, none owner-only; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of INTERCHANGE_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly: false });
      expect({ route, classified: route in PEOPLE_REST_SURFACES }).toEqual({ route, classified: true });
    }
    for (const t of INTERCHANGE_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
});

describe('checks first, then the runtime (built: export 200, an unreadable file 422)', () => {
  it('the owner and an edit agent reach the runtime on every route (no gate in guarded mode beyond scopes); an observer reads but cannot import', async () => {
    for (const route of INTERCHANGE_ROUTES) {
      const [m, u, b] = call(route);
      // BODY is a Timeline.1 with no Stack: the runtime reads it and refuses it as unreadable (the checks before it passed)
      const reached = m === 'GET' ? { status: 200, code: undefined } : { status: 422, code: INTERCHANGE_API.unreadable.code };
      for (const who of [owner, agent]) {
        const r = await rest(who, m, u, b);
        expect({ route, status: r.status, code: r.body?.error?.code }).toEqual({ route, ...reached });
      }
      const o = await rest(observer, m, u, b);
      expect({ route, status: o.status }).toEqual({ route, status: route.endsWith('/timeline-import') ? 403 : reached.status });
    }
  });
  it('a bad format or body is 400 before the runtime; an unknown project 404', async () => {
    expect((await rest(owner, 'GET', `/api/v1/projects/${pid}/timeline-export?format=edl`)).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/timeline-import/plan`, { content: 'x' })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/timeline-import`, '{not json')).status).toBe(400);
    expect((await rest(owner, 'GET', '/api/v1/projects/prj_none/timeline-export?format=otio')).status).toBe(404);
  });
  it('a body over 8 MiB is 413 ix_too_large before parsing', async () => {
    const big = JSON.stringify({ content: 'x'.repeat(IX_LIMITS.maxBodyBytes + 16), fileName: 'big.otio' });
    const r = await rest(owner, 'POST', `/api/v1/projects/${pid}/timeline-import/plan`, big);
    expect({ status: r.status, code: r.body?.error?.code }).toEqual({ status: 413, code: 'ix_too_large' });
  });
  it('a propose-mode grant is refused the import up front (a proposal cannot carry the internal op); it may still plan', async () => {
    const g = gov.createGrant({ name: 'proposer', mode: 'propose', projectIds: [pid] }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] });
    const proposer = bearer(() => g.token);
    const r = await rest(proposer, 'POST', `/api/v1/projects/${pid}/timeline-import`, BODY);
    expect({ status: r.status, code: r.body?.error?.code }).toEqual({ status: 403, code: INTERCHANGE_API.proposeOnly.code });
    expect((await rest(proposer, 'POST', `/api/v1/projects/${pid}/timeline-import/plan`, BODY)).body?.error?.code).toBe(INTERCHANGE_API.unreadable.code);
  });
  it('MCP: the three tools are listed and the internal op is not; import over 2 MB content is refused ix_too_large', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools.map((t: { name: string }) => t.name);
    for (const t of INTERCHANGE_MCP_TOOLS) expect(tools).toContain(t);
    expect(tools).not.toContain(TIMELINE_IMPORT_OP);
    const r = await rpc(agent, 'tools/call', { name: 'import_timeline', arguments: { projectId: pid, content: 'x'.repeat(IX_LIMITS.maxMcpContentBytes + 1), fileName: 'a.otio' } });
    expect(JSON.stringify(r)).toContain('ix_too_large');
    const e = await rpc(agent, 'tools/call', { name: 'export_timeline', arguments: { projectId: pid, format: 'otio' } });
    expect(e.result?.isError ?? false).toBe(false);
    const text = (e.result.content as { type: string; text: string }[]).find((x) => x.type === 'text')!.text;
    expect(text).toContain('Timeline.1');
    expect(text).not.toContain(INTERCHANGE_API.notBuilt.code);
  });
});

describe('builders (todo until built)', () => {
  // W2 rows. A row that needs W1's reader / writer / planner / op body runs only once they are built (INTERCHANGE_PURE_BUILT and
  // TIMELINE_IMPORT_OP_BUILT): before the merge it is skipped, after the merge the integrator runs it.
  const R = { num: 30, den: 1 };
  const fr = (n: number) => T.frameTime(n, R);
  const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
  const video = { kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'e'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(20, 1), video: { width: 1280, height: 720, frameRate: R, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov };
  const lut = { kind: 'lut' as const, name: 'look.cube', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'cube', mimeType: 'text/plain', duration: T.ZERO, provenance: prov };
  const BUILT = INTERCHANGE_PURE_BUILT && TIMELINE_IMPORT_OP_BUILT;
  let bp = '', videoId = '', lutId = '', shortId = '', variantId = '';
  const commit = (projectId: string, ops: OpCall[]) => store.commit({ projectId, actor: 'user:local', allowInternal: true, ops });
  const P = (sub: string) => `/api/v1/projects/${bp}${sub}`;
  beforeAll(() => {
    bp = store.createProject({ name: 'interchange builders', frameRate: R }).doc.id;
    const r = commit(bp, [{ op: 'import_asset', args: { asset: video } }, { op: 'import_asset', args: { asset: lut } }]);
    videoId = r.results[0]!.output!.assetId as string; lutId = r.results[1]!.output!.assetId as string;
    commit(bp, [{ op: 'add_clip', args: { assetId: videoId, start: fr(0), duration: fr(60) } }, { op: 'add_clip', args: { assetId: videoId, start: fr(60), duration: fr(45), sourceIn: fr(120) } }, { op: 'add_marker', args: { time: fr(15), label: 'beat', color: 'green' } }]);
    shortId = commit(bp, [{ op: 'add_sequence', args: { name: 'Short / one' } }]).results[0]!.output!.sequenceId as string;
    variantId = commit(bp, [{ op: 'add_variant', args: { name: 'vertical', width: 720, height: 1280 } }]).results[0]!.output!.variantId as string;
  });
  /** every file under the data dir with its size (C14: nothing new may appear) */
  const files = (root: string): string[] => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name)).filter((f) => !/\.(db|sqlite)(-wal|-shm|-journal)?$/.test(f)).sort();

  it('W2: an unknown sequence or variant is 404 before anything else (outputDoc first, C9)', async () => {
    expect((await rest(owner, 'GET', P('/timeline-export?format=otio&sequenceId=seq_none'))).body?.error?.code).toBe('not_found');
    expect((await rest(owner, 'GET', P('/timeline-export?format=xmeml&variantId=var_none'))).status).toBe(404);
  });
  it.runIf(BUILT)('W2: export answers {fileName, text, notes} for the main sequence, a short and a linked format', async () => {
    const rev = store.getProject(bp).revision;
    const main = await rest(owner, 'GET', P('/timeline-export?format=otio'));
    expect({ status: main.status, fileName: main.body.fileName, mime: main.body.mimeType, seq: main.body.sequenceId, variant: main.body.variantId, tried: main.body.tried, schema: JSON.parse(main.body.text).OTIO_SCHEMA })
      .toEqual({ status: 200, fileName: 'interchange builders.otio', mime: 'application/json', seq: store.getProject(bp).doc.mainSequenceId, variant: null, tried: false, schema: 'Timeline.1' });
    expect(Array.isArray(main.body.notes)).toBe(true);
    const short = await rest(owner, 'GET', P(`/timeline-export?format=xmeml&sequenceId=${shortId}`));
    expect({ status: short.status, fileName: short.body.fileName, seq: short.body.sequenceId }).toEqual({ status: 200, fileName: 'Short _ one.xml', seq: shortId });
    expect(short.body.text).toContain('<xmeml version="4">');
    const v = await rest(agent, 'GET', P(`/timeline-export?format=otio&variantId=${variantId}`));
    expect({ status: v.status, variant: v.body.variantId, noted: v.body.notes.some((n: { code: string }) => n.code === 'ix_variant') }).toEqual({ status: 200, variant: variantId, noted: true });
    // nothing was written by an export
    expect(store.getProject(bp).revision).toBe(rev);
  });
  it.runIf(BUILT)('W2: export reads the document through forPrincipal: a person field never reaches the file for a credential without people access', async () => {
    const before = store.getProject(bp).revision;
    commit(bp, [{ op: 'add_person', args: { name: 'Noa', birthDate: '2019-03-04' } }]);
    for (const format of ['otio', 'xmeml']) {
      const r = await rest(observer, 'GET', P(`/timeline-export?format=${format}`));
      expect(r.status).toBe(200);
      expect(JSON.stringify(r.body)).not.toContain('2019-03-04');
    }
    expect(store.getProject(bp).revision).toBe(before + 1);
  });
  it.runIf(BUILT)('W2: plan answers the revision, the summary, rateDiffers with maxShiftFrames, media rows with bindings (hash / name / none), and notes; nothing is written', async () => {
    const text = (await rest(owner, 'GET', P('/timeline-export?format=otio'))).body.text as string;
    const rev = store.getProject(bp).revision;
    const plan = await rest(agent, 'POST', P('/timeline-import/plan'), { content: text, fileName: 'cut.otio' });
    expect(plan.status).toBe(200);
    expect({ revision: plan.body.revision, fileName: plan.body.fileName, clips: plan.body.summary.clips, rateDiffers: plan.body.rateDiffers, shift: plan.body.maxShiftFrames, projectRate: plan.body.summary.projectRate })
      .toEqual({ revision: rev, fileName: 'cut.otio', clips: 4, rateDiffers: false, shift: 0, projectRate: R });
    expect(plan.body.media.map((m: { binding: { how: string; assetId: string | null } }) => [m.binding.how, m.binding.assetId])).toEqual([['hash', videoId]]);
    expect(Array.isArray(plan.body.notes)).toBe(true);
    // metadata stripped (a foreign-looking file): bound by name
    const stripped = JSON.stringify(JSON.parse(text, (k, v) => (k === 'metadata' ? {} : v)));
    const byName = await rest(agent, 'POST', P('/timeline-import/plan'), { content: stripped, fileName: 'cut.otio' });
    expect(byName.body.media.map((m: { binding: { how: string } }) => m.binding.how)).toEqual(['name']);
    // into a 25 fps project with no files: rate differs, nothing bound
    const other = store.createProject({ name: 'other rate', frameRate: { num: 25, den: 1 } }).doc.id;
    const p25 = await rest(owner, 'POST', `/api/v1/projects/${other}/timeline-import/plan`, { content: text, fileName: 'cut.otio' });
    expect({ rateDiffers: p25.body.rateDiffers, how: p25.body.media.map((m: { binding: { how: string } }) => m.binding.how), shiftIsNumber: typeof p25.body.maxShiftFrames }).toEqual({ rateDiffers: true, how: ['none'], shiftIsNumber: 'number' });
    expect(store.getProject(bp).revision).toBe(rev);
  });
  it.runIf(BUILT)('W2: import reads and plans again from content, applies the owner\'s bindings (ix_unknown_ref, ix_bad_binding), commits ONE apply_timeline_import as the caller; one undo removes it', async () => {
    const text = (await rest(owner, 'GET', P('/timeline-export?format=otio'))).body.text as string;
    const unknown = await rest(agent, 'POST', P('/timeline-import'), { content: text, fileName: 'cut.otio', bindings: { m99: videoId } });
    expect({ status: unknown.status, code: unknown.body?.error?.code }).toEqual({ status: 422, code: 'ix_unknown_ref' });
    for (const bad of [lutId, 'ast_none']) {
      const r = await rest(agent, 'POST', P('/timeline-import'), { content: text, fileName: 'cut.otio', bindings: { m0: bad } });
      expect({ bad, status: r.status, code: r.body?.error?.code }).toEqual({ bad, status: 422, code: 'ix_bad_binding' });
    }
    const before = store.getProject(bp);
    const r = await rest(agent, 'POST', P('/timeline-import'), { content: text, fileName: 'cut.otio', name: 'Imported cut' });
    expect(r.status).toBe(200);
    const after = store.getProject(bp);
    expect({ revision: r.body.revision, oneStep: after.revision - before.revision, placed: r.body.placed, missing: r.body.missing, name: after.doc.sequences[r.body.sequenceId]?.name, tx: typeof r.body.transactionId })
      .toEqual({ revision: after.revision, oneStep: 1, placed: 4, missing: 0, name: 'Imported cut', tx: 'string' });
    const log = store.db.prepare('SELECT actor, ops FROM transactions WHERE project_id = ? ORDER BY revision DESC LIMIT 1').get(bp) as { actor: string; ops: string };
    expect({ actor: log.actor, ops: (JSON.parse(log.ops) as { op: string }[]).map((o) => o.op) }).toEqual({ actor: 'agent:local', ops: [TIMELINE_IMPORT_OP] });
    const undo = await rest(agent, 'POST', P('/undo'), {});
    expect(undo.status).toBe(200);
    expect(Object.keys(store.getProject(bp).doc.sequences).sort()).toEqual(Object.keys(before.doc.sequences).sort());
    // the owner leaves the file unbound: a red «חסר:» marker instead of the clips
    const un = await rest(owner, 'POST', P('/timeline-import'), { content: text, fileName: 'cut.otio', bindings: { m0: null } });
    expect({ status: un.status, placed: un.body.placed, missing: un.body.missing > 0 }).toEqual({ status: 200, placed: 0, missing: true });
    const marks = Object.values(store.getProject(bp).doc.markers ?? {}).filter((m) => m.sequenceId === un.body.sequenceId);
    expect(marks.some((m) => m.color === 'red' && m.label.startsWith('חסר: '))).toBe(true);
    await rest(owner, 'POST', P('/undo'), {});
  });
  it.runIf(BUILT)('W2: import against an older expectedRevision is 409 stale_revision', async () => {
    const text = (await rest(owner, 'GET', P('/timeline-export?format=otio'))).body.text as string;
    const plan = await rest(owner, 'POST', P('/timeline-import/plan'), { content: text, fileName: 'cut.otio' });
    commit(bp, [{ op: 'add_marker', args: { time: fr(30), label: 'moved on' } }]);
    const r = await rest(owner, 'POST', P('/timeline-import'), { content: text, fileName: 'cut.otio', expectedRevision: plan.body.revision });
    expect({ status: r.status, code: r.body?.error?.code }).toEqual({ status: 409, code: INTERCHANGE_API.staleRevision.code });
  });
  it.runIf(BUILT)('integration: a 2,000-clip file is ONE apply_timeline_import (one revision, one undo restores the document); 2,001 clips are refused 422 before planning', async () => {
    const rng = (start: number, v: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 30.0, value: start }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 30.0, value: v } });
    const clipAt = (k: number) => ({ OTIO_SCHEMA: 'Clip.2', metadata: {}, name: `c${k}`, enabled: true, markers: [], effects: [], source_range: rng(k % 590, 3),
      media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', metadata: {}, name: 'talk.mp4', target_url: 'talk.mp4', available_range: rng(0, 600) } }, active_media_reference_key: 'DEFAULT_MEDIA' });
    const otio = (n: number, perTrack: number) => JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', metadata: {}, name: 'big', global_start_time: null, tracks: { OTIO_SCHEMA: 'Stack.1', metadata: {}, name: 'tracks', source_range: null, effects: [], markers: [], enabled: true,
      children: Array.from({ length: Math.ceil(n / perTrack) }, (_, t) => ({ OTIO_SCHEMA: 'Track.1', metadata: {}, name: `V${t + 1}`, source_range: null, effects: [], markers: [], enabled: true, kind: t % 2 ? 'Audio' : 'Video',
        children: Array.from({ length: Math.min(perTrack, n - t * perTrack) }, (_, k) => clipAt(t * perTrack + k)) })) } });
    const tooMany = await rest(owner, 'POST', P('/timeline-import'), { content: otio(2001, 500), fileName: 'big.otio' });
    expect({ status: tooMany.status, code: tooMany.body?.error?.code }).toEqual({ status: 422, code: 'ix_too_large' });
    const before = store.getProject(bp);
    const t0 = performance.now();
    const r = await rest(owner, 'POST', P('/timeline-import'), { content: otio(2000, 500), fileName: 'big.otio' });
    const ms = performance.now() - t0;
    expect({ status: r.status, placed: r.body.placed, skipped: r.body.skipped.length }).toEqual({ status: 200, placed: 2000, skipped: 0 });
    const after = store.getProject(bp);
    expect(after.revision - before.revision).toBe(1);
    const log = store.db.prepare('SELECT ops FROM transactions WHERE project_id = ? ORDER BY revision DESC LIMIT 1').get(bp) as { ops: string };
    expect((JSON.parse(log.ops) as { op: string }[]).map((o) => o.op)).toEqual([TIMELINE_IMPORT_OP]);
    const clips = after.doc.sequences[r.body.sequenceId]!.tracks.reduce((n, t) => n + t.clips.length, 0);
    expect(clips).toBe(2000);
    expect((await rest(owner, 'POST', P('/undo'), {})).status).toBe(200);
    expect(JSON.stringify(store.getProject(bp).doc)).toBe(JSON.stringify(before.doc));
    console.log(`2,000-clip import: one request ${Math.round(ms)} ms (one sample, not a benchmark)`);
  }, 60_000);
  it.runIf(BUILT)('W2: a target_url of http://127.0.0.1:1/x or ../../etc/passwd opens and fetches nothing; no new file appears in the data dir (C14)', async () => {
    const rng = (v: number) => ({ OTIO_SCHEMA: 'TimeRange.1', start_time: { OTIO_SCHEMA: 'RationalTime.1', rate: 30.0, value: 0.0 }, duration: { OTIO_SCHEMA: 'RationalTime.1', rate: 30.0, value: v } });
    const clipOf = (name: string, url: string) => ({ OTIO_SCHEMA: 'Clip.2', metadata: {}, name, enabled: true, markers: [], effects: [], source_range: rng(30),
      media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', metadata: {}, name, target_url: url, available_range: rng(300) } }, active_media_reference_key: 'DEFAULT_MEDIA' });
    const otio = JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', metadata: {}, name: 'hostile', global_start_time: null, tracks: { OTIO_SCHEMA: 'Stack.1', metadata: {}, name: 'tracks', source_range: null, effects: [], markers: [], enabled: true,
      children: [{ OTIO_SCHEMA: 'Track.1', metadata: {}, name: 'V1', source_range: null, effects: [], markers: [], enabled: true, kind: 'Video', children: [clipOf('x', 'http://127.0.0.1:1/x'), clipOf('passwd', '../../etc/passwd')] }] } });
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async (...a: Parameters<typeof fetch>) => { fetched++; return realFetch(...a); }) as typeof fetch;
    const filesBefore = files(dir);
    try {
      const plan = await rest(owner, 'POST', P('/timeline-import/plan'), { content: otio, fileName: 'hostile.otio' });
      expect(plan.status).toBe(200);
      expect(plan.body.media.map((m: { name: string; binding: { how: string } }) => [m.name, m.binding.how])).toEqual([['x', 'none'], ['passwd', 'none']]);
      const imp = await rest(owner, 'POST', P('/timeline-import'), { content: otio, fileName: 'hostile.otio' });
      expect({ status: imp.status, placed: imp.body.placed, missing: imp.body.missing }).toEqual({ status: 200, placed: 0, missing: 2 });
    } finally { globalThis.fetch = realFetch; }
    expect(fetched).toBe(0);
    expect(files(dir)).toEqual(filesBefore);
    await rest(owner, 'POST', P('/undo'), {});
  });
});
