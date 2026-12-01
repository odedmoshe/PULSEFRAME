/**
 * The server contract of «מנועים» (wave 8 engines, round 1; engines/contract.ts), through the real app and the real MCP handler: every
 * route is registered, documented and classified, none owner-only; in guarded mode an agent is refused engines_guarded on run, link and
 * apply (E1) and every other answer is 501 engine_not_built after the checks until W1/W2 build the runner; in open mode the agent gets
 * the same 501 as the owner; an engine job's cancel never reaches capabilities.cancel (C14c); the output headers never serve HTML or
 * SVG (C14d); a failed run keeps only its log for 7 days (C7); the archive keeps an engine result's blobs; backups never hold the
 * engines folder; the registry speaks core's names. The it.todo rows are W1's and W2's checks.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ENGINE_API, ENGINE_ID_RE, ENGINE_JOB_TYPE, ENGINE_MODES, ENGINE_OUTPUT_KINDS, ENGINE_RESERVED_IDS, type ProjectDocument } from '@pulseframe/core';
import { ENGINE_DESCRIPTORS, engineDescriptors } from '@pulseframe/providers';
import { archiveBlobs } from './archive.ts';
import { Auth } from './auth.ts';
import { NEVER_BACKED_UP } from './backup.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { ENGINE_MCP_TOOLS, ENGINE_ROUTES, engineOutputHeaders } from './engines/contract.ts';
import { Exporter } from './export.ts';
import { Governance } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { buildOpenApi } from './openapi.ts';
import { PEOPLE_MCP_TOOLS, PEOPLE_REST_SURFACES } from './peopleSurfaces.ts';
import { Presence } from './presence.ts';
import { Speech } from './speech.ts';
import { jobPins } from './storage.ts';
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
const RUN = { engine: 'ffmpeg', mode: 'argv', args: ['-i', '{in:src}', '{out:o}'], inputs: { src: { assetId: 'ast_none' } }, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], name: 'copy' };
/** Routes an agent in guarded mode is refused on (E1): those that run or apply. */
const RUNS = new Set([`POST /api/v1/projects/:id/engines/runs`, `POST /api/v1/projects/:id/engines/link`, `POST /api/v1/projects/:id/engines/runs/:jobId/apply`]);
const call = (route: string): [string, string, unknown] => {
  const [method, p] = route.split(' ') as [string, string];
  const url = p.replace(':id', pid).replace(':jobId', 'job_none').replace(':name', 'o').replace(':index', '0').replace(':assetId', 'ast_none');
  const body = route.endsWith('/runs') ? RUN : route.endsWith('/link') ? { url: 'https://example.invalid/watch?v=x' } : route.endsWith('/apply') ? { then: { library: true } } : route.endsWith('/dismiss') ? {} : undefined;
  return [method, url, body];
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-engines-contract-'));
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
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, speech);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'engines contract' }).doc.id;
});
afterAll(async () => {
  await mcp.close(); await speech.stop(); await capabilities.stop(); store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the engine routes are registered, documented, classified and open', () => {
  it('every route is in OpenAPI and the people-surface table; none is owner-only; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of ENGINE_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly: false });
      expect({ route, classified: route in PEOPLE_REST_SURFACES, ownerOnly: (PEOPLE_REST_SURFACES[route] ?? []).includes('owner-only') }).toEqual({ route, classified: true, ownerOnly: false });
    }
    for (const t of ENGINE_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
  it('pre-pass, guarded mode: the owner gets 501 engine_not_built everywhere; an agent is refused engines_guarded on run, link and apply and gets 501 elsewhere; an observer cannot run', async () => {
    for (const route of ENGINE_ROUTES) {
      const [method, url, body] = call(route);
      const o = await rest(owner, method, url, body);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, status: 501, code: 'engine_not_built' });
      const a = await rest(agent, method, url, body);
      expect({ route, status: a.status, code: a.body?.error?.code }).toEqual({ route, status: RUNS.has(route) ? 403 : 501, code: RUNS.has(route) ? ENGINE_API.guarded.code : 'engine_not_built' });
    }
    for (const route of [...RUNS]) { const [m, u, b] = call(route); expect((await rest(observer, m, u, b)).status).toBe(403); }
  });
  it('open mode: an agent that may edit gets past E1 to the same 501 as the owner (no approval step, no owner-only route)', async () => {
    const before = auth.serverMode;
    auth.serverMode = () => 'open';
    try {
      for (const route of [...RUNS]) {
        const [m, u, b] = call(route);
        const a = await rest(agent, m, u, b);
        expect({ route, status: a.status, code: a.body?.error?.code }).toEqual({ route, status: 501, code: 'engine_not_built' });
      }
    } finally { auth.serverMode = before; }
  });
  it('checks come first: a run body with an unknown key, a bad output name or a reserved result kind is 400; a link that is not http(s) is 400', async () => {
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/engines/runs`, { ...RUN, extra: 1 })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/engines/runs`, { ...RUN, outputs: [{ name: 'Bad Name', kind: 'video', ext: 'mp4' }] })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/engines/runs`, { ...RUN, outputs: [{ name: 'o', kind: 'scenes', ext: 'json' }] })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/engines/link`, { url: 'file:///etc/passwd' })).status).toBe(400);
  });
  it('pre-pass: the MCP tools are listed and answer engine_not_built', async () => {
    const names = (await rpc(owner, 'tools/list', {})).result.tools.map((t: any) => t.name);
    for (const t of ENGINE_MCP_TOOLS) expect(names).toContain(t);
    const l = await rpc(agent, 'tools/call', { name: 'list_engines', arguments: {} });
    expect(l.result.isError).toBe(true);
    expect(l.result.content[0].text).toContain('engine_not_built');
  });
  it('the in-editor agent finds every engine tool by its first sentence (find_tools shows ≤ 160 characters), and view_engine_run pages its log', async () => {
    const tools = (await rpc(owner, 'tools/list', {})).result.tools as { name: string; description: string; inputSchema: { properties: Record<string, unknown> } }[];
    for (const t of ENGINE_MCP_TOOLS) {
      const d = tools.find((x) => x.name === t)!;
      const first = d.description.split(/(?<=\.)\s/)[0]!;
      expect(first.length, t).toBeLessThanOrEqual(160);
      expect(first, t).toMatch(/engine|FFmpeg|video/i);
    }
    expect(Object.keys(tools.find((x) => x.name === 'view_engine_run')!.inputSchema.properties)).toEqual(expect.arrayContaining(['logFrom', 'logLines']));
  });
  it('C14c: cancelling an engine.run job is dispatched to the engine service (REST and MCP), never to capabilities.cancel', async () => {
    const job = store.createJob(pid, ENGINE_JOB_TYPE, 'user:local', { engine: 'ffmpeg' });
    const seen: string[] = [];
    const orig = capabilities.cancel.bind(capabilities);
    capabilities.cancel = (async (id: string, actor: string) => { seen.push(id); return orig(id, actor); }) as typeof capabilities.cancel;
    try {
      const r = await rest(owner, 'POST', `/api/v1/jobs/${job.id}/cancel`, {});
      expect({ status: r.status, code: r.body?.error?.code }).toEqual({ status: 501, code: 'engine_not_built' });
      const m = await rpc(owner, 'tools/call', { name: 'cancel_job', arguments: { jobId: job.id } });
      expect(m.result.content[0].text).toContain('engine_not_built');
      expect(seen).toEqual([]);
    } finally { capabilities.cancel = orig; }
  });
});

