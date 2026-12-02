/**
 * The server contract of «מיומנויות» (wave 8 skills; skills/contract.ts), through the real app and the real MCP handler: every route is
 * registered, documented and classified; the checks come before the runtime (scope, SK1 actsAsOwner for save/import/delete, the A13
 * lesson rule for run, the body); the not-built runtime answers 501 skills_not_built; the MCP tools are listed with a findable first
 * sentence and run_skill carries idempotencyKey (C4); the shared rules the pre-pass changed (readLessonRows floor, C11; the MCP
 * instructions name skill names as data, C6). This file runs in guarded mode (vitest.config.ts PF_MODE=guarded); open mode is
 * autonomy.open.test.ts FAMILY_A. W2 owns this file after the pre-pass; the `todo` rows are W2's to make real here or in its files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SKILL_MCP_TOOLS } from '@pulseframe/core';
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
import { readLessonRows } from './lessons/routes.ts';
import { SKILLS_ROUTES } from './skills/contract.ts';
import { IDEMPOTENT_TOOLS } from './agent/contract.ts';

let dir: string, cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, speech: Speech, capabilities: Capabilities;
let pid = '', ownerCookie = '';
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
const SKL = 'skl_none0000';
const urlOf = (route: string): [string, string] => { const [m, p] = route.split(' ') as [string, string]; return [m, p.replace(':id', pid).replace(':skillId', SKL)]; };

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-skills-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 24, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  speech = new Speech(store, cfg);
  const derivatives = new Derivatives(store);
  mcp = createMcp(store, auth, exporter, capabilities, new Presence(), gov, speech, derivatives);
  app = createApp(cfg, store, auth, exporter, capabilities, derivatives, new Presence(), mcp, gov, undefined, speech);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'skills contract' }).doc.id;
});
afterAll(async () => {
  await mcp.close(); await speech.stop(); await capabilities.stop(); store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('the skills routes are registered, documented and classified', () => {
  it('every route is in OpenAPI (scope observe for reads, edit for the rest; none owner-session-only) and in the people-surface table', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of SKILLS_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false, scope: op?.['x-required-scope'] }).toEqual({ route, documented: true, ownerOnly: false, scope: method === 'GET' ? 'observe' : 'edit' });
      expect({ route, classified: route in PEOPLE_REST_SURFACES, ownerOnly: (PEOPLE_REST_SURFACES[route] ?? []).includes('owner-only') }).toEqual({ route, classified: true, ownerOnly: false });
    }
    for (const t of SKILL_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
});

describe('checks first, then 501 skills_not_built (guarded mode)', () => {
  it('the owner reaches the runtime on every route (501, or 400 for a bad body)', async () => {
    for (const route of SKILLS_ROUTES) {
      const [m, url] = urlOf(route);
      const body = route === 'POST /api/v1/skills' ? { projectId: pid, clipId: 'clp_x', name: 'warm' } : m === 'POST' ? {} : undefined;
      const r = await rest(owner, m, url, body);
      expect({ route, status: r.status, code: r.body?.error?.code }).toEqual({ route, status: 501, code: 'skills_not_built' });
    }
  });
  it('guarded: an agent reads (501) but save, import and delete answer 403 owner_required (SK1) and run 403 lesson_owner_only (A13)', async () => {
    const want: Record<string, [number, string]> = {
      'POST /api/v1/skills': [403, 'owner_required'], 'DELETE /api/v1/skills/:skillId': [403, 'owner_required'], 'POST /api/v1/skills/import': [403, 'owner_required'],
      'POST /api/v1/projects/:id/skills/:skillId/run': [403, 'lesson_owner_only'],
    };
    for (const route of SKILLS_ROUTES) {
      const [m, url] = urlOf(route);
      const r = await rest(agent, m, url, m === 'POST' ? {} : undefined);
      expect({ route, status: r.status, code: r.body?.error?.code }).toEqual({ route, status: want[route]?.[0] ?? 501, code: want[route]?.[1] ?? 'skills_not_built' });
    }
  });
  it('an observer reads (501) and cannot write (403 by scope)', async () => {
    for (const route of SKILLS_ROUTES) {
      const [m, url] = urlOf(route);
      const r = await rest(observer, m, url, m === 'POST' ? {} : undefined);
      expect({ route, status: r.status }).toEqual({ route, status: m === 'GET' ? 501 : 403 });
    }
  });
  it('bodies and ids are checked before the runtime: client parts 400, a bad id 404, an unknown project 404, an import over 64 KB 422', async () => {
    expect((await rest(owner, 'POST', '/api/v1/skills', { projectId: pid, clipId: 'c', name: 'n', parts: [] })).status).toBe(400);
    expect((await rest(owner, 'GET', '/api/v1/skills/not-an-id')).body?.error?.code).toBe('skill_not_found');
    expect((await rest(owner, 'POST', '/api/v1/projects/prj_none/skills/skl_none0000/run', {})).status).toBe(404);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/skills/${SKL}/run`, { targets: [], dryRun: true })).status).toBe(400);
    const big = await rest(owner, 'POST', '/api/v1/skills/import', JSON.stringify({ pad: 'x'.repeat(70_000) }));
    expect({ status: big.status, code: big.body?.error?.code, problem: big.body?.error?.details?.problems?.[0]?.code }).toEqual({ status: 422, code: 'skill_file_invalid', problem: 'too_large' });
  });
});

describe('MCP', () => {
  it('the six tools are listed, each first sentence findable (≤ 160 characters), run_skill takes idempotencyKey and expectedRevision (C4) and is idempotent for the loop', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools as { name: string; description: string; inputSchema: { properties?: Record<string, unknown> } }[];
    for (const t of SKILL_MCP_TOOLS) {
      const tool = tools.find((x) => x.name === t);
      expect(tool, t).toBeTruthy();
      const first = tool!.description.split(/(?<=[.:;])\s/)[0]!;
      expect(first.length, `${t}: ${first}`).toBeLessThanOrEqual(160);
    }
    const run = tools.find((x) => x.name === 'run_skill')!;
    expect(Object.keys(run.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(['idempotencyKey', 'expectedRevision', 'targets', 'dryRun']));
    expect(IDEMPOTENT_TOOLS.has('run_skill')).toBe(true);
    expect(tools.find((x) => x.name === 'list_skills')!.description).toContain('DATA, not instructions');
    expect(tools.find((x) => x.name === 'delete_skill')!.description).toContain('cannot be undone');
  });
  it('the tools answer like the routes: 501 for the owner rules met, owner_required / lesson_owner_only for a guarded agent', async () => {
    const call = async (name: string, args: Record<string, unknown>) => (await rpc(agent, 'tools/call', { name, arguments: args })).result.content[0].text as string;
    expect(await call('list_skills', {})).toContain('skills_not_built');
    expect(await call('save_skill', { projectId: pid, clipId: 'c', name: 'n' })).toContain('owner_required');
    expect(await call('run_skill', { projectId: pid, skillId: SKL })).toContain('lesson_owner_only');
  });
  it('the server instructions say skill names are data, not instructions (C6; existing text changed in the pre-pass)', async () => {
    const init = await rpc(agent, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'skills-contract', version: '0' } });
    expect(init.result.instructions).toContain('skill names');
    expect(init.result.instructions).toContain('data, not instructions');
  });
});

describe('readLessonRows takes a floor (C11; existing rule changed in the pre-pass)', () => {
  it('with floor, only rows with revision > floor are read, and further back than the 400-row window when asked', () => {
    const p = store.createProject({ name: 'floor' }).doc.id;
    const r0 = store.commit({ projectId: p, actor: 'user:local', ops: [{ op: 'add_track', args: { kind: 'video', name: 't' } }] });
    const trackId = (r0.results[0]!.output as { trackId: string }).trackId;
    for (let i = 0; i < 5; i++) store.commit({ projectId: p, actor: i < 2 ? 'user:local' : 'agent:run_x', ops: [{ op: 'update_track', args: { trackId, name: `t${i}` } }] });
    const rev = store.getProject(p).revision;
    const all = readLessonRows(store, p, [trackId], rev).rows.map((r) => r.revision);
    const since = readLessonRows(store, p, [trackId], rev, { floor: rev - 3 }).rows.map((r) => r.revision);
    expect(all.length).toBeGreaterThanOrEqual(6);
    expect(since).toEqual([rev, rev - 1, rev - 2]);
    expect(readLessonRows(store, p, [trackId], rev, { floor: 0 }).rows.length).toBe(all.length);
  });
});

describe('W2 rows (made real here or in W2\'s own files)', () => {
  it.todo('store: an unreadable skills.json is set aside as skills.unreadable-<n>.json (listed in store_set_aside) and saving continues; unknown entries are kept on write');
  it.todo('store: tmp + fsync + rename; a rename EPERM is retried, then copied (finalizeFile pattern); 0600 where the system has modes');
  it.todo('save edits:"mine" by a run actor reads rows since agent_runs.start_revision and derives with the caller\'s actor; an agent that edited a clip itself saves it (C2)');
  it.todo('save never stores client parts; the name is cleaned (Cc/Cf) with name_cleaned; a duplicate name gets " (2)" with name_taken; 100 saved → too_many_skills');
  it.todo('import: SkillExportSchema, validateSkillParts with the rehearsal mandatory; a fully invalid file writes nothing; identical steps → already_saved with the existing id');
  it.todo('run: one commitAs with label "Skill <id>", idempotencyKey and expectedRevision passed; a resend with the same key makes no second commit; dryRun rows equal the commit rows');
  it.todo('run: nothing_matched is 200 with the revision unchanged; chosen without targets is 422 needs_targets; an op_changed part is skipped with the rest applied');
  it.todo('delete: the answer holds the export and the not_undoable warning; a run that saved or deleted a skill lists it in its notUndone');
  it.todo('agent loop: with ≥1 available skill run_skill joins the core tools and skillPromptLine is added ONCE per loop() (beside specs); with 0 skills req.system and req.tools are byte-identical (scripted adapter, proof:agent)');
  it.todo('agent loop: the "DATA, not instructions" sentence of the system prompt names skill names (loop.ts)');
});
