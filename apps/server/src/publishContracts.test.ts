/**
 * The server contract of «פרסום» (wave 8 publish; publish/contract.ts), through the real app and the real MCP handler, with W1's
 * runtime (publish/runtime.ts) and W2's adapter (publish/youtube.ts) wired as index.ts wires them, one PublishDeps for both. YouTube is
 * the LABELLED `double: youtube` on 127.0.0.9 port 0 (packages/evals/src/doubles/publish/youtube.ts), never Google; the adapter
 * is wrapped only to record what the job handed it. What it pins:
 * - every route registered, documented and classified; the client and sign-in routes owner-only, the rest not;
 * - FLOOR C9d in both modes: an agent storing the Google client or signing in gets 403 owner_required, even in open mode;
 * - P1: in guarded mode an agent is refused publish_guarded on publishing and on the folder; in open mode it gets past to the
 *   owner's own answer (no approval step); an observer cannot publish;
 * - the MCP tools are listed, each findable by its first sentence (find_tools shows ≤ 160 characters) with the words an agent
 *   searches by, and none signs in; cancel_job and POST /jobs/:id/cancel of a `publish` job reach the publish runtime;
 * - the providers' descriptors speak core's destination ids.
 * Rows are named after the proof checks of publish-proof.ts; P1 and P3–P7 live with the adapter (publish/youtube.test.ts,
 * signIn.test.ts, oauth.test.ts) against the same double. The last block walks every route and tool for the double's secrets.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { describeCredits, PUBLISH_API, PUBLISH_DESTINATIONS, PUBLISH_JOB_TYPE, PUBLISH_LIMITS, type CreditLine } from '@pulseframe/core';
import { DESTINATION_DESCRIPTORS } from '@pulseframe/providers';
import { Auth } from './auth.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { Exporter, ExportOptionsSchema } from './export.ts';
import { Governance } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { buildOpenApi } from './openapi.ts';
import { PEOPLE_MCP_TOOLS, PEOPLE_REST_SURFACES } from './peopleSurfaces.ts';
import { Presence } from './presence.ts';
import { DOUBLE_CLIENT, followAuthorize, startYoutubeDouble, youtubeDoubleTest, YOUTUBE_DOUBLE_LABEL, type YoutubeDouble } from '../../../packages/evals/src/doubles/publish/youtube.ts';
import { defaultAddressPolicy } from './connectors/fetch.ts';
import { ConnectorKeyStore } from './connectors/keys.ts';
import { PUBLISH_MCP_TOOLS, PUBLISH_ROUTES, type PublishDeps, type YoutubeAdapter, type YoutubeUploadCtx } from './publish/contract.ts';
import { createPublishRuntime, type PublishRuntimeImpl } from './publish/runtime.ts';
import { createYoutubeAdapter } from './publish/youtube.ts';
import { Speech } from './speech.ts';
import { Store } from './store.ts';

let dir: string, cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, speech: Speech, capabilities: Capabilities;
let pid = '', ownerCookie = '', publish: PublishRuntimeImpl, outDir = '';
const ytCalls: YoutubeUploadCtx[] = [];
let d: YoutubeDouble;
/** W2's real adapter against the LABELLED `double: youtube`, wrapped only to record what the job handed it. */
let youtube: YoutubeAdapter;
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
const META = { title: 'A walk', visibility: 'private', madeForKids: false };
const BODY: Record<string, unknown> = {
  'PUT /api/v1/publish/settings': { folder: '/tmp' },
  'PUT /api/v1/publish/youtube/client': { clientId: '123456-abc.apps.googleusercontent.com', clientSecret: 'stand-in-secret' }, // labelled stand-in, not a credential
  'POST /api/v1/projects/:id/publish/plan': { destination: 'youtube', exportJobId: 'job_none' },
  'POST /api/v1/projects/:id/publish': { destination: 'youtube', exportJobId: 'job_none', meta: META },
};
const call = (route: string): [string, string, unknown] => { const [m, p] = route.split(' ') as [string, string]; return [m, p.replace(':id', pid), BODY[route] ?? (m === 'GET' || m === 'DELETE' ? undefined : {})]; };
const FLOOR = new Set(['PUT /api/v1/publish/youtube/client', 'DELETE /api/v1/publish/youtube/client', 'POST /api/v1/publish/youtube/sign-in', 'DELETE /api/v1/publish/youtube/sign-in']);
const GUARDED = new Set(['PUT /api/v1/publish/settings', 'POST /api/v1/projects/:id/publish']);
/** The owner's own answer per route, in PUBLISH_ROUTES order (the client is stored, then forgotten, so sign-in finds none: 409). */
const BUILT: Record<string, { status: number; code: string | undefined }> = {
  'GET /api/v1/publish/destinations': { status: 200, code: undefined },
  'GET /api/v1/publish/settings': { status: 200, code: undefined },
  'PUT /api/v1/publish/settings': { status: 200, code: undefined },
  'PUT /api/v1/publish/youtube/client': { status: 200, code: undefined },
  'DELETE /api/v1/publish/youtube/client': { status: 200, code: undefined },
  'POST /api/v1/publish/youtube/sign-in': { status: 409, code: PUBLISH_API.notConnected.code },
  'DELETE /api/v1/publish/youtube/sign-in': { status: 200, code: undefined },
  'POST /api/v1/projects/:id/publish/plan': { status: 400, code: PUBLISH_API.notAnExport.code },
  'POST /api/v1/projects/:id/publish': { status: 400, code: PUBLISH_API.notAnExport.code },
};

