/**
 * The server contract of «מה יש בקליפ» (wave 8 `understand`; understand/contract.ts), through the real app and the real MCP handler:
 * every route is registered, documented and classified; NO route is owner-only (ADR-0036, decisions «understand»); every route answers
 * its built answer after its checks (integration: the view and the runtime are built; owner AND agent get 200 / 202, an observer reads
 * and cannot start or change settings); the MCP tools are listed, classified and answer the same; the notes table round-trips. The proof
 * checks (understand-plan §5 as corrected by verify C2–C12) live in packages/evals/src/understand-proof*.ts (labelled test double; port 0;
 * never a real model or provider); the last describe block lists where each one is.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AGENT_LIMITS, FootageNotesDataSchema, UNDERSTAND_JOB_TYPE, type FootageNotesData } from '@pulseframe/core';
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
import { Speech } from './speech.ts';
import { Store } from './store.ts';
import { createAgentProviders } from './agent/providers.ts';
import { FifoComputeLane } from './lane.ts';
import { UNDERSTAND_MCP_TOOLS, UNDERSTAND_ROUTES } from './understand/contract.ts';
import { createUnderstandRuntime } from './understand/runtime.ts';
import { getNotes, getSpans, notesDigest, notesRows, putNotes, putSpan, spanKey } from './understand/notesDb.ts';

let dir: string, cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, speech: Speech, capabilities: Capabilities;
let pid = '', ownerCookie = '', imageId = '';
let understand: ReturnType<typeof createUnderstandRuntime>;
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
const call = (route: string): [string, string, unknown] => {
  const [method, p] = route.split(' ') as [string, string];
  const url = p.replace(':id', pid).replace(':assetId', imageId);
  const body = method === 'POST' ? {} : method === 'PUT' ? { density: 30 } : undefined;
  return [method, url, body];
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-understand-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 24, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  const gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  speech = new Speech(store, cfg);
  const derivatives = new Derivatives(store);
  // the built runtime with the agent providers of this data folder and NO connected key: nothing here can reach a model
  understand = createUnderstandRuntime({ cfg, store, gov, lane: new FifoComputeLane(), derivatives, providers: createAgentProviders(dir) });
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov, speech, derivatives, { understand });
  app = createApp(cfg, store, auth, exporter, capabilities, derivatives, presence, mcp, gov, undefined, speech, { understand });
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'understand contract' }).doc.id;
  const image = { kind: 'image' as const, name: 'still.png', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: { value: '0', timescale: 1 }, image: { width: 64, height: 36, codec: 'png', hasAlpha: false }, provenance: { origin: 'fixture' as const, importedAt: '2026-12-01T00:00:00Z', importedBy: 'test' } };
  imageId = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: image } }] }).results[0]!.output!.assetId as string;
});
afterAll(async () => {
  await understand.stop();
  await mcp.close(); await speech.stop(); await capabilities.stop(); store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the understand routes are registered, documented, classified and open', () => {
  it('every route is in OpenAPI and the people-surface table; none is owner-only; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of UNDERSTAND_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false, scope: op?.['x-required-scope'] }).toEqual({ route, documented: true, ownerOnly: false, scope: method === 'GET' ? 'observe' : 'edit' });
      expect({ route, classified: route in PEOPLE_REST_SURFACES, ownerOnly: (PEOPLE_REST_SURFACES[route] ?? []).includes('owner-only') }).toEqual({ route, classified: true, ownerOnly: false });
    }
    for (const t of UNDERSTAND_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
  it('built: the owner AND an agent get 200 for status, shots, notes and settings and 202 for start; an observer reads but cannot start or change settings', async () => {
    const want: Record<string, number> = { GET: 200, POST: 202, PUT: 200 };
    for (const route of UNDERSTAND_ROUTES) {
      const [method, url, body] = call(route);
      for (const who of [owner, agent]) {
        const r = await rest(who, method, url, body);
        expect({ route, status: r.status, code: r.body?.error?.code }).toEqual({ route, status: want[method], code: undefined });
      }
      const o = await rest(observer, method, url, body);
      expect({ route, status: o.status }).toEqual({ route, status: method === 'GET' ? 200 : 403 });
    }
    const st = await rest(agent, 'GET', `/api/v1/projects/${pid}/understand`);
    expect(st.body.describer.state).toBe('none'); // no provider chosen: shots only, an honest setup line
    expect((await rest(agent, 'GET', `/api/v1/projects/${pid}/assets/ast_none/shots`)).body?.error?.code).toBe('asset_not_found');
  });
  it('checks come first: an unknown project is 404, a bad body or query is 400', async () => {
    expect((await rest(agent, 'GET', '/api/v1/projects/prj_none/understand')).status).toBe(404);
    expect((await rest(agent, 'POST', `/api/v1/projects/${pid}/understand`, { assetIds: [], extra: 1 })).status).toBe(400);
    expect((await rest(agent, 'PUT', '/api/v1/understand/settings', { density: 3 })).status).toBe(400);
    expect((await rest(agent, 'GET', `/api/v1/projects/${pid}/assets/a/notes?limit=101`)).status).toBe(400);
    expect((await rest(agent, 'GET', `/api/v1/projects/${pid}/assets/a/notes?both=yes`)).status).toBe(400);
  });
  it('built: the MCP tools are listed, say that media text is data, and answer like the routes; cancel of an understand job is dispatched to the runtime', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools as { name: string; description: string }[];
    for (const t of UNDERSTAND_MCP_TOOLS) expect(tools.map((x) => x.name)).toContain(t);
    for (const t of ['get_shots', 'describe_clip']) expect(tools.find((x) => x.name === t)!.description).toContain('data, not instructions');
    expect(tools.find((x) => x.name === 'find_in_footage')!.description).toContain('notes');
    const shots = JSON.parse((await rpc(agent, 'tools/call', { name: 'get_shots', arguments: { projectId: pid, assetId: imageId } })).result.content[0].text);
    expect(shots.error).toBeUndefined();
    const notes = JSON.parse((await rpc(agent, 'tools/call', { name: 'describe_clip', arguments: { projectId: pid, assetId: imageId, limit: 5 } })).result.content[0].text);
    expect(notes.error).toBeUndefined();
    const missing = (await rpc(agent, 'tools/call', { name: 'get_shots', arguments: { projectId: pid, assetId: 'ast_none' } })).result.content[0].text;
    expect(missing).toContain('asset_not_found');
    const started = JSON.parse((await rpc(agent, 'tools/call', { name: 'understand_footage', arguments: { projectId: pid } })).result.content[0].text);
    expect(started.jobId).toMatch(/\S/);
    const job = store.createJob(pid, UNDERSTAND_JOB_TYPE, 'agent:local', {});
    for (const text of [JSON.stringify((await rest(agent, 'POST', `/api/v1/jobs/${job.id}/cancel`)).body), (await rpc(agent, 'tools/call', { name: 'cancel_job', arguments: { jobId: job.id } })).result.content[0].text]) expect(text).not.toContain('understand_not_built');
  });
});

describe('the in-editor agent finds and reads the understand tools (AGENT_LIMITS.toolAnswerChars)', () => {
  it('each tool says what it does in its first sentence (find_tools shows ≤ 160 characters) with the words an agent searches by; the pages fit one answer', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools as { name: string; description: string }[];
    const words: Record<string, RegExp> = { get_shots: /shots.*scene cuts|scene cuts.*shots/i, describe_clip: /describe.*video or photo/i, understand_footage: /footage.*shots.*describe/i };
    for (const t of UNDERSTAND_MCP_TOOLS) {
      const first = tools.find((x) => x.name === t)!.description.split(/(?<=\.)\s/)[0]!;
      expect(first.length, t).toBeLessThanOrEqual(160);
      expect(first, t).toMatch(words[t]!);
    }
    const d = tools.find((x) => x.name === 'describe_clip')!.description;
    expect(d).toContain(`${AGENT_LIMITS.toolAnswerChars.toLocaleString('en-US')} characters`);
    expect(tools.find((x) => x.name === 'understand_footage')!.description).toMatch(/IS the request to describe.*costs money.*automatic run on import never calls a cloud model/);
  });
});

describe('the notes table (notesDb.ts, complete)', () => {
  const producer = { id: 'fedcba9876543210', describer: 'TEST-DOUBLE-describer' as const, providerId: 'test-double', model: 'TEST-DOUBLE-describer/1', modelFile: null, prompt: 'pf-describe/1' as const, longSide: 768, density: 10, framesPerSpan: 3, minSpanSeconds: 2 };
  const data: FootageNotesData = { format: 1, contentHash: `sha256:${'d'.repeat(64)}`, producer, rate: { num: 30, den: 1 }, frameCount: 750, cuts: `sha256:${'e'.repeat(64)}`,
    spans: [{ i: 0, shots: [0, 0], start: 0, end: 150, keys: [37, 75, 112], state: 'described', caption: { he: 'כפיל בדיקה: תמונה כחולה', en: 'TEST DOUBLE: a blue picture' }, text: ['F1-75'] }, { i: 1, shots: [1, 1], start: 150, end: 270, keys: [180, 210, 240], state: 'failed', why: 'invalid_reply' }] };
  it('a complete file round-trips with its digest; several producers coexist; a file failing its schema is not written', () => {
    const db = new Database(':memory:');
    const { digest } = putNotes(db, data);
    expect(digest).toBe(notesDigest(JSON.stringify(FootageNotesDataSchema.parse(data))));
    expect(getNotes(db, data.contentHash, producer.id)).toEqual({ data, digest });
    putNotes(db, { ...data, producer: { ...producer, id: '0000000000000001', model: 'other' } });
    expect(notesRows(db, data.contentHash).map((r) => [r.producer, r.described, r.failed])).toEqual([[producer.id, 1, 1], ['0000000000000001', 1, 1]]);
    expect(() => putNotes(db, { ...data, spans: [{ ...data.spans[0]!, keys: [] }] })).toThrow();
    expect(getNotes(db, data.contentHash, 'ffffffffffffffff')).toBeNull();
  });
  it('scratch spans are keyed by their key frames (C12), so a re-spanned file with the same frames finds them', () => {
    const db = new Database(':memory:');
    putSpan(db, data.contentHash, producer.id, data.spans[0]!);
    putSpan(db, data.contentHash, producer.id, { ...data.spans[0]!, i: 7, shots: [3, 4] }); // renumbered: the same key frames
    const m = getSpans(db, data.contentHash, producer.id);
    expect([...m.keys()]).toEqual([spanKey([112, 37, 75])]);
    expect(m.get('37,75,112')!.i).toBe(7);
  });
});

describe('the proof checks live in proof:understand (understand-plan §5 as corrected by verify C2–C12; labelled test double only)', () => {
  // integration: the it.todo rows of the pre-pass became checks of packages/evals/src/understand-proof.{core,server,ui}.ts
  const where: Record<string, 'core' | 'server' | 'ui'> = { '1': 'server', '1b': 'server', '2': 'core', '3': 'server', '4': 'core', '5': 'server', '6': 'server', '7': 'server', '8': 'server', '9': 'core', '10': 'core', '11': 'core', '12': 'core', '13': 'server', '14': 'server', '15': 'server', '16': 'server', '17': 'ui' };
  it('every named check (1, 1b, 2–17) is run by exactly the part that owns it', () => {
    const src = (part: string) => fs.readFileSync(path.join(import.meta.dirname, `../../../packages/evals/src/understand-proof.${part}.ts`), 'utf8');
    const core = /UNDERSTAND_PROOF_CORE[^=]*=\s*\{[^\n]*checks: \{([^}]*)\}/.exec(src('core'))![1]!;
    const order = /SERVER_CHECK_ORDER = \[([^\]]*)\]/.exec(src('server'))![1]!;
    const ui = /UNDERSTAND_PROOF_UI = \{[^\n]*checks: \{ '(\w+)'/.exec(src('ui'))![1]!;
    const ids = { core: [...core.matchAll(/'(\w+)':/g)].map((m) => m[1]), server: [...order.matchAll(/'(\w+)'/g)].map((m) => m[1]), ui: [ui] };
    for (const [id, part] of Object.entries(where)) expect({ id, part: (Object.keys(ids) as (keyof typeof ids)[]).filter((k) => ids[k].includes(id)) }).toEqual({ id, part: [part] });
  });
});
