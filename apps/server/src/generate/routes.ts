/**
 * The «יצירה» routes and the one service REST and MCP share (wave 8 generate; contract.ts). LEAD PRE-PASS, frozen: the checks in order —
 * scope (the caller: REST `need`, MCP `run`) → the project (governance) → for a request that sends or commits: propose mode refused,
 * guarded mode the owner's session only (OPEN_GATES G1), governance 'job' (pause 423) → the body (core schemas) — then the runtime
 * (runtime.ts, W1), which answers 501 generate_not_built until built.
 * Complete here (settings, not the runtime): the limits (GET any credential; PUT the owner's own session, ownerKeeps: an agent cannot
 * raise its own limit) and the key (PUT/DELETE: the key floor C9e, isOwnerFloor).
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { GenerateApplyBodySchema, GenerateCredentialsBodySchema, GenerateDismissBodySchema, GenerateRequestBodySchema, GEN_LIMITS } from '@pulseframe/core';
import { generatorById, generatorKeyId } from '@pulseframe/providers';
import { actsAsOwner, isOwnerFloor, ownerKeeps } from '../autonomy.ts';
import { ConnectorKeyStore, type ConnectorKeyId } from '../connectors/keys.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { generateError, notBuiltGenerateRuntime, type GenerateApp, type GenerateEnv, type GenerateRouteDeps, type GenerateRuntime } from './contract.ts';
import { generateLimitsAnswer, writeGenerateLimits } from './limits.ts';

const parse = <S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> => {
  const r = schema.safeParse(raw ?? {});
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};
const json = async (c: Context<GenerateEnv>): Promise<unknown> => {
  try { const t = await c.req.text(); return t ? JSON.parse(t) : {}; } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
};
const keyedService = (id: string) => {
  const d = generatorById(id);
  if (!d || d.auth.kind !== 'key') throw generateError('unknownService', { service: id.slice(0, 40) }, id.slice(0, 40));
  return d;
};
const index = (raw: string): number => {
  const i = Number(raw);
  if (!Number.isInteger(i) || i < 0 || i >= GEN_LIMITS.candidates.max) throw generateError('candidateUnknown', { index: raw.slice(0, 8) }, Number.isFinite(i) ? i : -1);
  return i;
};

/** The checks of every «יצירה» action, shared by REST (below) and MCP (mcp.ts). Scope is the caller's (need / run). */
export function createGenerateService(store: Store, gov: Governance, dataDir: string, runtime: GenerateRuntime = notBuiltGenerateRuntime) {
  const read = (p: Principal, projectId: string) => { store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe'); };
  const acting = (p: Principal, projectId: string) => {
    read(p, projectId);
    if (p.kind === 'agent' && p.mode === 'propose') throw generateError('proposeOnly', { mode: 'propose' });
    if (!actsAsOwner(p)) throw generateError('guarded', { mode: 'guarded' }); // G1: guarded mode keeps generating to the owner's session
    gov.assertMayAct(p, projectId, 'job');
  };
  const keys = new ConnectorKeyStore(dataDir);
  return {
    list: (p: Principal) => runtime.list(p),
    limits: (_p: Principal) => generateLimitsAnswer(store, dataDir),
    setLimits: (p: Principal, raw: unknown) => {
      if (!ownerKeeps(p)) throw generateError('ownerRequired'); // the owner's own limit, kept in both modes (an agent cannot raise its own)
      writeGenerateLimits(dataDir, raw);
      return generateLimitsAnswer(store, dataDir);
    },
    setKey: (p: Principal, service: string, raw: unknown) => {
      if (!isOwnerFloor(p)) throw generateError('ownerRequired'); // C9e: storing the key
      const d = keyedService(service);
      const b = parse(GenerateCredentialsBodySchema, raw);
      return { service: d.id, ...keys.write(generatorKeyId(d.id) as ConnectorKeyId, b.key) };
    },
    deleteKey: (p: Principal, service: string) => {
      if (!isOwnerFloor(p)) throw generateError('ownerRequired'); // C9e: forgetting the key
      const d = keyedService(service);
      return { service: d.id, ...keys.delete(generatorKeyId(d.id) as ConnectorKeyId) };
    },
    estimate: (p: Principal, projectId: string, raw: unknown) => { read(p, projectId); return runtime.estimate(p, projectId, parse(GenerateRequestBodySchema, raw)); },
    start: (p: Principal, projectId: string, raw: unknown) => { acting(p, projectId); return runtime.start(p, projectId, parse(GenerateRequestBodySchema, raw)); },
    get: (p: Principal, projectId: string, jobId: string) => { read(p, projectId); return runtime.get(p, projectId, jobId); },
    cancel: (p: Principal, projectId: string, jobId: string) => { acting(p, projectId); return runtime.cancel(p, projectId, jobId); },
    candidate: (p: Principal, projectId: string, jobId: string, i: string, range: string | null) => { read(p, projectId); return runtime.candidate(p, projectId, jobId, index(i), range); },
    apply: (p: Principal, projectId: string, jobId: string, raw: unknown) => { acting(p, projectId); return runtime.apply(p, projectId, jobId, parse(GenerateApplyBodySchema, raw)); },
    dismiss: (p: Principal, projectId: string, jobId: string, raw: unknown) => { acting(p, projectId); return runtime.dismiss(p, projectId, jobId, parse(GenerateDismissBodySchema, raw).candidates ?? null); },
  };
}
export type GenerateService = ReturnType<typeof createGenerateService>;

export function registerGenerateRoutes(app: GenerateApp, deps: GenerateRouteDeps): GenerateService {
  const { need } = deps;
  const svc = createGenerateService(deps.store, deps.gov, deps.cfg.dataDir, deps.runtime ?? notBuiltGenerateRuntime);
  const P = '/api/v1/projects/:id/generate';
  app.get('/api/v1/generate', (c) => c.json(svc.list(need(c, 'observe'))));
  // the literal segment before :service
  app.get('/api/v1/generate/limits', (c) => c.json(svc.limits(need(c, 'observe'))));
  app.put('/api/v1/generate/limits', async (c) => { const p = need(c, 'observe'); return c.json(svc.setLimits(p, await json(c))); });
  app.put('/api/v1/generate/:service/credentials', async (c) => { const p = need(c, 'observe'); return c.json(svc.setKey(p, c.req.param('service'), await json(c))); });
  app.delete('/api/v1/generate/:service/credentials', (c) => { const p = need(c, 'observe'); return c.json(svc.deleteKey(p, c.req.param('service'))); });
  app.post(`${P}/estimate`, async (c) => { const p = need(c, 'observe'); return c.json(await svc.estimate(p, c.req.param('id'), await json(c))); });
  app.post(P, async (c) => { const p = need(c, 'edit'); return c.json(await svc.start(p, c.req.param('id'), await json(c)), 202); });
  app.get(`${P}/:jobId`, (c) => { const p = need(c, 'observe'); return c.json(svc.get(p, c.req.param('id'), c.req.param('jobId'))); });
  app.post(`${P}/:jobId/cancel`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.cancel(p, c.req.param('id'), c.req.param('jobId'))); });
  app.get(`${P}/:jobId/candidates/:index`, async (c) => { const p = need(c, 'observe'); return svc.candidate(p, c.req.param('id'), c.req.param('jobId'), c.req.param('index'), c.req.header('range') ?? null); });
  app.post(`${P}/:jobId/apply`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.apply(p, c.req.param('id'), c.req.param('jobId'), await json(c))); });
  app.post(`${P}/:jobId/dismiss`, async (c) => { const p = need(c, 'edit'); return c.json(svc.dismiss(p, c.req.param('id'), c.req.param('jobId'), await json(c))); });
  return svc;
}
