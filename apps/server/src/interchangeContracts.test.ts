/**
 * Lead contracts of «ייצוא/ייבוא ציר זמן» on the server (wave 8 interchange): the routes are registered, documented and classified; the
 * checks come first (scope, project, propose refused, body cap 413) and then the runtime, which answers 501 interchange_not_built until
 * W2 builds it; the MCP tools are listed and the internal op is not (verify C7: no op enters the tool list); the builders' todo rows.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { INTERCHANGE_API, IX_LIMITS, TIMELINE_IMPORT_OP } from '@pulseframe/core';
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

describe('checks first, then the runtime (501 interchange_not_built until W2)', () => {
  it('the owner and an edit agent reach the runtime on every route (no gate in guarded mode beyond scopes); an observer reads but cannot import', async () => {
    for (const route of INTERCHANGE_ROUTES) {
      const [m, u, b] = call(route);
      for (const who of [owner, agent]) {
        const r = await rest(who, m, u, b);
        expect({ route, status: r.status, code: r.body?.error?.code }).toEqual({ route, status: 501, code: INTERCHANGE_API.notBuilt.code });
      }
      const o = await rest(observer, m, u, b);
      expect({ route, status: o.status }).toEqual({ route, status: route.endsWith('/timeline-import') ? 403 : 501 });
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
    expect((await rest(proposer, 'POST', `/api/v1/projects/${pid}/timeline-import/plan`, BODY)).body?.error?.code).toBe(INTERCHANGE_API.notBuilt.code);
  });
  it('MCP: the three tools are listed and the internal op is not; import over 2 MB content is refused ix_too_large', async () => {
    const tools = (await rpc(agent, 'tools/list', {})).result.tools.map((t: { name: string }) => t.name);
    for (const t of INTERCHANGE_MCP_TOOLS) expect(tools).toContain(t);
    expect(tools).not.toContain(TIMELINE_IMPORT_OP);
    const r = await rpc(agent, 'tools/call', { name: 'import_timeline', arguments: { projectId: pid, content: 'x'.repeat(IX_LIMITS.maxMcpContentBytes + 1), fileName: 'a.otio' } });
    expect(JSON.stringify(r)).toContain('ix_too_large');
    const e = await rpc(agent, 'tools/call', { name: 'export_timeline', arguments: { projectId: pid, format: 'otio' } });
    expect(JSON.stringify(e)).toContain(INTERCHANGE_API.notBuilt.code);
  });
});

describe('builders (todo until built)', () => {
  it.todo('W2: export answers {fileName, text, notes} for the main sequence, a short and a linked format; an unknown sequence or variant is 404 (outputDoc first, C9)');
  it.todo('W2: export reads the document through forPrincipal: a person field never reaches the file for a credential without people access');
  it.todo('W2: plan answers the revision, the summary, rateDiffers with maxShiftFrames, media rows with bindings (hash / name / none), and notes; nothing is written');
  it.todo('W2: import reads and plans again from content, applies the owner\'s bindings (ix_unknown_ref, ix_bad_binding), commits ONE apply_timeline_import as the caller; one undo removes it');
  it.todo('W2: import against an older expectedRevision is 409 stale_revision');
  it.todo('W2: a target_url of http://127.0.0.1:1/x or ../../etc/passwd opens and fetches nothing; no new file appears in the data dir (C14)');
});
