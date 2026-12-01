/**
 * The server contract of «פרסום» (wave 8 publish; publish/contract.ts), through the real app and the real MCP handler, at the
 * PRE-PASS state (no runtime: every route answers 501 publish_not_built AFTER its checks). What it pins for the builders:
 * - every route registered, documented and classified; the client and sign-in routes owner-only, the rest not;
 * - FLOOR C9d in both modes: an agent storing the Google client or signing in gets 403 owner_required, even in open mode;
 * - P1: in guarded mode an agent is refused publish_guarded on publishing and on the folder; in open mode it gets past to the
 *   owner's own answer (no approval step); an observer cannot publish;
 * - the MCP tools are listed, each findable by its first sentence (find_tools shows ≤ 160 characters) with the words an agent
 *   searches by, and none signs in; cancel_job and POST /jobs/:id/cancel of a `publish` job reach the publish runtime;
 * - the providers' descriptors speak core's destination ids.
 * The builders turn the `todo` rows into tests (W1: server; W3: none here) — named after the proof checks of publish-proof.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUBLISH_API, PUBLISH_DESTINATIONS, PUBLISH_JOB_TYPE } from '@pulseframe/core';
import { DESTINATION_DESCRIPTORS } from '@pulseframe/providers';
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
import { PUBLISH_MCP_TOOLS, PUBLISH_ROUTES } from './publish/contract.ts';
import { Speech } from './speech.ts';
import { Store } from './store.ts';

let dir: string, cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, speech: Speech, capabilities: Capabilities;
let pid = '', ownerCookie = '';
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
  'PUT /api/v1/publish/youtube/client': { clientId: '123456-abc.apps.googleusercontent.com', clientSecret: 'stand-in-secret' },
  'POST /api/v1/projects/:id/publish/plan': { destination: 'youtube', exportJobId: 'job_none' },
  'POST /api/v1/projects/:id/publish': { destination: 'youtube', exportJobId: 'job_none', meta: META },
};
const call = (route: string): [string, string, unknown] => { const [m, p] = route.split(' ') as [string, string]; return [m, p.replace(':id', pid), BODY[route] ?? (m === 'GET' || m === 'DELETE' ? undefined : {})]; };
const FLOOR = new Set(['PUT /api/v1/publish/youtube/client', 'DELETE /api/v1/publish/youtube/client', 'POST /api/v1/publish/youtube/sign-in', 'DELETE /api/v1/publish/youtube/sign-in']);
const GUARDED = new Set(['PUT /api/v1/publish/settings', 'POST /api/v1/projects/:id/publish']);

beforeAll(() => {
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
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov, speech);
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, speech, {});
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'publish contract' }).doc.id;
});
afterAll(async () => {
  await mcp.close(); await speech.stop(); await capabilities.stop(); store.close();
  fs.rmSync(dir, { recursive: true, force: true });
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

describe('checks first, then 501 publish_not_built (pre-pass)', () => {
  it('guarded mode: the owner reaches 501 on every route; an agent is refused owner_required on the floor routes and publish_guarded on publishing and the folder; an observer cannot publish', async () => {
    for (const route of PUBLISH_ROUTES) {
      const [m, u, b] = call(route);
      const o = await rest(owner, m, u, b);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, status: 501, code: PUBLISH_API.notBuilt.code });
      const a = await rest(agent, m, u, b);
      const want = FLOOR.has(route) ? PUBLISH_API.ownerRequired.code : GUARDED.has(route) ? PUBLISH_API.guarded.code : PUBLISH_API.notBuilt.code;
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
        expect({ route, code: a.body?.error?.code }).toEqual({ route, code: FLOOR.has(route) ? PUBLISH_API.ownerRequired.code : PUBLISH_API.notBuilt.code });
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
  it('as the agent in guarded mode publish_video is refused publish_guarded; in open mode it reaches 501; list_destinations answers 501', async () => {
    const args = { projectId: pid, ...(BODY['POST /api/v1/projects/:id/publish'] as object) };
    expect((await rpc(agent, 'tools/call', { name: 'publish_video', arguments: args })).result.content[0].text).toContain(PUBLISH_API.guarded.code);
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try { expect((await rpc(agent, 'tools/call', { name: 'publish_video', arguments: args })).result.content[0].text).toContain(PUBLISH_API.notBuilt.code); } finally { auth.serverMode = before; }
    expect((await rpc(agent, 'tools/call', { name: 'list_destinations', arguments: {} })).result.content[0].text).toContain(PUBLISH_API.notBuilt.code);
  });
  it('cancelling a publish job reaches the publish runtime over REST and MCP (501 until W1), never another kind\'s canceller', async () => {
    const job = store.createJob(pid, PUBLISH_JOB_TYPE, 'user:local', { destination: 'youtube' });
    const r = await rest(owner, 'POST', `/api/v1/jobs/${job.id}/cancel`, {});
    expect([r.status, r.body?.error?.code]).toEqual([501, PUBLISH_API.notBuilt.code]);
    const m = await rpc(owner, 'tools/call', { name: 'cancel_job', arguments: { jobId: job.id } });
    expect(m.result.content[0].text).toContain(PUBLISH_API.notBuilt.code);
  });
});

describe('what the builders make pass (W1; proof checks of publish-proof.ts)', () => {
  it.todo('W1 P1 sign-in: start → a listener on 127.0.0.1 port 0 only; a wrong state is refused (constant time); the right state stores the token 0600 under connectors/keys; the listener is closed after; the token is absent from every answer, job row, SSE event and a backup');
  it.todo('W1 P2 publish with the default visibility: the double saw privacyStatus "private"; the answer carried publish_outward and visibility_default_private');
  it.todo('W1 P3 resumable upload in PUBLISH_LIMITS.chunkBytes chunks; a cut connection resumes with Content-Range bytes */LEN → 308 + Range; the session file is 0600 and removed at the end');
  it.todo('W1 P4 restart after the final PUT answered: recovery asks bytes */LEN first, takes the id from the 200/201, never opens a second session (C17d)');
  it.todo('W1 P5 succeeded only after videos.list returns the id with the sent title (trimmed) and privacy; a mismatch is publish_unverified naming the id');
  it.todo('W1 P6 thumbnails.set from a PNG export job; a 403 gives success with thumbnail_not_set (partial success said as such)');
  it.todo('W1 P7 a refused token refresh is destination_signed_out; a 403 quotaExceeded is destination_quota; nothing Google answered reaches a log unredacted');
  it.todo('W1 P8 the same idempotencyKey twice: one job, one upload');
  it.todo('W1 P9 folder: a new folder from cleanFolderName, files written with wx, " (2)" on a clash, size and sha256 of each copy equal; folder_inside_data refused');
  it.todo('W1 P10 plan_publish and every publish tool answer under PUBLISH_LIMITS.toolAnswerChars characters; the plan\'s description holds the export\'s credit lines in the asked language (C13)');
});
