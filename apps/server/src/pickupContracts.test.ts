/**
 * The lead's pre-pass of «לטלפון ב־QR» (wave 8 pickup track; ADR-0035; pickupContracts.ts): what the wiring decides, on a real
 * server (startServer, every port 0). The door itself is W1's (pickup.test.ts, pickupNet.test.ts); the todo rows at the end are
 * what W1 must make pass, named after the plan's checks and the verifier's corrections.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadConfig, DEFAULT_DROP_PORT, DEFAULT_PICKUP_PORT } from './config.ts';
import { exportFilePath } from './exportFile.ts';
import { startServer, type RunningServer } from './index.ts';
import { PICKUP_DEFAULTS, PICKUP_EDITOR_ROUTES, PICKUP_NAME_CASES, PICKUP_RANGE_CASES, PICKUP_ROUTES, pickupLimitsWith } from './pickupContracts.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

describe('config and limits', () => {
  it('PF_PICKUP_PORT: default 8789, 0 = any free port, anything else that is not a port = the default; the drop port is untouched', () => {
    expect(DEFAULT_PICKUP_PORT).toBe(8789);
    expect(loadConfig({} as NodeJS.ProcessEnv).pickupPort).toBe(8789);
    expect(loadConfig({ PF_PICKUP_PORT: '0' } as NodeJS.ProcessEnv).pickupPort).toBe(0);
    expect(loadConfig({ PF_PICKUP_PORT: '9000' } as NodeJS.ProcessEnv).pickupPort).toBe(9000);
    for (const bad of ['70000', '-1', 'abc', '80.5', '']) expect(loadConfig({ PF_PICKUP_PORT: bad } as NodeJS.ProcessEnv).pickupPort, bad).toBe(8789);
    expect(loadConfig({ PF_PICKUP_PORT: '0' } as NodeJS.ProcessEnv).dropPort).toBe(DEFAULT_DROP_PORT);
  });
  it('a proof may only SHORTEN the two lifetimes; nothing else can be changed', () => {
    expect(pickupLimitsWith()).toEqual(PICKUP_DEFAULTS);
    expect(pickupLimitsWith({ claimMs: 4000, maxLifeMs: 8000 })).toEqual({ ...PICKUP_DEFAULTS, claimMs: 4000, maxLifeMs: 8000 });
    expect(() => pickupLimitsWith({ maxBad: 1000 } as never)).toThrow(/only claimMs and maxLifeMs/);
    expect(() => pickupLimitsWith({ maxLifeMs: PICKUP_DEFAULTS.maxLifeMs + 1 })).toThrow();
    expect(() => pickupLimitsWith({ claimMs: 0 })).toThrow();
    expect(() => pickupLimitsWith({ claimMs: 9000, maxLifeMs: 8000 })).toThrow();
  });
  it('the route table and the case tables are what the contract says', () => {
    expect(PICKUP_ROUTES).toEqual(['GET /', 'POST /hello', 'GET /f/<ticket>', 'HEAD /f/<ticket>']);
    expect(PICKUP_RANGE_CASES.length).toBeGreaterThanOrEqual(20);
    expect(PICKUP_NAME_CASES.every((c) => c.name.length > 0 && !/[\r\n‮"]/.test(c.name))).toBe(true);
  });
});

describe('source rules (C12 traversal; the port-0 rule)', () => {
  const pickupSources = () => fs.readdirSync(here).filter((f) => /^pickup.*\.ts$/.test(f) && !f.endsWith('.test.ts'));
  const pickupTests = () => fs.readdirSync(here).filter((f) => /^pickup.*\.test\.ts$/.test(f));
  it('no pickup source builds a file path: the only path is exportFile.ts exportFilePath (never from req.url)', () => {
    expect(pickupSources().length).toBeGreaterThanOrEqual(4);
    for (const f of pickupSources()) {
      const src = fs.readFileSync(path.join(here, f), 'utf8');
      expect({ f, join: /path\.(join|resolve|normalize)\s*\(|from 'node:path'/.test(src) }).toEqual({ f, join: false });
    }
  });
  it('no pickup unit test binds a fixed port (another agent\'s run would collide): every port given is 0', () => {
    for (const f of pickupTests()) {
      const src = fs.readFileSync(path.join(here, f), 'utf8').replace(/\/\/.*$/gm, '');
      expect({ f, fixed: /\b(port|pickupPort|dropPort)\s*:\s*[1-9]\d*/.test(src) }).toEqual({ f, fixed: false });
    }
  });
});

