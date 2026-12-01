/**
 * The engine routes and their service (engines/routes.ts, W2) through the real app and the real MCP handler, with a LABELLED STAND-IN
 * runner (no engine runs here; W1's runner has its own tests in job.test.ts) and W1's real pure helpers substituteArgs / scanScript
 * (core engineCheck.ts). What is checked is the routes'
 * own part: recipe expansion, the facts as 422 engine_bad_request with details.problems, 404 engine_unknown / engine_unknown_recipe,
 * the scan as warnings with offsets (never a refusal), 429 engine_busy with Retry-After (the script / argument template / text inputs
 * are stored as blobs at submit by the runner, C7: job.test.ts), `then` applied as the submitter when the job succeeds (C3; a refusal leaves the job succeeded with
 * the reason in autoApply), apply with expectedRevision and the engine_sound_unlinked warning, the link address check (127.0.0.1
 * refused by the DEFAULT policy, engine_link_address; a home-network address is the source warning link_private_network; YouTube's
 * terms quoted), the recipe of an asset rebuilt from its record and blobs with missing inputs named, and view_engine_run's log page and
 * stills.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ENGINE_API, ENGINE_JOB_TYPE, type ApplyEngineResultOutput, type EngineApplyRequest, type EngineJobReport, type EngineLinkRequest, type EngineRunRequest } from '@pulseframe/core';
import { Auth } from '../auth.ts';
import { Capabilities } from '../capabilities.ts';
import { loadConfig, type Config } from '../config.ts';
import { Derivatives } from '../derive.ts';
import { Exporter } from '../export.ts';
import { Governance, type Principal } from '../governance.ts';
import { createApp } from '../http.ts';
import { createMcp } from '../mcp.ts';
import { Presence } from '../presence.ts';
import { ApiError, Store } from '../store.ts';
import { engineError, type EngineRunner } from './contract.ts';
import { createEngineService, ENGINE_BUSY_RETRY_SECONDS, engineJobEventFields, logPageOf } from './routes.ts';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const hash = (c: string) => `sha256:${c.repeat(64)}`;

/** LABELLED STAND-IN runner: records what the routes hand it, keeps jobs as real store rows, runs nothing. */
function standInRunner(store: Store, dir: string) {
  const calls = { start: [] as { req: EngineRunRequest; meta: unknown; actor: string }[], startLink: [] as EngineLinkRequest[], apply: [] as { jobId: string; req: EngineApplyRequest; actor: string }[] };
  let applyAnswer: (jobId: string) => { revision: number; output: ApplyEngineResultOutput; warnings: [] } = () => ({ revision: 1, output: { assetIds: { o: 'ast_x' }, primaryAssetId: 'ast_x', deduplicated: false }, warnings: [] });
  const logFile = path.join(dir, 'standin-log.txt');
  fs.writeFileSync(logFile, Array.from({ length: 450 }, (_, i) => `[err] line ${i}`).join('\n') + '\n');
  const runner: EngineRunner = {
    list: async () => [],
    start: async (p, projectId, req, meta) => { calls.start.push({ req, meta, actor: p.actor }); return { jobId: store.createJob(projectId, ENGINE_JOB_TYPE, p.actor, { engine: req.engine }).id }; },
    startLink: async (p, projectId, req) => { calls.startLink.push(req); return { jobId: store.createJob(projectId, ENGINE_JOB_TYPE, p.actor, { engine: 'yt-dlp' }).id }; },
    report: (projectId, jobId) => {
      let j; try { j = store.getJob(jobId); } catch { throw engineError('jobNotFound', { jobId }); }
      if (j.projectId !== projectId || j.type !== ENGINE_JOB_TYPE) throw engineError('jobNotFound', { jobId });
      const r: EngineJobReport = { jobId, status: j.status as EngineJobReport['status'], stage: 'done', engine: 'ffmpeg', mode: 'graph', name: 'stand-in', submittedBy: j.actor, progress: null, warnings: [],
        outputs: [{ name: 'wave', kind: 'video', sha256: hash('a'), bytes: 1, stills: [hash('b'), hash('c'), hash('d')] }] };
      return r;
    },
    log: () => ({ path: logFile, bytes: fs.statSync(logFile).size }),
    output: () => ({ path: logFile, bytes: 1, kind: 'video', ext: 'webm' }),
    still: () => ({ png: PNG }),
    apply: async (p, _projectId, jobId, req) => { calls.apply.push({ jobId, req, actor: p.actor }); return applyAnswer(jobId); },
    dismiss: () => {},
    cancel: (jobId) => ({ jobId, status: 'canceled', outcome: 'removed-from-queue' }),
  };
  return { runner, calls, setApply: (f: typeof applyAnswer) => { applyAnswer = f; } };
}