describe('rules the pre-pass lands complete', () => {
  it('C14d: outputs, stills and the log are never served as HTML or SVG; nosniff and a sandboxing CSP always; json and unknown types as attachments', () => {
    const cases = [
      engineOutputHeaders({ kind: 'video', ext: 'html', name: 'x' }, 1), engineOutputHeaders({ kind: 'image', ext: 'svg', name: 'x' }, 1), engineOutputHeaders({ kind: 'json', ext: 'json', name: 'x' }, 1),
      engineOutputHeaders({ kind: 'video', ext: 'webm', name: 'x' }, 1), engineOutputHeaders({ kind: 'log' }, 1), engineOutputHeaders({ kind: 'still' }, 1), engineOutputHeaders({ kind: 'audio', ext: 'wav' }, 1),
    ];
    for (const h of cases) {
      expect(h['content-type']).not.toMatch(/html|svg|xml|javascript/);
      expect(h['x-content-type-options']).toBe('nosniff');
      expect(h['content-security-policy']).toContain('sandbox');
    }
    expect(cases[0]!['content-type']).toBe('application/octet-stream'); expect(cases[0]!['content-disposition']).toMatch(/^attachment/);
    expect(cases[1]!['content-type']).toBe('application/octet-stream');
    expect(cases[2]!['content-disposition']).toMatch(/^attachment/);
    expect(cases[3]!['content-type']).toBe('video/webm'); expect(cases[3]!['content-disposition']).toBeUndefined();
    expect(cases[4]!['content-type']).toBe('text/plain; charset=utf-8');
  });
  it('C7: a run pins while it runs and while its result waits; once applied or dismissed it does not; a failed or canceled run keeps its log 7 days', () => {
    const now = Date.parse('2026-11-26T12:00:00Z');
    const row = (status: string, output: unknown, ageMs = 0, error: unknown = null) => ({ type: ENGINE_JOB_TYPE, status, output: output === null ? null : JSON.stringify(output), error: error === null ? null : JSON.stringify(error), updated_at: new Date(now - ageMs).toISOString() });
    const day = 24 * 3600_000;
    expect(jobPins(row('running', null), now)).toBe(true);
    expect(jobPins(row('succeeded', { outputs: [] }), now)).toBe(true);
    expect(jobPins(row('succeeded', { outputs: [] }, 8 * day), now)).toBe(false);
    expect(jobPins(row('succeeded', { outputs: [], appliedAssetIds: { o: 'ast_1' } }), now)).toBe(false);
    expect(jobPins(row('succeeded', { outputs: [], dismissed: true }), now)).toBe(false);
    expect(jobPins(row('failed', { logSha256: 'x' }, 2 * day), now)).toBe(true);
    expect(jobPins(row('failed', { logSha256: 'x' }, 8 * day), now)).toBe(false);
    expect(jobPins(row('canceled', null, 8 * day), now)).toBe(false);
  });
  it('the archive keeps an engine result\'s script, argument template, text inputs and log; backups never hold the engines folder', () => {
    const h = (c: string) => `sha256:${c.repeat(64)}`;
    const engine = { v: 1, engine: 'ffmpeg', engineVersion: '6.1.1', engineSha256: null, descriptorVersion: '1.0.0', mode: 'argv', argsSha256: h('a'), argCount: 3, inputs: { subs: { textSha256: h('b'), ext: 'ass', bytes: 10 } }, outputs: [{ name: 'o', kind: 'video', ext: 'webm' }], output: 'o', recipe: { id: 'engines.ass', version: 1, valuesSha256: h('c') }, jobId: 'j', logSha256: h('d'), seconds: 1, warnings: [] };
    const doc = { assets: { a: { contentHash: h('e'), provenance: { engine } } } } as unknown as ProjectDocument;
    expect(archiveBlobs(doc)).toEqual([h('a'), h('b'), h('c'), h('d'), h('e')]);
    expect(NEVER_BACKED_UP as readonly string[]).toContain('engines');
  });
  it('the registry speaks core\'s names: ids are engine ids and never reserved, modes and outputs are core\'s, the stand-in only with the test flag; config defaults', () => {
    for (const d of ENGINE_DESCRIPTORS) {
      expect(d.id).toMatch(ENGINE_ID_RE);
      expect(ENGINE_RESERVED_IDS as readonly string[]).not.toContain(d.id);
      for (const m of d.modes) expect(ENGINE_MODES as readonly string[]).toContain(m);
      for (const o of d.outputs) expect(ENGINE_OUTPUT_KINDS as readonly string[]).toContain(o);
      if (d.state === 'built') expect(d.licence.readAt, d.id).toBeTruthy();
    }
    expect(engineDescriptors({ test: false }).map((d) => d.id)).not.toContain('test.stand-in');
    expect(engineDescriptors({ test: true }).map((d) => d.id)).toContain('test.stand-in');
    const c = loadConfig({ PF_DATA_DIR: dir, PF_ENGINES_EXTRA_ENV: 'PROGRAMDATA, PF_SECRET ,bad-name' });
    expect(c.enginesDir).toBe(path.join(dir, 'engines'));
    expect(c.enginesExtraEnv).toEqual(['PROGRAMDATA']);
    expect(c.enginesTest).toBe(false);
    expect(c.ytDlpPath).toBeNull();
  });
});

