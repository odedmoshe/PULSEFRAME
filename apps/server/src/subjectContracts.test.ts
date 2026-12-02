/**
 * Lead contracts of «עקבו אחרי הדמות» on the server (wave 8 subject): the plan route and its MCP tool are registered, documented and
 * classified; the checks come first (scope, project, body 400, format 404) and then 501 subject_not_built until W2 (SUBJECT_PLAN_BUILT).
 * W2 owns this file after the pre-pass and turns the todo rows into checks.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SUBJECT_MCP_TOOLS, SUBJECT_PLAN_BUILT, SUBJECT_PLAN_ROUTE } from '@pulseframe/core';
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-subject-contract-'));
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
  pid = store.createProject({ name: 'subject contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });


const route = (variantId: string) => SUBJECT_PLAN_ROUTE.split(' ')[1]!.replace(':id', pid).replace(':variantId', variantId);
let variantId = '';
describe('the plan route is registered, documented and classified', () => {
  it('in OpenAPI (observe, not owner-only), the people-surface table and the MCP tool list', async () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    const [method, p] = SUBJECT_PLAN_ROUTE.split(' ') as [string, string];
    const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
    expect({ documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ documented: true, ownerOnly: false });
    expect(PEOPLE_REST_SURFACES['POST /api/v1/projects/:id/variants/:variantId/reframe-plan']).toEqual(['reader-document']);
    for (const t of SUBJECT_MCP_TOOLS) expect(PEOPLE_MCP_TOOLS[t], t).toEqual(['reader-document']);
    const list = await rpc(agent, 'tools/list', {});
    expect(list.result.tools.map((t: { name: string }) => t.name)).toContain('plan_format_reframe');
  });
});

describe.runIf(!SUBJECT_PLAN_BUILT)('checks first, then 501 subject_not_built (until W2)', () => {
  it('an observer, an agent and the owner reach 501 for a real format; 404 for an unknown format; 400 for a bad body; nothing is committed', async () => {
    const r = await rest(owner, 'POST', `/api/v1/projects/${pid}/transactions`, { ops: [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }] });
    expect(r.status).toBe(200);
    const rev = store.getProject(pid).revision;
    variantId = Object.keys(store.getProject(pid).doc.variants)[0]!;
    for (const who of [observer, agent, owner]) {
      const a = await rest(who, 'POST', route(variantId), { framing: 1.2 });
      expect([a.status, a.body?.error?.code]).toEqual([501, 'subject_not_built']);
      expect(a.body.error.hint).toMatch(/set_variant_override/);
    }
    expect((await rest(agent, 'POST', route('var_none'), {})).status).toBe(404);
    expect((await rest(agent, 'POST', route(variantId), { framing: 3 })).status).toBe(400);
    expect((await rest(agent, 'POST', route(variantId), { sequenceId: 'seq_none' })).status).toBe(404);
    expect(store.getProject(pid).revision).toBe(rev);
  });
  it('MCP plan_format_reframe answers the same refusal', async () => {
    const out = await rpc(agent, 'tools/call', { name: 'plan_format_reframe', arguments: { projectId: pid, variantId } });
    expect(JSON.stringify(out)).toContain('subject_not_built');
  });
});
describe('W2', () => {
  it.todo('W2 check 12: the route plans with hand tracks and with the centre; rotated and follow clips skipped with warnings; 422 plan_too_large, format_keys_cap, subject_track_invalid with their words');
  it.todo('W2 check 16: MCP plan_format_reframe + apply_transaction give the same document as the REST plan applied by the editor for the same body');
});
