/**
 * The capture track's server contract (wave 8 `capture`; recordings/contract.ts, verify C5a and C5g): every recording route is documented,
 * classified for people and owner-only nowhere; the checks run first (scope, the project or the recording job, the body) and the runtime
 * answers 501 recording_not_built until W1; a part goes to the take's own starter only (or the owner); the generic cancel dispatches a
 * recording. W1's behaviour: recordings.test.ts, recordingsRoutes.test.ts and the last row here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RECORDING_API, RECORDING_JOB_TYPE } from '@pulseframe/core';
import { Auth } from './auth.ts';
import { Capabilities } from './capabilities.ts';
import { loadConfig, type Config } from './config.ts';
import { Derivatives } from './derive.ts';
import { Exporter } from './export.ts';
import { Governance } from './governance.ts';
import { createApp } from './http.ts';
import { createMcp } from './mcp.ts';
import { buildOpenApi } from './openapi.ts';
import { PEOPLE_REST_SURFACES } from './peopleSurfaces.ts';
import { Presence } from './presence.ts';
import { Store } from './store.ts';
import { RECORDING_ROUTES } from './recordings/contract.ts';
import { createRecordingsRuntime } from './recordings/runtime.ts';

let dir = '', cfg: Config, store: Store, auth: Auth, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities, pid = '', ownerCookie = '';
const base = () => `http://127.0.0.1:${cfg.port}`;
type Who = () => Record<string, string>;
const bearer = (token: () => string): Who => () => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${token()}`, 'content-type': 'application/json' });
const agent = bearer(() => auth.tokens.agent), observer = bearer(() => auth.tokens.observer);
const nobody: Who = () => ({ host: `127.0.0.1:${cfg.port}`, 'content-type': 'application/json' });
const owner: Who = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }));
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as any) : null };
};
const CREATE = { kind: 'screen', session: 'rec_abcdefgh12', mime: 'video/webm;codecs=vp9,opus', rate: { num: 30, den: 1 }, name: 'screen.webm' };
const FINISH = { parts: 1, bytes: 4, activeMs: 2000, startOffsetUs: 0 };
const call = (route: string, rid: string): [string, string, unknown] => {
  const [m, p] = route.split(' ') as [string, string];
  const url = p.replace(':id', pid).replace(':rid', rid).replace(':seq', '0');
  return [m, url, p.endsWith('/recordings') ? CREATE : p.endsWith('/finish') ? FINISH : p.includes('/parts/') ? 'abcd' : undefined];
};
const recordingOf = (actor: string) => store.createJob(pid, RECORDING_JOB_TYPE, actor, { kind: 'screen', session: 'rec_abcdefgh12', mime: 'video/webm', name: 'x.webm', stage: 'recording', parts: 0, partBytes: 0, lastSeq: null, lastSha256: null, lastSeenAt: 0 }).id;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-recordings-contract-'));
  cfg = { ...loadConfig({}), dataDir: dir, port: 25, speechPython: null, voicePython: null, backupDir: null };
  store = new Store(dir);
  auth = new Auth(cfg);
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  const gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov);
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov);
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'recordings contract' }).doc.id;
});
afterAll(async () => { await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('the recording routes are registered, documented and classified', () => {
  it('every route is in OpenAPI and the people-surface table, none owner-only', () => {
    const doc = buildOpenApi() as { paths: Record<string, Record<string, Record<string, unknown>>> };
    for (const route of RECORDING_ROUTES) {
      const [method, p] = route.split(' ') as [string, string];
      const op = doc.paths[p.replace(/:(\w+)/g, '{$1}')]?.[method.toLowerCase()];
      expect({ route, documented: !!op, ownerOnly: op?.['x-owner-session-only'] ?? false }).toEqual({ route, documented: true, ownerOnly: false });
      expect({ route, classified: route in PEOPLE_REST_SURFACES, ownerOnly: PEOPLE_REST_SURFACES[route]?.includes('owner-only') ?? false }).toEqual({ route, classified: true, ownerOnly: false });
    }
  });
});

describe('checks first, then the runtime (501 recording_not_built until W1)', () => {
  it('the owner reaches the runtime on every route of their own take; nobody unauthenticated writes; an observer cannot record', async () => {
    const rid = recordingOf('user:local');
    for (const route of RECORDING_ROUTES) {
      const [m, u, b] = call(route, rid);
      const o = await rest(owner, m, u, b);
      expect({ route, status: o.status, code: o.body?.error?.code }).toEqual({ route, status: 501, code: RECORDING_API.notBuilt.code });
      expect({ route, status: (await rest(nobody, m, u, b)).status }).toEqual({ route, status: 401 });
      expect({ route, status: (await rest(observer, m, u, b)).status }).toEqual({ route, status: 403 });
    }
  });
  it('an agent that may edit opens its own take (501 after the checks) and gets not_your_recording on the owner\'s take (guarded mode)', async () => {
    const [m, u, b] = call(RECORDING_ROUTES[0], '');
    expect((await rest(agent, m, u, b)).body?.error?.code).toBe(RECORDING_API.notBuilt.code);
    const mine = recordingOf('user:local');
    for (const route of RECORDING_ROUTES.slice(1)) {
      const [m2, u2, b2] = call(route, mine);
      expect({ route, code: (await rest(agent, m2, u2, b2)).body?.error?.code }).toEqual({ route, code: RECORDING_API.notYours.code });
    }
    // the agent's own take (same actor) reaching the runtime is W1's runtime test, end to end
  });
  it('a job of another type is 409 not_a_recording; an unknown id is 404; the body is checked before the runtime', async () => {
    const imp = store.createJob(pid, 'import', 'user:local', {}).id;
    const [m, u, b] = call('POST /api/v1/recordings/:rid/finish', imp);
    expect((await rest(owner, m, u, b)).body?.error?.code).toBe(RECORDING_API.notARecording.code);
    expect((await rest(owner, 'POST', '/api/v1/recordings/job_none/alive')).status).toBe(404);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/recordings`, { ...CREATE, kind: 'voice' })).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/projects/${pid}/recordings`, { ...CREATE, extra: 1 })).status).toBe(400);
    expect((await rest(owner, 'PUT', `/api/v1/recordings/${recordingOf('user:local')}/parts/x`, 'abcd')).status).toBe(400);
    expect((await rest(owner, 'POST', `/api/v1/recordings/${recordingOf('user:local')}/finish`, { parts: 1 })).status).toBe(400);
  });
  it('the generic cancel dispatches a recording to the runtime (C5g)', async () => {
    const rid = recordingOf('user:local');
    expect((await rest(owner, 'POST', `/api/v1/jobs/${rid}/cancel`)).body?.error?.code).toBe(RECORDING_API.notBuilt.code);
    expect((await rest(agent, 'POST', `/api/v1/jobs/${rid}/cancel`)).body?.error?.code).toBe(RECORDING_API.notYours.code);
  });
});

describe('W1: the recordings runtime behind the same checks (plan check 1; the behaviour is recordings.test.ts and recordingsRoutes.test.ts)', () => {
  it('with the built runtime the checks still run first: the owner opens a take (201), an agent meets not_your_recording on it, an observer 403, nobody 401', async () => {
    const gov = new Governance(store);
    const rt = createRecordingsRuntime({ cfg, store, gov, imports: null });
    const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
    const built = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), new Presence(), mcp, gov, undefined, undefined, { recordings: rt });
    const go = async (who: Who, method: string, p: string, body?: unknown) => {
      const r = await built.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) }));
      return { status: r.status, body: (await r.json()) as any };
    };
    try {
      const c = await go(owner, 'POST', `/api/v1/projects/${pid}/recordings`, CREATE);
      expect(c.status).toBe(201);
      const rid = c.body.recordingId as string;
      expect((await go(agent, 'PUT', `/api/v1/recordings/${rid}/parts/0`, 'abcd')).body.error.code).toBe(RECORDING_API.notYours.code);
      expect((await go(observer, 'POST', `/api/v1/recordings/${rid}/alive`)).status).toBe(403);
      expect((await go(nobody, 'DELETE', `/api/v1/recordings/${rid}`)).status).toBe(401);
      expect((await go(owner, 'PUT', `/api/v1/recordings/${rid}/parts/0`, 'abcd')).body).toMatchObject({ recordingId: rid, parts: 1, partBytes: 4 });
      expect((await go(owner, 'DELETE', `/api/v1/recordings/${rid}`)).body).toEqual({ recordingId: rid, status: 'canceled' });
    } finally { rt.stop(); }
  });
});