beforeAll(async () => {
  d = await startYoutubeDouble();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 25, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  const gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  speech = new Speech(store, cfg);
  // as index.ts: ONE PublishDeps for the runtime and the adapter (tests add the double's seams and shorter waits)
  const deps: PublishDeps = { cfg, store, gov, keys: new ConnectorKeyStore(dir), test: youtubeDoubleTest(d, defaultAddressPolicy) };
  const real = createYoutubeAdapter(deps, { retryDelayMs: 10, readBackDelayMs: 10 });
  youtube = { ...real, upload: (ctx) => { ytCalls.push(ctx); return real.upload(ctx); } };
  publish = createPublishRuntime(deps, youtube);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov, speech, undefined, { publish });
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, speech, { publish });
  outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-contract-out-'));
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'publish contract' }).doc.id;
});
afterAll(async () => {
  await publish.stop(); await mcp.close(); await speech.stop(); await capabilities.stop(); store.close(); await d.close();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(outDir, { recursive: true, force: true });
});

describe('the publish routes are registered, documented and classified', () => {
  it('every route is in OpenAPI and the people-surface table; exactly the client and sign-in routes are owner-only; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of PUBLISH_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      const own = FLOOR.has(route);
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly: own });
      expect({ route, classified: route in PEOPLE_REST_SURFACES, ownerOnly: (PEOPLE_REST_SURFACES[route] ?? []).includes('owner-only') }).toEqual({ route, classified: true, ownerOnly: own });
    }
    for (const t of PUBLISH_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
  it('the providers\' descriptors speak core\'s destination ids; YouTube asks only the upload scope and names its hosts', () => {
    expect(DESTINATION_DESCRIPTORS.map((d) => d.id).sort()).toEqual([...PUBLISH_DESTINATIONS].sort());
    const yt = DESTINATION_DESCRIPTORS.find((d) => d.id === 'youtube')!;
    expect(yt.auth.kind === 'oauth-loopback-pkce' && yt.auth.scopes).toEqual(['https://www.googleapis.com/auth/youtube.upload']);
    for (const u of Object.values(yt.endpoints!)) expect(yt.apiHosts).toContain(new URL(u).hostname === 'www.youtube.com' ? 'www.googleapis.com' : new URL(u).hostname);
  });
});