describe('what W1 and W2 make pass (engines-verify C1–C18; proof checks named in packages/evals/src/engines-proof.ts)', () => {
  it.todo('W1 detect: ffmpeg found by its ABSOLUTE path, version and sha256 (cached by path+size+mtime); not_installed / not_working in words; yt-dlp at cfg.ytDlpPath or on PATH');
  it.todo('W1 env: the minimal environment holds no PF_* name, no token, no proxy credential; HOME/TMP/APPDATA inside the run folder; XDG_CACHE_HOME in <enginesDir>/cache/<engine> (C10); extra names only from cfg.enginesExtraEnv');
  it.todo('W1 kill: POSIX group kill; Windows taskkill /PID <pid> /T /F argv through an injected spawner; pid + start time in pid.json and the job row before the first output; recovery kills only a pid with the same start time (C5)');
  it.todo('W1 folders: inputs copied (never linked); in/ out/ tmp/ home/ fonts/ removed after success and failure with retries; EXDEV from an injected rename → copy-while-hashing into store.tmpDir then putBlob (C6)');
  it.todo('W1 validation: exit code, missing, invalid, fully transparent (fact); all-black and silence (warnings with numbers, C12); expect.frames/alpha/sameLengthAs; made/validate.ts reused for alpha; conform inside the job (C13); extra files');
  it.todo('W1 engineCheck: substituteArgs, engineGraphArgv (the -i order and [name] pads written down, C9), scanScript (.., C:/, file:, blobs, pulseframe.sqlite, tokens.json → warnings, C15), readExactSeconds (12.48 read exactly, C11)');
  it.todo('W2 routes: recipe expansion (three recipes), engine/mode/input/placeholder facts as 422 engine_bad_request, capacity 429 engine_busy, then applied as the submitter at finish (C3), apply with expectedRevision');
  it.todo('W2 op: apply_engine_result body through applyMediaResult with ENGINE_OP_REFUSALS; unlinkedClipIds → engine_sound_unlinked; fuzz oracles (engines-fuzz.test.ts)');
  it.todo('W2 link import: the address checked with the sources address policy (127.0.0.1 refused, engine_link_address); YTDLP_ARGV with the limit and the absolute ffmpeg; the file through the import queue with provenance.source link.via downloader; the tree killed at the size cap');
});