describe('exportFile.ts: the one file of an export', () => {
  it('is out/<basename of output.file>, never a path the row could climb out with; null when there is no file', () => {
    const store = { outDir: path.join(os.tmpdir(), 'pf-out') };
    expect(exportFilePath(store, { output: { file: 'job_1.mp4' } })).toBe(path.join(store.outDir, 'job_1.mp4'));
    expect(exportFilePath(store, { output: { file: '../../etc/passwd' } })).toBe(path.join(store.outDir, 'passwd'));
    for (const output of [undefined, null, {}, { file: 3 }, { file: '' }, { file: '..' }, { location: 'client-download' }]) expect(exportFilePath(store, { output }), JSON.stringify(output)).toBeNull();
  });
});

let s: RunningServer;
let dir: string;
let ownerCookie = '';
let pid = '';
type Res = { status: number; body: any; headers: Headers };
async function fetchJson(p: string, init: RequestInit & { headers?: Record<string, string> } = {}): Promise<Res> {
  const r = await fetch(`${s.url}${p}`, { ...init, headers: { connection: 'close', ...(typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...init.headers } });
  const buf = Buffer.from(await r.arrayBuffer());
  let body: any = buf;
  try { body = JSON.parse(buf.toString('utf8')); } catch { /* not JSON */ }
  return { status: r.status, body, headers: r.headers };
}
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const asOwner = () => ({ cookie: ownerCookie, origin: s.url });

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-pickup-prepass-'));
  s = await startServer({ port: 0, dataDir: path.join(dir, 'data'), dropPort: 0, pickupPort: 0, dropAdmitAddresses: ['127.0.0.1'] });
  ownerCookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]!;
  pid = (await fetchJson('/api/v1/projects', { method: 'POST', body: JSON.stringify({ name: 'יום ההולדת של נועה' }), headers: bearer(s.auth.tokens.agent) })).body.project.id;
}, 120_000);
afterAll(async () => { await s?.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('the editor\'s download route moved onto exportFilePath behaves as before', () => {
  it('200 with the bytes, the same headers and ranges; 409 unfinished; 404 not_found for a job without a file; 404 output_missing when the file is gone', async () => {
    const job = s.store.createJob(pid, 'export', 'user:local', { snapshot: s.store.wholeProject(pid).doc, revision: 0, manifest: { options: {}, estimate: null }, warnings: [] });
    const bytes = Buffer.from(Array.from({ length: 2000 }, (_, i) => i % 251));
    fs.mkdirSync(s.store.outDir, { recursive: true });
    fs.writeFileSync(path.join(s.store.outDir, `${job.id}.mp4`), bytes);
    const h = bearer(s.auth.tokens.agent);
    expect((await fetchJson(`/api/v1/jobs/${job.id}/output`, { headers: h })).body.error.code).toBe('job_not_finished');
    s.store.updateJob(job.id, { status: 'succeeded', output: { file: `${job.id}.mp4`, mimeType: 'video/mp4', bytes: bytes.length } });
    const whole = await fetchJson(`/api/v1/jobs/${job.id}/output`, { headers: h });
    expect(whole.status).toBe(200);
    expect(Buffer.compare(whole.body, bytes)).toBe(0);
    expect({ type: whole.headers.get('content-type'), disp: whole.headers.get('content-disposition'), cache: whole.headers.get('cache-control'), ranges: whole.headers.get('accept-ranges') })
      .toEqual({ type: 'video/mp4', disp: `attachment; filename="pulseframe-${job.id}.mp4"`, cache: 'private, max-age=3600', ranges: 'bytes' });
    const part = await fetchJson(`/api/v1/jobs/${job.id}/output`, { headers: { ...h, range: 'bytes=10-19' } });
    expect([part.status, part.headers.get('content-range'), Buffer.compare(part.body, bytes.subarray(10, 20))]).toEqual([206, 'bytes 10-19/2000', 0]);
    const other = s.store.createJob(pid, 'analysis', 'user:local', {});
    s.store.updateJob(other.id, { status: 'succeeded', output: { result: 1 } });
    expect((await fetchJson(`/api/v1/jobs/${other.id}/output`, { headers: h })).body.error.code).toBe('not_found');
    fs.rmSync(path.join(s.store.outDir, `${job.id}.mp4`));
    expect((await fetchJson(`/api/v1/jobs/${job.id}/output`, { headers: h })).body.error.code).toBe('output_missing');
  });
});

describe('the editor\'s pickup routes (pre-pass: owner check complete, then 501)', () => {
  const routes = () => PICKUP_EDITOR_ROUTES.map((k) => { const [method, route] = k.split(' ') as [string, string]; return { method, url: route.replace(':id', pid).replace(':pickupId', 'pku_none') }; });
  it('every credential that is not the owner\'s own session gets 403 owner_required on each route, before the project or the body is read', async () => {
    const observe = s.governance.createGrant({ name: 'pickup-observer', mode: 'observe' }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }).token;
    const propose = s.governance.createGrant({ name: 'pickup-propose', mode: 'propose' }, { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }).token;
    for (const token of [s.auth.tokens.agent, observe, propose]) for (const { method, url } of routes()) for (const u of [url, url.replace(pid, 'prj_none')]) {
      const r = await fetchJson(u, { method, headers: bearer(token), ...(method === 'GET' ? {} : { body: JSON.stringify({ nonsense: true }) }) });
      expect({ method, u, status: r.status, code: r.body?.error?.code, cache: r.headers.get('cache-control') }).toEqual({ method, u, status: 403, code: 'owner_required', cache: 'no-store' });
    }
    // the owner key as a bearer is not the owner's own session either
    const r = await fetchJson(routes()[1]!.url, { headers: bearer(s.auth.tokens.owner) });
    expect([401, 403]).toContain(r.status);
  });
  it('the owner\'s session gets the honest 501 pickup_not_built, never cached', async () => {
    for (const { method, url } of routes()) {
      const r = await fetchJson(url, { method, headers: asOwner(), ...(method === 'POST' ? { body: JSON.stringify({ jobId: 'job_x', address: '127.0.0.1' }) } : {}) });
      expect({ method, status: r.status, code: r.body?.error?.code, cache: r.headers.get('cache-control') }).toEqual({ method, status: 501, code: 'pickup_not_built', cache: 'no-store' });
    }
  });
  it('the pre-pass door binds nothing', () => { expect(s.pickup.listening()).toBeNull(); expect(s.pickup.list(pid)).toEqual([]); });
  it('MCP: no tool and no resource mentions a pickup, in its name or its description', async () => {
    const rpc = async (method: string) => {
      const r = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { ...bearer(s.auth.tokens.agent), 'content-type': 'application/json', accept: 'application/json, text/event-stream', connection: 'close' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: {} }) });
      const text = await r.text();
      return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text).result;
    };
    const tools = (await rpc('tools/list')).tools as { name: string; description?: string }[];
    expect(tools.length).toBeGreaterThan(10);
    expect(tools.filter((t) => /pickup|QR/i.test(`${t.name} ${t.description ?? ''}`)).map((t) => t.name)).toEqual([]);
    const resources = ((await rpc('resources/list'))?.resources ?? []) as { name?: string; uri?: string; description?: string }[];
    expect(resources.filter((x) => /pickup/i.test(`${x.name ?? ''} ${x.uri ?? ''} ${x.description ?? ''}`))).toEqual([]);
  });
});

