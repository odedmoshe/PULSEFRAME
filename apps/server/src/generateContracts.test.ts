/**
 * Lead contracts of «יצירה» on the server (wave 8 generate pre-pass): the routes are registered, documented and classified; the checks come
 * first (scope, project, propose refused, guarded G1, body) and then the runtime, which answers 501 generate_not_built until W1 builds it;
 * the six MCP tools are listed and the internal op is not a tool of its own; the COMPLETE parts are proven here — the limits (ownerKeeps),
 * the key floor (C9e), the money model (limits.ts, verify C1–C3: one row per provider request for every principal, the owner included;
 * per-request, monthly and agents' budget in one transaction; explicit settle / release / unknown; never settleFor; release through the
 * existing route), the key resolution and the redactor (C4). No provider is contacted anywhere: there is no adapter call in this file.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GEN_TASKS, GENERATE_API, GENERATE_OP, generationLedgerId } from '@pulseframe/core';
import { GEMINI_GENERATOR, GEN_TASK_IDS } from '@pulseframe/providers';
import { AgentKeyStore } from './agent/keys.ts';
import { Auth } from './auth.ts';
import { OPEN_AGENTS_LEDGER } from './autonomy.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { ConnectorKeyStore } from './connectors/keys.ts';
import { Derivatives } from './derive.ts';
import { Exporter } from './export.ts';
import { Governance, type Principal } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { buildOpenApi } from './openapi.ts';
import { PEOPLE_MCP_TOOLS, PEOPLE_REST_SURFACES } from './peopleSurfaces.ts';
import { Presence } from './presence.ts';
import { ApiError, Store } from './store.ts';
import { GENERATE_MCP_TOOLS, GENERATE_OWNER_LEDGER, GENERATE_ROUTES } from './generate/contract.ts';
import { generateKeyFor, generateRedactor } from './generate/keys.ts';
import { generationLedger, generationMonthSpend, markGenerationUnknown, releaseGeneration, reserveGeneration, settleGeneration } from './generate/limits.ts';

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

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-contract-'));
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
  pid = store.createProject({ name: 'generate contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const BODY = { service: 'gemini', task: 'image', prompt: 'צלחת שקשוקה על שולחן עץ, אור בוקר', candidates: 2 };
const urlOf = (route: string) => route.split(' ')[1]!.replace(':id', pid).replace(':jobId', 'job_none').replace(':index', '0').replace(':service', 'gemini');
const OWNER_P: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const OPEN_AGENT: Principal = { actor: 'agent:local', kind: 'agent', scopes: ['observe', 'edit'], open: true, mode: 'autopilot' };
const LIMITS = { perRequestCents: 100, monthlyCents: 500 };

describe('the generate routes are registered, documented and classified', () => {
  it('every route is in OpenAPI and the people-surface table; the key and the limits PUT are the owner\'s session; the MCP tools are classified', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of GENERATE_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      const ownerOnly = route.includes('/credentials') || route === 'PUT /api/v1/generate/limits';
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly });
      expect({ route, classified: route in PEOPLE_REST_SURFACES }).toEqual({ route, classified: true });
    }
    for (const t of GENERATE_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toBeTruthy();
  });
  it('the providers\' task ids equal core GEN_TASKS (providers does not import core)', () => expect([...GEN_TASK_IDS]).toEqual([...GEN_TASKS]));
});

describe('checks first, then the runtime (501 generate_not_built until W1)', () => {
  it('the owner reaches the runtime on every runtime route; a guarded agent reads (501) but is refused generate_guarded where it would send or commit; an observer cannot start', async () => {
    const sends = /\/generate(\/:jobId\/(cancel|apply|dismiss))?$/;
    for (const route of GENERATE_ROUTES.filter((r) => r.includes('/projects/') || r === 'GET /api/v1/generate')) {
      const m = route.split(' ')[0]!;
      const body = route.endsWith('/apply') ? { candidate: 0 } : route.endsWith('/dismiss') || route.endsWith('/cancel') ? {} : m === 'POST' ? BODY : undefined;
      const o = await rest(owner, m, urlOf(route), body);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, status: 501, code: GENERATE_API.notBuilt.code });
      const a = await rest(agent, m, urlOf(route), body);
      expect({ route, code: a.body?.error?.code }).toEqual({ route, code: sends.test(route.split(' ')[1]!) && m === 'POST' ? GENERATE_API.guarded.code : GENERATE_API.notBuilt.code });
    }
    expect((await rest(observer, 'POST', `/api/v1/projects/${pid}/generate`, BODY)).status).toBe(403);
  });
  it('a bad body is 400 before the runtime (v1 tasks only; image-edit names its picture); an unknown project 404', async () => {
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/generate`, { ...BODY, task: 'video' })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/generate`, { ...BODY, task: 'image-edit' })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/generate`, '{not json')).status).toBe(400);
    expect((await rest(owner, 'POST', '/api/v1/projects/prj_none/generate', BODY)).status).toBe(404);
  });
  it('the generic cancel (POST /jobs/:jobId/cancel, MCP cancel_job) dispatches a generate.run job to the same checks (guarded agent refused; owner reaches the runtime)', async () => {
    const j = store.createJob(pid, 'generate.run', 'user:local', {}).id;
    expect((await rest(owner, 'POST', `/api/v1/jobs/${j}/cancel`, {})).body?.error?.code).toBe(GENERATE_API.notBuilt.code);
    expect((await rest(agent, 'POST', `/api/v1/jobs/${j}/cancel`, {})).body?.error?.code).toBe(GENERATE_API.guarded.code);
    expect(JSON.stringify(await rpc(agent, 'tools/call', { name: 'cancel_job', arguments: { jobId: j } }))).toContain(GENERATE_API.guarded.code);
  });
  it('a propose-mode grant is refused up front', async () => {
    const g = gov.createGrant({ name: 'proposer', mode: 'propose', projectIds: [pid] }, OWNER_P);
    const r = await rest(bearer(() => g.token), 'POST', `/api/v1/projects/${pid}/generate`, BODY);
    expect({ status: r.status, code: r.body?.error?.code }).toEqual({ status: 403, code: GENERATE_API.proposeOnly.code });
  });
  it('MCP: the six tools are listed (apply_generation as a server tool over the internal op); generate answers 501 for the owner-less agent path', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools.map((t: { name: string }) => t.name);
    for (const t of GENERATE_MCP_TOOLS) expect(tools).toContain(t);
    expect(tools.filter((t: string) => t === GENERATE_OP)).toHaveLength(1);
    const e = await rpc(agent, 'tools/call', { name: 'list_generators', arguments: {} });
    expect(JSON.stringify(e)).toContain(GENERATE_API.notBuilt.code);
    const g = await rpc(agent, 'tools/call', { name: 'generate', arguments: { projectId: pid, ...BODY } });
    expect(JSON.stringify(g)).toContain(GENERATE_API.guarded.code);
  });
});

describe('limits and key (complete)', () => {
  it('limits: defaults 100 / 500; an agent cannot change them (owner_required); the owner changes and clears the monthly one', async () => {
    const g = await rest(agent, 'GET', '/api/v1/generate/limits');
    expect(g.body.limits).toEqual(LIMITS);
    expect((await rest(agent, 'PUT', '/api/v1/generate/limits', { perRequestCents: 9999 })).body?.error?.code).toBe('owner_required');
    expect((await rest(owner, 'PUT', '/api/v1/generate/limits', { monthlyCents: null })).body.limits).toEqual({ perRequestCents: 100, monthlyCents: null });
    expect((await rest(owner, 'PUT', '/api/v1/generate/limits', { perRequestCents: 0 })).status).toBe(400);
    expect((await rest(owner, 'PUT', '/api/v1/generate/limits', { monthlyCents: 500 })).body.limits).toEqual(LIMITS);
  });
  it('key floor C9e: an agent is refused; the owner stores and forgets; the value is never answered', async () => {
    expect((await rest(agent, 'PUT', '/api/v1/generate/gemini/credentials', { key: 'AIza-agent' })).body?.error?.code).toBe('owner_required');
    const put = await rest(owner, 'PUT', '/api/v1/generate/gemini/credentials', { key: 'AIza-owner-secret-1' });
    expect(put.body).toMatchObject({ service: 'gemini', keySet: true });
    expect(JSON.stringify(put.body)).not.toContain('AIza-owner-secret-1');
    expect((await rest(owner, 'PUT', '/api/v1/generate/dall-e/credentials', { key: 'x' })).body?.error?.code).toBe('generate_unknown_service');
    expect((await rest(owner, 'DELETE', '/api/v1/generate/gemini/credentials')).body).toMatchObject({ keySet: false });
  });
  it('key resolution: a stored generate key wins over the agent\'s gemini key (read-through); the redactor covers both and the call key (C4)', () => {
    const connectors = new ConnectorKeyStore(dir), agentKeys = new AgentKeyStore(dir);
    expect(generateKeyFor(GEMINI_GENERATOR, connectors, agentKeys)).toBeNull();
    agentKeys.writeKey('gemini', 'AIza-agent-key-77');
    expect(generateKeyFor(GEMINI_GENERATOR, connectors, agentKeys)).toEqual({ key: 'AIza-agent-key-77', source: 'agent' });
    connectors.write('generate.gemini', 'AIza-own-key-88');
    expect(generateKeyFor(GEMINI_GENERATOR, connectors, agentKeys)).toEqual({ key: 'AIza-own-key-88', source: 'generate' });
    const red = generateRedactor(connectors, agentKeys, ['gemini'], ['call-key-99']);
    const said = red(`bad key AIza-own-key-88 / ${encodeURIComponent('AIza-agent-key-77')} / call-key-99`);
    expect(said).not.toMatch(/AIza-own|AIza-agent|call-key/);
    connectors.delete('generate.gemini'); agentKeys.deleteKey('gemini');
  });
});

describe('the money model (limits.ts, complete; verify C1–C3)', () => {
  const job = (n: number) => store.createJob(pid, 'generate.run', 'user:local', {}).id + (n ? '' : '');
  it('the owner\'s request writes one row per provider request under generate-owner; the ids never equal the job id (settleFor cannot touch them)', () => {
    const j = job(0);
    expect(reserveGeneration(store, OWNER_P, { jobId: j, requests: [6, 6], limits: LIMITS, agentBudgetCents: null })).toEqual([generationLedgerId(j, 1), generationLedgerId(j, 2)]);
    expect(gov.ledgerFor(j)).toBeNull();
    const rows = store.db.prepare('SELECT grant_id AS g, state FROM budget_ledger WHERE job_id LIKE ?').all(`${j}:gen%`) as { g: string; state: string }[];
    expect(rows).toEqual([{ g: GENERATE_OWNER_LEDGER, state: 'reserved' }, { g: GENERATE_OWNER_LEDGER, state: 'reserved' }]);
    expect(settleGeneration(store, j, 1, null)).toBe(true);
    expect(settleGeneration(store, j, 2, 4)).toBe(true);
    expect(generationLedger(store, j).map((r) => [r.n, r.state, r.actualCents])).toEqual([[1, 'settled', 6], [2, 'settled', 4]]);
  });
  it('per-request limit: refused 402 spend_limit_reached, nothing written', () => {
    const j = job(0);
    let e: unknown;
    try { reserveGeneration(store, OWNER_P, { jobId: j, requests: [6, 6], limits: { perRequestCents: 10, monthlyCents: null }, agentBudgetCents: null }); } catch (x) { e = x; }
    expect(e instanceof ApiError && [e.status, e.code, e.details.limit]).toEqual([402, 'spend_limit_reached', 'per_request']);
    expect(generationLedger(store, j)).toEqual([]);
  });
  it('monthly limit counts every principal\'s generate rows (owner and agents alike) but not the agents\' model calls', () => {
    const before = generationMonthSpend(store);
    store.db.prepare("INSERT INTO budget_ledger (job_id, grant_id, reserved_cents, state, created_at, updated_at) VALUES ('job_model:1', ?, 400, 'reserved', ?, ?)").run(OPEN_AGENTS_LEDGER, new Date().toISOString(), new Date().toISOString());
    expect(generationMonthSpend(store)).toEqual(before);
    const j = job(0);
    reserveGeneration(store, OPEN_AGENT, { jobId: j, requests: [20], limits: { perRequestCents: 100, monthlyCents: null }, agentBudgetCents: null });
    const m = generationMonthSpend(store);
    expect(m.heldCents + m.spentCents).toBe(before.heldCents + before.spentCents + 20);
    let e: unknown;
    try { reserveGeneration(store, OWNER_P, { jobId: job(0), requests: [5], limits: { perRequestCents: 100, monthlyCents: m.heldCents + m.spentCents + 4 }, agentBudgetCents: null }); } catch (x) { e = x; }
    expect(e instanceof ApiError && [e.code, e.details.limit]).toEqual(['spend_limit_reached', 'monthly']);
  });
  it('an open agent spends from open-agents and the owner-wide agents\' budget counts its model calls too', () => {
    let e: unknown;
    try { reserveGeneration(store, OPEN_AGENT, { jobId: job(0), requests: [50], limits: { perRequestCents: 100, monthlyCents: null }, agentBudgetCents: 430 }); } catch (x) { e = x; }
    expect(e instanceof ApiError && e.code).toBe('budget_exceeded');
  });
  it('release and unknown are explicit; an unknown row is released by the owner through the EXISTING route, an agent cannot (C3)', async () => {
    const j = job(0);
    reserveGeneration(store, OWNER_P, { jobId: j, requests: [6, 6], limits: { perRequestCents: 100, monthlyCents: null }, agentBudgetCents: null });
    expect(releaseGeneration(store, j, 1)).toBe(true);
    expect(markGenerationUnknown(store, j, 2)).toBe(true);
    expect(releaseGeneration(store, j, 2)).toBe(false); // only a reserved row
    const id = generationLedgerId(j, 2);
    expect((await rest(agent, 'POST', `/api/v1/jobs/${encodeURIComponent(id)}/budget/release`)).status).toBeGreaterThanOrEqual(403);
    const r = await rest(owner, 'POST', `/api/v1/jobs/${encodeURIComponent(id)}/budget/release`);
    expect({ status: r.status, state: r.body?.ledger?.state }).toEqual({ status: 200, state: 'released' });
    expect((await rest(owner, 'GET', '/api/v1/generate/limits')).body.held.map((h: { ledgerId: string }) => h.ledgerId)).not.toContain(id);
  });
});

describe('builders (todo until built)', () => {
  it.todo('W1 check 1: with no key GET /api/v1/generate says not_connected with the next step; the double counts 0 requests');
  it.todo('W1 check 2: the estimate of 2 Gemini pictures at 2K is 12 cents; a model row without a price is refused generate_price_unknown and nothing is reserved');
  it.todo('W1 check 3 / C5: the double receives exactly the typed words and no project data; for image-edit the received picture hash equals attachments[0].sha256 and the sent line names it');
  it.todo('W1 check 4: 2 candidates held, hashed, probed as images, listed; the revision is unchanged');
  it.todo('W1 check 5: apply candidate 1 commits ONE revision of apply_generation with provenance.generation; one undo removes clip and import');
  it.todo('W1 check 9: a 200 with no picture is refused verbatim after «השירות סירב:», no retry (double counter 1), every row released');
  it.todo('W1 check 10: text served as image/png, a zero-byte file, a truncated PNG fail validation output_invalid with their reason; the rows are settled (charged)');
  it.todo('W1 check 11: a per-request limit of 10 cents stops a 12-cent request spend_limit_reached before anything is sent (double counter 0)');
  it.todo('W1 check 12: open mode — an editing agent generates over MCP with no approval, spends from open-agents, agent_generate is in GET /api/v1/open-warnings; guarded refuses generate_guarded');
  it.todo('W1 check 13: after every check no response body, job row, event, log line or error contains the stored key or the agent\'s key');
  it.todo('W1 C6: a connect failure (link refused, host not allowed) releases every row; header_timeout / stalled / network after writing marks them unknown and the job fails answer_unknown; nothing is re-sent');
  it.todo('W1 C3: cancel after the request was written leaves the rows unknown; cancel before send releases them');
  it.todo('W1 C8: picking candidate 1 of 3 keeps candidates 0 and 2 pinned until dismissed or 7 days after the job; apply of a dismissed one is 410 gen_candidate_gone before any commit');
  it.todo('W1 C2: the in-editor agent loop adds a generate job\'s reserved cents to run.spentCents and stops at the run limit (scripted model calling generate until the limit)');
  it.todo('W1 check 16: export of a project with a generated still lists it in the export reminder line with the YouTube disclosure sentence');
});