describe('checks first, then the runtime\'s own answer', () => {
  it('guarded mode: the owner reaches the runtime on every route; an agent is refused owner_required on the floor routes and publish_guarded on publishing and the folder; an observer cannot publish', async () => {
    for (const route of PUBLISH_ROUTES) {
      const [m, u, b] = call(route);
      const o = await rest(owner, m, u, b);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, ...BUILT[route] });
      const a = await rest(agent, m, u, b);
      const want = FLOOR.has(route) ? PUBLISH_API.ownerRequired.code : GUARDED.has(route) ? PUBLISH_API.guarded.code : BUILT[route]!.code;
      expect({ route, code: a.body?.error?.code }).toEqual({ route, code: want });
    }
    const [m, u, b] = call('POST /api/v1/projects/:id/publish');
    expect((await rest(observer, m, u, b)).status).toBe(403);
  });
  it('open mode: an agent that may edit gets past P1 to the owner\'s own answer; the floor routes stay the owner\'s (C9d)', async () => {
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try {
      for (const route of PUBLISH_ROUTES) {
        const [m, u, b] = call(route);
        const a = await rest(agent, m, u, b);
        expect({ route, code: a.body?.error?.code }).toEqual({ route, code: FLOOR.has(route) ? PUBLISH_API.ownerRequired.code : BUILT[route]!.code });
      }
    } finally { auth.serverMode = before; }
  });
  it('bodies are checked before the runtime: an unknown key, a raw upload address, a client id with spaces are 400', async () => {
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/publish`, { ...(BODY['POST /api/v1/projects/:id/publish'] as object), sessionUrl: 'https://x' })).status).toBe(400);
    expect((await rest(owner, 'PUT', '/api/v1/publish/youtube/client', { clientId: 'has spaces in it', clientSecret: 'stand-in-secret' })).status).toBe(400);
    expect((await rest(owner, 'PUT', '/api/v1/publish/settings', { folder: '' })).status).toBe(400);
  });
});

describe('MCP', () => {
  it('the tools are listed, none signs in, and each is found by its first sentence (find_tools shows ≤ 160 characters)', async () => {
    const tools = (await rpc(owner, 'tools/list', {})).result.tools as { name: string; description: string }[];
    for (const t of PUBLISH_MCP_TOOLS) {
      const d = tools.find((x) => x.name === t)!;
      expect(d, t).toBeDefined();
      const first = d.description.split(/(?<=\.)\s/)[0]!;
      expect(first.length, t).toBeLessThanOrEqual(160);
      expect(first, t).toMatch(/publish|YouTube|upload|folder/i);
    }
    expect(tools.map((t) => t.name).filter((n) => /sign_?in|youtube_client|connect/i.test(n))).toEqual([]);
  });
  it('as the agent in guarded mode publish_video is refused publish_guarded; in open mode it reaches the runtime (not_an_export for a missing job); list_destinations lists both', async () => {
    const args = { projectId: pid, ...(BODY['POST /api/v1/projects/:id/publish'] as object) };
    expect((await rpc(agent, 'tools/call', { name: 'publish_video', arguments: args })).result.content[0].text).toContain(PUBLISH_API.guarded.code);
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try { expect((await rpc(agent, 'tools/call', { name: 'publish_video', arguments: args })).result.content[0].text).toContain(PUBLISH_API.notAnExport.code); } finally { auth.serverMode = before; }
    const listed = JSON.parse((await rpc(agent, 'tools/call', { name: 'list_destinations', arguments: {} })).result.content[0].text) as { destination: string; state: string }[];
    expect(listed.map((d) => d.destination)).toEqual(['youtube', 'folder']);
  });
  it('cancelling a publish job reaches the publish runtime over REST and MCP, never another kind\'s canceller', async () => {
    const job = store.createJob(pid, PUBLISH_JOB_TYPE, 'user:local', { destination: 'youtube' });
    const r = await rest(owner, 'POST', `/api/v1/jobs/${job.id}/cancel`, {});
    expect([r.status, r.body?.status, r.body?.outcome]).toEqual([200, 'canceled', 'removed-from-queue']);
    expect(store.getJob(job.id).error?.code).toBe('canceled');
    const m = await rpc(owner, 'tools/call', { name: 'cancel_job', arguments: { jobId: job.id } });
    expect(JSON.parse(m.result.content[0].text)).toMatchObject({ jobId: job.id, outcome: 'already-finished' });
  });
});

/** A finished export job of the contract project with a synthetic file in the store's out/ folder (as export.ts records it). */
function exportJob(licence?: unknown) {
  const j = store.createJob(pid, 'export', 'user:local', {});
  const file = `${j.id}.mp4`, buf = Buffer.alloc(3000, 4);
  fs.writeFileSync(path.join(store.outDir, file), buf);
  store.updateJob(j.id, { status: 'succeeded', output: { file, bytes: buf.length, mimeType: 'video/mp4', options: { format: 'mp4-h264-aac' }, manifest: { output: { width: 1920, height: 1080 } }, ...(licence ? { licence } : {}) } });
  return { id: j.id, sha: createHash('sha256').update(buf).digest('hex') };
}
async function finished(jobId: string) {
  for (let i = 0; i < 200; i++) { const j = store.getJob(jobId); if (['succeeded', 'failed', 'canceled'].includes(j.status)) return j; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error(`job ${jobId} did not finish`);
}
async function asOpen<T>(f: () => Promise<T>): Promise<T> { const before = auth.serverMode; auth.serverMode = () => 'open'; try { return await f(); } finally { auth.serverMode = before; } }

/** The owner stores the double's labelled client and signs in through the double's authorize page (plays the owner's browser). */
async function ownerSignsIn() {
  expect((await rest(owner, 'PUT', '/api/v1/publish/youtube/client', DOUBLE_CLIENT)).status).toBe(200);
  const s = await rest(owner, 'POST', '/api/v1/publish/youtube/sign-in', {});
  expect(s.status).toBe(200);
  expect((await followAuthorize(s.body.authorizeUrl)).status).toBe(200);
  for (let i = 0; i < 100 && (await rest(owner, 'GET', '/api/v1/publish/destinations')).body[0].state !== 'ready'; i++) await new Promise((r) => setTimeout(r, 10));
  expect((await rest(owner, 'GET', '/api/v1/publish/destinations')).body[0].state).toBe('ready');
}

describe('the runtime rows with the real adapter against the labelled double (P1, P3–P7: publish/youtube.test.ts, signIn.test.ts, oauth.test.ts)', () => {
  beforeAll(async () => { expect(YOUTUBE_DOUBLE_LABEL).toBe('double: youtube'); await ownerSignsIn(); });
  it('W1 P2 publish with the default visibility: an agent in open mode gets 202 with publish_outward and visibility_default_private; the adapter sent "private"; the publish is in the open-mode warnings list', async () => {
    const e = exportJob();
    const r = await asOpen(() => rest(agent, 'POST', `/api/v1/projects/${pid}/publish`, { destination: 'youtube', exportJobId: e.id, meta: { title: 'A walk', madeForKids: false } }));
    expect(r.status).toBe(202);
    expect((r.body.warnings as { code: string }[]).map((w) => w.code)).toEqual(expect.arrayContaining(['publish_outward', 'visibility_default_private']));
    const job = await finished(r.body.jobId);
    expect([job.status, job.output?.visibility]).toEqual(['succeeded', 'private']);
    expect(ytCalls.find((c) => c.jobId === r.body.jobId)?.meta.visibility).toBe('private');
    expect((d.inserts.at(-1) as { status: { privacyStatus: string } }).status.privacyStatus).toBe('private');
    const log = (await rest(owner, 'GET', '/api/v1/open-warnings')).body.entries as { jobId: string; type: string; warning: { code: string; en: string } }[];
    expect(log.find((x) => x.jobId === r.body.jobId)).toMatchObject({ type: PUBLISH_JOB_TYPE, warning: { code: 'agent_publish', en: expect.stringContaining('YouTube · private') } });
    // the owner's own publish is not an open-mode warning
    const o = await rest(owner, 'POST', `/api/v1/projects/${pid}/publish`, { destination: 'youtube', exportJobId: e.id, meta: { title: 'By the owner', madeForKids: false } });
    await finished(o.body.jobId);
    expect(((await rest(owner, 'GET', '/api/v1/open-warnings')).body.entries as { jobId: string }[]).some((x) => x.jobId === o.body.jobId)).toBe(false);
  });
  it('W1 P8 the same idempotencyKey twice: one job, one upload', async () => {
    const e = exportJob();
    const body = { destination: 'youtube', exportJobId: e.id, meta: { title: 'Once', madeForKids: false }, idempotencyKey: 'contract-p8' };
    const a = await rest(owner, 'POST', `/api/v1/projects/${pid}/publish`, body);
    await finished(a.body.jobId);
    const b = await rest(owner, 'POST', `/api/v1/projects/${pid}/publish`, body);
    expect([a.status, b.status, b.body.jobId]).toEqual([202, 202, a.body.jobId]);
    expect(ytCalls.filter((c) => c.jobId === a.body.jobId)).toHaveLength(1);
    expect(store.findJobByKey(PUBLISH_JOB_TYPE, 'user:local', 'contract-p8')?.id).toBe(a.body.jobId);
  });
  it('W1 P9 folder: set by an agent in open mode; a new folder from cleanFolderName, " (2)" on a clash, size and sha256 of each copy equal; folder_inside_data refused', async () => {
    const inside = await asOpen(() => rest(agent, 'PUT', '/api/v1/publish/settings', { folder: dir }));
    expect([inside.status, inside.body?.error?.code]).toEqual([400, PUBLISH_API.folderInsideData.code]);
    expect((await asOpen(() => rest(agent, 'PUT', '/api/v1/publish/settings', { folder: outDir }))).body).toEqual({ folder: outDir });
    const e = exportJob();
    const go = () => asOpen(() => rest(agent, 'POST', `/api/v1/projects/${pid}/publish`, { destination: 'folder', exportJobId: e.id, meta: { title: 'Trip | day 1', description: 'text' } }));
    const one = await finished((await go()).body.jobId), two = await finished((await go()).body.jobId);
    expect([one.status, two.status]).toEqual(['succeeded', 'succeeded']);
    expect(two.output.folderName).toBe(`${one.output.folderName} (2)`);
    expect(one.output.folderName).toMatch(/^Trip day 1 \d{4}-\d{2}-\d{2}$/);
    for (const f of one.output.files as { name: string; bytes: number; sha256: string }[]) {
      const buf = fs.readFileSync(path.join(outDir, one.output.folderName, f.name));
      expect([buf.length, createHash('sha256').update(buf).digest('hex')]).toEqual([f.bytes, f.sha256]);
    }
    expect((one.output.files as { sha256: string }[])[0]!.sha256).toBe(e.sha);
  });
  it('W1 P10 plan_publish and every publish tool answer under PUBLISH_LIMITS.toolAnswerChars characters; the plan\'s description holds the export\'s credit lines in the asked language (C13)', async () => {
    const lines: CreditLine[] = [{ assetId: 'a1', title: 'Tune', text: '"Tune" by A. Person, CC BY 4.0', placement: 'description', group: 'music' }];
    const e = exportJob({ lines, nonCommercial: [], onScreenMissing: [], people: [], credits: { descriptionText: describeCredits(lines, [], 'he'), file: null } });
    const tool = async (name: string, args: unknown) => (await rpc(owner, 'tools/call', { name, arguments: args })).result.content[0].text as string;
    const en = JSON.parse(await tool('plan_publish', { projectId: pid, destination: 'youtube', exportJobId: e.id, lang: 'en' }));
    expect(en.meta.description).toBe(describeCredits(lines, [], 'en'));
    const he = JSON.parse(await tool('plan_publish', { projectId: pid, destination: 'youtube', exportJobId: e.id }));
    expect(he.meta.description).toBe(describeCredits(lines, [], 'he'));
    const answers = [
      await tool('plan_publish', { projectId: pid, destination: 'youtube', exportJobId: e.id, meta: { description: 'א'.repeat(PUBLISH_LIMITS.metaDescriptionChars) } }),
      await tool('list_destinations', {}),
      await tool('set_publish_folder', { folder: outDir }),
      await tool('publish_video', { projectId: pid, destination: 'folder', exportJobId: e.id, meta: { title: 'P10' } }),
    ];
    for (const a of answers) expect([...a].length).toBeLessThan(PUBLISH_LIMITS.toolAnswerChars);
    expect(JSON.parse(answers[0]!).descriptionCut.chars).toBeGreaterThan(PUBLISH_LIMITS.metaDescriptionChars); // the owner's text + the credit lines
    await finished(JSON.parse(answers[3]!).jobId);
  });
});

describe('the thumbnail is made like the film (publish integration f)', () => {
  it('GET /jobs/:id of an export shows its variant, sequence and scale in `options` (what the step reuses for the PNG of the frame)', async () => {
    const options = ExportOptionsSchema.parse({ format: 'mp4-h264-aac', variantId: 'var_square', sequenceId: 'seq_short', scale: 0.5 });
    const j = store.createJob(pid, 'export', 'user:local', { revision: 1, manifest: { options }, warnings: [] });
    const r = await rest(owner, 'GET', `/api/v1/jobs/${j.id}`);
    expect(r.body.options).toMatchObject({ variantId: 'var_square', sequenceId: 'seq_short', scale: 0.5 });
  });
});

describe('no secret reaches an answer, a job row, an event or a log (the double\'s labelled client secret, tokens and session address)', () => {
  it('walks every publish route (owner, and an agent in open mode) and every publish tool, plus get_job, cancel_job and the job events, and finds none of them', async () => {
    const seen: string[] = [];
    const onJob = (j: unknown) => seen.push(JSON.stringify(j));
    store.events.on('job', onJob);
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); });
    try {
      await ownerSignsIn();
      d.expireAccess(); // the next call refreshes once: a fresh access token is handed out mid-walk
      const e = exportJob();
      const thumb = store.createJob(pid, 'export', 'user:local', {});
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(800, 3)]);
      fs.writeFileSync(path.join(store.outDir, `${thumb.id}.png`), png);
      store.updateJob(thumb.id, { status: 'succeeded', output: { file: `${thumb.id}.png`, bytes: png.length, mimeType: 'image/png', options: { format: 'png' }, manifest: { output: { width: 1280, height: 720 } } } });
      const answers: string[] = [];
      const keep = (x: unknown) => { answers.push(typeof x === 'string' ? x : JSON.stringify(x)); return x; };
      const jobs: string[] = [];
      // REST, the owner and an agent in open mode (the floor routes answer the agent owner_required)
      for (const who of [owner, agent]) {
        await asOpen(async () => {
          const up = keep(await rest(who, 'POST', `/api/v1/projects/${pid}/publish`, { destination: 'youtube', exportJobId: e.id, thumbnail: { exportJobId: thumb.id }, meta: { title: 'Walk', madeForKids: false } })) as { body: { jobId: string } };
          jobs.push(up.body.jobId);
          await finished(up.body.jobId);
          keep(await rest(who, 'GET', `/api/v1/jobs/${up.body.jobId}`));
          keep(await rest(who, 'POST', `/api/v1/jobs/${up.body.jobId}/cancel`, {}));
          for (const route of PUBLISH_ROUTES) {
            if (route.startsWith('DELETE') || route === 'POST /api/v1/projects/:id/publish') continue; // forgetting comes last
            const [m, u] = call(route);
            const b = route === 'PUT /api/v1/publish/youtube/client' ? DOUBLE_CLIENT : route === 'PUT /api/v1/publish/settings' ? { folder: outDir } : route === 'POST /api/v1/projects/:id/publish/plan' ? { destination: 'youtube', exportJobId: e.id } : undefined;
            keep(await rest(who, m, u, b));
          }
          keep(await rest(who, 'GET', '/api/v1/open-warnings'));
        });
      }
      // the sign-in POST above opened a new listener; the owner's token still works for the tools
      for (const who of [owner, agent]) {
        await asOpen(async () => {
          const tool = async (name: string, args: unknown) => keep((await rpc(who, 'tools/call', { name, arguments: args })).result.content[0].text) as string;
          await tool('list_destinations', {});
          await tool('plan_publish', { projectId: pid, destination: 'youtube', exportJobId: e.id });
          await tool('set_publish_folder', { folder: outDir });
          const started = JSON.parse(await tool('publish_video', { projectId: pid, destination: 'youtube', exportJobId: e.id, meta: { title: 'Walk tool', madeForKids: false } })) as { jobId: string };
          jobs.push(started.jobId);
          await finished(started.jobId);
          await tool('get_job', { jobId: started.jobId });
          await tool('cancel_job', { jobId: started.jobId });
          keep((await rpc(who, 'tools/list', {})).result);
        });
      }
      for (const route of PUBLISH_ROUTES.filter((r) => r.startsWith('DELETE'))) { const [m, u] = call(route); keep(await rest(agent, m, u)); keep(await rest(owner, m, u)); }
      for (const id of jobs) expect([id, store.getJob(id).status]).toEqual([id, 'succeeded']);
      const rows = jobs.map((id) => JSON.stringify(store.getJob(id)));
      const sessions = d.seen.filter((x) => x.method === 'PUT' && x.query.upload_id).map((x) => x.query.upload_id!);
      const secrets = [d.client.clientSecret, ...d.issued.access, ...d.issued.refresh, ...new Set(sessions)];
      expect(d.issued.refresh.length).toBeGreaterThan(0);
      expect(sessions.length).toBeGreaterThan(0);
      expect(d.counts.refreshes).toBeGreaterThan(0);
      const haystacks = { answers, rows, events: seen, logs };
      for (const [where, texts] of Object.entries(haystacks)) {
        const all = texts.join('\n');
        for (const sct of secrets) expect({ where, found: all.includes(sct) || all.includes(encodeURIComponent(sct)) }).toEqual({ where, found: false });
      }
      // the stored state is in the key store only (0600), and the session files are gone
      expect(fs.existsSync(path.join(dir, 'publish')) ? fs.readdirSync(path.join(dir, 'publish')).filter((f) => f.endsWith('.session')) : []).toEqual([]);
    } finally { store.events.off('job', onJob); vi.restoreAllMocks(); }
  }, 60_000);
});