let dir: string, cfg: Config, store: Store, auth: Auth, gov: Governance, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, stand: ReturnType<typeof standInRunner>;
let pid = '', ownerCookie = '', cam = '', song = '';
const base = () => `http://127.0.0.1:${cfg.port}`;
type Who = () => Record<string, string>;
const bearer = (token: () => string): Who => () => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${token()}`, 'content-type': 'application/json' });
const agent = bearer(() => auth.tokens.agent);
const owner: Who = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  return { status: r.status, headers: r.headers, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
let rpcId = 0;
async function rpc(who: Who, method: string, params: unknown): Promise<any> {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...who(), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }));
  const text = await r.text();
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
}
const P = () => `/api/v1/projects/${pid}`;
const ARGV = (extra: Partial<EngineRunRequest> = {}) => ({ engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:src}', '-vf', 'hqdn3d', '{out:o}'], inputs: { src: { assetId: cam } }, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'copy', ...extra });
const prov = { origin: 'fixture', importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-engines-routes-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 25, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  stand = standInRunner(store, dir);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov);
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, undefined, { engines: stand.runner });
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'engines routes', width: 640, height: 360 }).doc.id;
  const r = store.commit({ projectId: pid, actor: 'system', allowInternal: true, ops: [
    { op: 'import_asset', args: { asset: { kind: 'video', name: 'cam.mp4', contentHash: hash('1'), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: { value: '10', timescale: 1 }, video: { width: 640, height: 360, frameRate: { num: 30, den: 1 }, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov } } },
    { op: 'import_asset', args: { asset: { kind: 'audio', name: 'song.wav', contentHash: hash('2'), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: { value: '10', timescale: 1 }, audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: prov } } },
  ] });
  cam = r.results![0]!.output!.assetId as string; song = r.results![1]!.output!.assetId as string;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { store.db.prepare('UPDATE jobs SET status = ? WHERE type = ? AND status IN (?, ?, ?)').run('canceled', ENGINE_JOB_TYPE, 'queued', 'running', 'cancel-requested'); stand.calls.start.length = 0; stand.calls.apply.length = 0; stand.calls.startLink.length = 0; });

describe('engine routes (W2) with a labelled stand-in runner', () => {
  it('GET /api/v1/engines/recipes lists the three recipes for any reader', async () => {
    const r = await rest(agent, 'GET', '/api/v1/engines/recipes');
    expect(r.status).toBe(200);
    expect(r.body.recipes.map((x: any) => x.id)).toEqual(['engines.waveform', 'engines.ass', 'engines.denoise']);
  });
  it('a recipe run is expanded against the project, and handed to the runner (which stores its script as a blob) with its recipe id and version', async () => {
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, { recipe: { id: 'engines.waveform', values: { colour: '#00ff00' } }, inputs: { sound: { assetId: song } } });
    expect(r.status).toBe(202);
    const s = stand.calls.start.at(-1)!;
    expect(s.req.script).toBe('[0:a]aformat=channel_layouts=mono,showwaves=s=640x240:mode=cline:rate=30/1:colors=0x00FF00,format=yuva420p[wave]');
    expect(s.meta).toEqual({ recipe: { id: 'engines.waveform', version: 1 }, warnings: [] });
    expect((await rest(owner, 'POST', `${P()}/engines/runs`, { recipe: { id: 'engines.nope', values: {} } })).body.error.code).toBe(ENGINE_API.unknownRecipe.code);
    const bad = await rest(owner, 'POST', `${P()}/engines/runs`, { recipe: { id: 'engines.waveform', values: { colour: 'green' } }, inputs: { sound: { assetId: cam } } });
    expect({ status: bad.status, code: bad.body.error.code, problems: bad.body.error.details.problems }).toEqual({ status: 422, code: 'engine_bad_request', problems: ['the field colour needs a colour as #RRGGBB, not "green"'] });
  });
  it('the ASS recipe hands its text input to the runner and stages Heebo by default', async () => {
    const ass = 'Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,שלום';
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, { recipe: { id: 'engines.ass', values: {} }, text: ass });
    expect(r.status).toBe(202);
    const s = stand.calls.start.at(-1)!;
    expect(s.req.inputs).toEqual({ subs: { text: ass, ext: 'ass' }, font: { font: 'Heebo' } });
  });
  it('facts the schema cannot see are 422 engine_bad_request with every problem listed; an unknown engine is 404; yt-dlp offers no run_engine mode', async () => {
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV({ args: ['-i', '{in:nope}', '{out:o}'], inputs: { src: { assetId: 'ast_none' }, f: { font: 'Comic Sans' } }, primary: 'zz' } as never));
    expect(r.status).toBe(422);
    expect(r.body.error.code).toBe('engine_bad_request');
    expect(r.body.error.details.problems).toEqual([
      'the input src names a file that is not in this project, or a font that is not in the catalogue',
      'the input f names a file that is not in this project, or a font that is not in the catalogue',
      'the primary zz is not a video, audio or picture output of this run',
      'the command names {in:nope}, which is not an input, an output or a known value (argument 2)',
    ]);
    expect((await rest(owner, 'POST', `${P()}/engines/runs`, ARGV({ engine: 'blender' }))).body.error.code).toBe('engine_unknown');
    expect((await rest(owner, 'POST', `${P()}/engines/runs`, ARGV({ engine: 'test.stand-in', mode: 'script', args: undefined, script: '[]' } as never))).status).toBe(404); // registered only with PF_ENGINES_TEST=1
    const y = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV({ engine: 'yt-dlp' }));
    expect(y.status).toBe(422);
    expect(y.body.error.details.problems[0]).toMatch(/does not run in argv mode .*import_video_link/);
    const g = await rest(owner, 'POST', `${P()}/engines/runs`, { engine: 'ffmpeg', mode: 'graph', outputs: [{ name: 'o', kind: 'video', ext: 'webm', expect: { sameLengthAs: 'x' } }], name: 'g' });
    expect(g.body.error.details.problems).toEqual(['a graph run needs its script', 'the output o is to be as long as x, which is not a file input']);
    expect(stand.calls.start).toEqual([]);
  });
  it('the text scan never refuses: its findings come back as warnings with offsets in the 202 answer and go to the runner', async () => {
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV({ args: ['-i', '{in:src}', '-vf', 'movie=../x.png', '{out:o}'] }));
    expect(r.status).toBe(202);
    expect(r.body.warnings.map((w: any) => [w.why, w.at])).toEqual([['engine_scan', 16], ['engine_path', 22]]);
    expect(r.body.warnings[1].message).toMatch(/outside its run folder: \.\. \(at character 22\)/); // W1's real scanScript names the '..' it found
    expect((stand.calls.start.at(-1)!.meta as any).warnings).toEqual(r.body.warnings);
  });
  it(`capacity, not permission: a credential with ${4} queued runs gets 429 engine_busy with Retry-After`, async () => {
    for (let i = 0; i < 4; i++) store.createJob(pid, ENGINE_JOB_TYPE, 'user:local', { engine: 'ffmpeg' });
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV());
    expect({ status: r.status, code: r.body.error.code, retry: r.headers.get('retry-after') }).toEqual({ status: 429, code: 'engine_busy', retry: String(ENGINE_BUSY_RETRY_SECONDS) });
  });
  it('C3: then is applied when the job succeeds, as the submitter (an agent in open mode), with no revision of the run request; the report says so', async () => {
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try {
      const r = await rest(agent, 'POST', `${P()}/engines/runs`, ARGV({ then: { replaceAssetId: cam } }));
      expect(r.status).toBe(202);
      const jobId = r.body.jobId as string;
      expect((await rest(agent, 'GET', `${P()}/engines/runs/${jobId}`)).body.autoApply).toEqual({ status: 'waiting' });
      store.updateJob(jobId, { status: 'succeeded' });
      await vi.waitFor(() => expect(stand.calls.apply.length).toBe(1));
      expect(stand.calls.apply[0]).toEqual({ jobId, req: { then: { replaceAssetId: cam } }, actor: stand.calls.start.at(-1)!.actor });
      expect(stand.calls.apply[0]!.actor).toMatch(/^agent:/);
      await vi.waitFor(async () => expect((await rest(agent, 'GET', `${P()}/engines/runs/${jobId}`)).body.autoApply).toEqual({ status: 'applied', revision: 1 }));
      // the ids vanished meanwhile: the job stays succeeded, the result waits, the reason in words
      stand.setApply(() => { throw new ApiError(404, 'not_found', 'no clip that the result can serve shows the file ast_gone', {}, 'Choose a file that is on the timeline.'); });
      const r2 = await rest(agent, 'POST', `${P()}/engines/runs`, ARGV({ then: { replaceAssetId: cam } }));
      store.updateJob(r2.body.jobId, { status: 'succeeded' });
      await vi.waitFor(async () => expect((await rest(agent, 'GET', `${P()}/engines/runs/${r2.body.jobId}`)).body.autoApply.status).toBe('refused'));
      const rep = (await rest(agent, 'GET', `${P()}/engines/runs/${r2.body.jobId}`)).body;
      expect({ status: rep.status, error: rep.autoApply.error }).toEqual({ status: 'succeeded', error: { code: 'not_found', message: 'no clip that the result can serve shows the file ast_gone', hint: 'Choose a file that is on the timeline.' } });
    } finally { auth.serverMode = before; stand.setApply(() => ({ revision: 1, output: { assetIds: { o: 'ast_x' }, primaryAssetId: 'ast_x', deduplicated: false }, warnings: [] })); }
  });
  it('apply passes expectedRevision through and turns unlinkedClipIds into the warning engine_sound_unlinked', async () => {
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV());
    stand.setApply(() => ({ revision: 7, output: { assetIds: { o: 'ast_x' }, primaryAssetId: 'ast_x', deduplicated: false, replacedClipIds: ['clp_v'], unlinkedClipIds: ['clp_a'] }, warnings: [] }));
    const a = await rest(owner, 'POST', `${P()}/engines/runs/${r.body.jobId}/apply`, { then: { replaceAssetId: cam }, expectedRevision: 3 });
    expect(a.status).toBe(200);
    expect(stand.calls.apply.at(-1)!.req).toEqual({ then: { replaceAssetId: cam }, expectedRevision: 3 });
    expect(a.body.warnings).toEqual([{ why: 'engine_sound_unlinked', message: 'the result has no sound, so the linked sound clips clp_a keep the old file and are no longer linked' }]);
    stand.setApply(() => ({ revision: 1, output: { assetIds: { o: 'ast_x' }, primaryAssetId: 'ast_x', deduplicated: false }, warnings: [] }));
  });
  it('link: the DEFAULT address policy refuses 127.0.0.1 and ::1 (engine_link_address, nothing started); a public host starts with engine_link_unchecked', async () => {
    for (const url of ['http://127.0.0.1:8787/watch', 'http://[::1]/x', 'http://0.0.0.0/']) {
      const r = await rest(owner, 'POST', `${P()}/engines/link`, { url });
      expect({ url, status: r.status, code: r.body.error.code }).toEqual({ url, status: 422, code: 'engine_link_address' });
    }
    expect(stand.calls.startLink).toEqual([]);
    const r = await rest(owner, 'POST', `${P()}/engines/link`, { url: 'http://93.184.216.34/video' });
    expect(r.status).toBe(202);
    expect(r.body.warnings.map((w: any) => w.why)).toEqual(['engine_link_unchecked']);
  });
  it('link through the service: every resolved address is checked (one loopback address refuses), a home-network address is the source warning link_private_network, YouTube\'s terms are quoted', async () => {
    const owners: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
    const addrs: Record<string, string[]> = { 'mixed.example': ['93.184.216.34', '127.0.0.1'], 'nas.example': ['192.168.1.20'], 'www.youtube.com': ['142.250.0.1'] };
    const svc = createEngineService(store, gov, stand.runner, { lookup: async (h) => addrs[h] ?? [] });
    await expect(svc.link(owners, pid, { url: 'https://mixed.example/v' })).rejects.toMatchObject({ code: 'engine_link_address', details: { host: 'mixed.example', address: '127.0.0.1' } });
    await expect(svc.link(owners, pid, { url: 'https://nowhere.example/v' })).rejects.toMatchObject({ code: 'engine_bad_request' });
    const nas = await svc.link(owners, pid, { url: 'https://nas.example/v' });
    expect(nas.sourceWarnings).toEqual([{ code: 'link_private_network', termIds: [], message: 'the link leads to a home-network address (nas.example)' }]);
    const yt = await svc.link(owners, pid, { url: 'https://www.youtube.com/watch?v=abc' });
    expect(yt.warnings.map((w) => w.why)).toEqual(['engine_link_unchecked', 'engine_site_terms']);
    expect(yt.warnings[1]!.message).toContain('You are not allowed to: access, reproduce, download');
  });
  it('the recipe of an asset is rebuilt from its engine record and blobs; an input no longer in the project is named; a file without a record is 404 engine_no_recipe', async () => {
    const args = ['-i', '{in:src}', '-vf', 'hqdn3d=4', '{out:clean}'];
    const tmp = path.join(dir, 'args.json'); fs.writeFileSync(tmp, JSON.stringify(args));
    const { createHash } = await import('node:crypto');
    const argsSha = `sha256:${createHash('sha256').update(JSON.stringify(args)).digest('hex')}`;
    store.putBlob(argsSha, tmp, fs.statSync(tmp).size, 'application/json');
    const record = { v: 1, engine: 'ffmpeg', engineVersion: '6.1.1', engineSha256: hash('f'), descriptorVersion: '1.0.0', mode: 'argv', argsSha256: argsSha, argCount: args.length,
      inputs: { src: { assetId: 'ast_deleted' }, font: { font: 'Heebo', files: [{ file: 'heebo-hebrew-400-normal.woff2', sha256: hash('e') }] } }, outputs: [{ name: 'clean', kind: 'video', ext: 'mp4' }], output: 'clean',
      recipe: { id: 'engines.denoise', version: 1, values: { strength: '4' } }, jobId: 'job_x', logSha256: hash('9'), seconds: 1, warnings: [] };
    const asset = { kind: 'video', name: 'clean.mp4', contentHash: hash('3'), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: { value: '10', timescale: 1 }, video: { width: 640, height: 360, frameRate: { num: 30, den: 1 }, codec: 'h264', rotation: 0, frameCount: 300 }, provenance: { origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'user:local', engine: record } };
    const c = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'apply_engine_result', args: { assets: [asset], primary: 'clean' } }] });
    const id = (c.results![0]!.output as unknown as ApplyEngineResultOutput).primaryAssetId;
    const r = await rest(agent, 'GET', `${P()}/engines/assets/${id}/recipe`);
    expect(r.status).toBe(200);
    expect(r.body.request).toEqual({ engine: 'ffmpeg', mode: 'argv', name: 'clean.mp4', args, inputs: { src: { assetId: 'ast_deleted' }, font: { font: 'Heebo' } }, outputs: record.outputs, primary: 'clean', recipe: { id: 'engines.denoise', values: { strength: '4' } }, then: { replaceAssetId: id } });
    expect(r.body.missingInputs).toEqual(['src']);
    expect((await rest(agent, 'GET', `${P()}/engines/assets/${cam}/recipe`)).body.error.code).toBe('engine_no_recipe');
  });
  it('view_engine_run (MCP) answers the report, ONE log page (the last 200 lines by default, cut to 4000 characters, with next) and the stills as images', async () => {
    const r = await rest(owner, 'POST', `${P()}/engines/runs`, ARGV());
    store.updateJob(r.body.jobId, { status: 'succeeded' });
    const v = await rpc(owner, 'tools/call', { name: 'view_engine_run', arguments: { projectId: pid, jobId: r.body.jobId } });
    expect(v.result.isError).toBeFalsy();
    const body = JSON.parse(v.result.content[0].text);
    expect(body.report.jobId).toBe(r.body.jobId);
    expect(body.log.lines.at(-1)).toBe('[err] line 449');
    expect(body.log.lines.join('\n').length).toBeLessThanOrEqual(4000);
    expect(v.result.content[0].text.length).toBeLessThan(6000);
    expect(v.result.content.filter((x: any) => x.type === 'image').length).toBe(3);
    const first = JSON.parse((await rpc(owner, 'tools/call', { name: 'view_engine_run', arguments: { projectId: pid, jobId: r.body.jobId, logFrom: 0, logLines: 10 } })).result.content[0].text).log;
    expect(first).toMatchObject({ from: 0, next: 10, totalLines: 450 });
    expect(first.lines).toEqual(Array.from({ length: 10 }, (_, i) => `[err] line ${i}`));
  });
  it('run_engine (MCP) takes a recipe run too', async () => {
    const m = await rpc(owner, 'tools/call', { name: 'run_engine', arguments: { projectId: pid, recipe: { id: 'engines.denoise', values: {} }, inputs: { clip: { assetId: cam } } } });
    expect(m.result.isError).toBeFalsy();
    expect(stand.calls.start.at(-1)!.req.args).toContain('hqdn3d=4');
  });
  it('the engine contract resource is built from the core tables, the descriptors and the recipes', async () => {
    const r = await rpc(owner, 'resources/read', { uri: 'pulseframe://engines/contract' });
    const text = r.result.contents[0].text as string;
    for (const s of ['[k:v]', 'engine_output_empty', 'engine_scan', 'engines.ass', 'ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts', '--use-extractors', 'No paid model']) expect(text, s).toContain(s);
  });
});

describe('log pages (logPageOf)', () => {
  const text = Array.from({ length: 30 }, (_, i) => `l${i}`).join('\n');
  it('negative from counts from the end; a page says where to read on; long lines are cut to the character budget', () => {
    expect(logPageOf(text, { logFrom: -5 })).toEqual({ from: 25, lines: ['l25', 'l26', 'l27', 'l28', 'l29'], totalLines: 30, next: null, cut: false });
    expect(logPageOf(text, { logFrom: 3, logLines: 2 })).toEqual({ from: 3, lines: ['l3', 'l4'], totalLines: 30, next: 5, cut: false });
    const long = logPageOf(Array.from({ length: 5 }, () => 'x'.repeat(1500)).join('\n'), { logFrom: 0 });
    expect(long.lines.length).toBe(2);
    expect(long).toMatchObject({ next: 2, cut: true });
    expect(logPageOf('', {})).toEqual({ from: 0, lines: [], totalLines: 0, next: null, cut: false });
    // the default page is the END of the log: the last lines that fit the budget (a failure's last words), earlier pages by logFrom
    const wide = Array.from({ length: 300 }, (_, i) => `${String(i).padStart(3, '0')} ${'y'.repeat(96)}`).join('\n');
    const end = logPageOf(wide, {});
    expect(end.lines.at(-1)!.startsWith('299 ')).toBe(true);
    expect(end).toMatchObject({ next: null, cut: true, totalLines: 300 });
    expect(end.from).toBe(300 - end.lines.length);
    expect(end.lines.join('\n').length).toBeLessThanOrEqual(4000);
  });
});

describe('the event stream carries what «הרצות אחרונות» reads (integration join g)', () => {
  it('an engine.run job event names its project, submitter, run name and engine; nothing of the script or inputs; other jobs get nothing', () => {
    const f = engineJobEventFields({ type: ENGINE_JOB_TYPE, projectId: 'prj_1', actor: 'agent:a1', input: { name: 'waveform', engine: 'ffmpeg', scriptSha256: 'sha256:x', inputs: { a: { assetId: 'ast_1' } } } });
    expect(f).toEqual({ projectId: 'prj_1', actor: 'agent:a1', name: 'waveform', engine: 'ffmpeg' });
    expect(engineJobEventFields({ type: 'export', projectId: 'prj_1', actor: 'x', input: { name: 'n' } })).toBeNull();
  });
  it('the SSE job event of an engine.run row carries them (http.ts /events)', async () => {
    const r = await app.fetch(new Request(`${base()}${P()}/events`, { headers: owner() }));
    expect(r.status).toBe(200);
    const reader = r.body!.getReader();
    let text = '';
    const read = async (until: (t: string) => boolean) => { const end = Date.now() + 5000; while (!until(text) && Date.now() < end) { const c = await Promise.race([reader.read(), new Promise<null>((ok) => setTimeout(() => ok(null), 200))]); if (c && !c.done) text += Buffer.from(c.value).toString('utf8'); } };
    await read((t) => t.includes('event: hello'));
    store.events.emit('job', { projectId: pid, id: 'job_eng_ev', type: ENGINE_JOB_TYPE, status: 'running', stage: 'running', actor: 'agent:a1', input: { name: 'by an agent', engine: 'ffmpeg' }, output: null, error: null });
    await read((t) => t.includes('job_eng_ev'));
    await reader.cancel();
    const data = JSON.parse(text.split('\n').find((l) => l.startsWith('data:') && l.includes('job_eng_ev'))!.slice(5));
    expect(data).toMatchObject({ id: 'job_eng_ev', type: ENGINE_JOB_TYPE, status: 'running', projectId: pid, actor: 'agent:a1', name: 'by an agent', engine: 'ffmpeg' });
    expect(data.input).toBeUndefined();
  });
});