// W1 (the door): pickup.test.ts / pickupNet.test.ts make these pass, every port 0, an injected clock
describe.todo('W1 door: §2 bind — open() refuses invalid_address (127.0.0.9, 8.8.8.8, 0.0.0.0) and no_private_network inside the door; nothing listens before the first link and after the last');
describe.todo('W1 door: §3 order — subnet, Host (PICKUP_HOST_CASES), fetch metadata (same-site and cross-site 403), lockout, buckets, routes (PICKUP_PATH_CASES 404, not counted)');
describe.todo('W1 door: §4 claim — one device (C1): 409 link_used from another IP, re-claim voids the old ticket, the old ticket ×5 answers 410 ticket_replaced and counts nothing (C3, K8b)');
describe.todo('W1 door: §5 ranges — every PICKUP_RANGE_CASES row; If-Range only as the exact Last-Modified');
describe.todo('W1 door: §6 sent in full and the budget — only finished answers count, 64 intervals, budget 4 × size + 1 MiB');
describe.todo('W1 door: §7 lifecycle — every close reason; in-flight answers cut for all but sent (C9: project deleted mid-transfer)');
describe.todo('W1 door: §8 admission — the drop\'s slowloris replay (3 peers × 6 idle, the phone still claims), 50 pipelined GETs destroy the socket, one read stream per socket (C5)');
describe.todo('W1 door: §9 logging — no [pickup] line holds an IPv4 address, a token, a ticket, a url, a pickupId or the film\'s name');
describe.todo('W1 door: §11 names — every PICKUP_NAME_CASES row; rfc8187 encodes \' ( ) * !; "\\r\\nSet-Cookie: x=1" never reaches a header (C4)');
describe.todo('W1 routes: §10 — 201/200/404/409/503 per the contract; the SSE pickup event to the owner\'s session only (an observer and an agent stream get none)');
