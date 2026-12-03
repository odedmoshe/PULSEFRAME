/**
 * The sounddesign routes and the one service REST and MCP share (wave 8 `sounddesign`; contract.ts SOUND_DESIGN_ROUTES). LEAD PRE-PASS:
 * the checks in order — scope (the caller: REST `need`, MCP `run`) → the project (governance) → propose mode refused → guarded mode
 * (actsAsOwner) → the body (core schema) — then the runtime, which answers 501 sounddesign_not_built until W2 builds it. The three
 * policy lines are named by autonomy.ts OPEN_GATES rows S1, S2 and S3: keep their text exactly. This file stays lead-owned (frozen);
 * W2 builds runtime.ts.
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { SoundDesignApplyBodySchema, type SoundDesignApplyBody } from '@pulseframe/core';
import { actsAsOwner, warnsOpen } from '../autonomy.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { notBuiltSoundDesignRuntime, soundDesignError, type SoundDesignCallCtx, type SoundDesignEnv, type SoundDesignApp, type SoundDesignRouteDeps, type SoundDesignRuntime } from './contract.ts';

const json = async (c: Context<SoundDesignEnv>): Promise<unknown> => {
  try { const t = await c.req.text(); return t ? JSON.parse(t) : {}; } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
};
const parseBody = (raw: unknown): SoundDesignApplyBody => {
  const r = SoundDesignApplyBodySchema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};

/** The checks of every sounddesign action, shared by REST (below) and MCP (mcp.ts). Scope is the caller's (need / run). */
export function createSoundDesignService(store: Store, gov: Governance, modeCfg: SoundDesignRouteDeps['modeCfg'], runtime: SoundDesignRuntime = notBuiltSoundDesignRuntime) {
  const ctxOf = (p: Principal): SoundDesignCallCtx => {
    const unheardAllowed = warnsOpen(modeCfg); // S3: open mode places an unheard sound with an open warning; guarded refuses it
    const ownerView = actsAsOwner(p); // S2: heard, recipes and the bad count only for whoever acts as the owner
    return { ownerView, unheardAllowed, mode: unheardAllowed ? 'open' : 'guarded' };
  };
  return {
    sounds: (p: Principal) => runtime.sounds(p, ctxOf(p)),
    plan: (p: Principal, projectId: string, sequenceId?: string) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      return runtime.plan(p, projectId, sequenceId, ctxOf(p));
    },
    apply: (p: Principal, projectId: string, raw: unknown) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      if (p.kind === 'agent' && p.mode === 'propose') throw soundDesignError('proposeOnly', { mode: 'propose' });
      if (!actsAsOwner(p)) throw soundDesignError('ownerRequired', { mode: 'guarded' }); // S1
      gov.assertMayAct(p, projectId, 'edit');
      return runtime.apply(p, projectId, parseBody(raw), ctxOf(p));
    },
  };
}
export type SoundDesignService = ReturnType<typeof createSoundDesignService>;

export function registerSoundDesignRoutes(app: SoundDesignApp, deps: SoundDesignRouteDeps): SoundDesignService {
  const { need } = deps;
  const svc = createSoundDesignService(deps.store, deps.gov, deps.modeCfg, deps.runtime ?? notBuiltSoundDesignRuntime);
  const P = '/api/v1/projects/:id';
  app.get('/api/v1/sound-design/sounds', async (c) => c.json(await svc.sounds(need(c, 'observe'))));
  app.get(`${P}/sound-suggestions`, async (c) => { const p = need(c, 'observe'); return c.json(await svc.plan(p, c.req.param('id'), c.req.query('sequenceId') || undefined)); });
  app.post(`${P}/sound-suggestions/apply`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.apply(p, c.req.param('id'), await json(c))); });
  return svc;
}
