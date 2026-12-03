/**
 * The publish routes and the one service REST and MCP share (wave 8 `publish`; contract.ts PUBLISH_ROUTES). LEAD PRE-PASS: the checks
 * in order — scope (the caller: REST `need`, MCP `run`) → the project (governance) → openOrOwner / the owner floor → the body (core
 * schemas) — then the runtime, which answers 501 publish_not_built until W1 builds it. W1 owns this file after the pre-pass and keeps
 * the checks and the two guard lines exactly (autonomy.ts FLOOR_SITES C9d and OPEN_GATES P1 name them).
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { PublishBodySchema, PublishPlanBodySchema, PublishSettingsBodySchema, YoutubeClientBodySchema, type PublishBody, type PublishPlanBody } from '@pulseframe/core';
import { actsAsOwner, isOwnerFloor } from '../autonomy.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { notBuiltPublishRuntime, publishError, type PublishApp, type PublishEnv, type PublishRouteDeps, type PublishRuntime } from './contract.ts';

const parseWith = <S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> => {
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};
const json = async (c: Context<PublishEnv>): Promise<unknown> => {
  try { const t = await c.req.text(); return t ? JSON.parse(t) : {}; } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
};
/** FLOOR C9d (both modes): the Google client and the YouTube sign-in are the owner's own session. */
const owner = (p: Principal): Principal => { if (!isOwnerFloor(p)) throw publishError('ownerRequired'); return p; };
/** OPEN_GATES P1: guarded mode keeps publishing and the folder to whoever acts as the owner; open mode lets every editing credential. */
const openOrOwner = (p: Principal): Principal => { if (!actsAsOwner(p)) throw publishError('guarded', { mode: 'guarded' }); return p; };

/** The checks of every publish action, shared by REST (below) and MCP (mcp.ts). Scope is the caller's (need / run). */
export function createPublishService(store: Store, gov: Governance, runtime: PublishRuntime = notBuiltPublishRuntime) {
  return {
    destinations: (p: Principal) => runtime.destinations(p),
    settings: (p: Principal) => runtime.settings(p),
    setSettings: (p: Principal, raw: unknown) => { openOrOwner(p); return runtime.setSettings(p, parseWith(PublishSettingsBodySchema, raw).folder); },
    setClient: (p: Principal, raw: unknown) => { owner(p); return runtime.setClient(p, parseWith(YoutubeClientBodySchema, raw)); },
    deleteClient: (p: Principal) => { owner(p); return runtime.deleteClient(p); },
    signIn: (p: Principal) => { owner(p); return runtime.signIn(p); },
    signOut: (p: Principal) => { owner(p); return runtime.signOut(p); },
    plan: (p: Principal, projectId: string, raw: unknown) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      return runtime.plan(p, projectId, parseWith(PublishPlanBodySchema, raw) as PublishPlanBody);
    },
    start: (p: Principal, projectId: string, raw: unknown) => {
      store.getProject(projectId); openOrOwner(p); gov.assertMayAct(p, projectId, 'job');
      return runtime.start(p, projectId, parseWith(PublishBodySchema, raw) as PublishBody);
    },
    cancel: (p: Principal, jobId: string) => runtime.cancel(p, jobId),
  };
}
export type PublishService = ReturnType<typeof createPublishService>;

export function registerPublishRoutes(app: PublishApp, deps: PublishRouteDeps): PublishService {
  const { need } = deps;
  const svc = createPublishService(deps.store, deps.gov, deps.runtime ?? notBuiltPublishRuntime);
  const P = '/api/v1/projects/:id';
  app.get('/api/v1/publish/destinations', (c) => c.json(svc.destinations(need(c, 'observe'))));
  app.get('/api/v1/publish/settings', (c) => c.json(svc.settings(need(c, 'observe'))));
  app.put('/api/v1/publish/settings', async (c) => { const p = need(c, 'edit'); return c.json(svc.setSettings(p, await json(c))); });
  app.put('/api/v1/publish/youtube/client', async (c) => { const p = need(c, 'observe'); return c.json(svc.setClient(p, await json(c))); });
  app.delete('/api/v1/publish/youtube/client', (c) => c.json(svc.deleteClient(need(c, 'observe'))));
  app.post('/api/v1/publish/youtube/sign-in', async (c) => c.json(await svc.signIn(need(c, 'observe'))));
  app.delete('/api/v1/publish/youtube/sign-in', (c) => c.json(svc.signOut(need(c, 'observe'))));
  app.post(`${P}/publish/plan`, async (c) => { const p = need(c, 'observe'); return c.json(await svc.plan(p, c.req.param('id'), await json(c))); });
  app.post(`${P}/publish`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.start(p, c.req.param('id'), await json(c)), 202); });
  return svc;
}
