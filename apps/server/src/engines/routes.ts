/**
 * The engine routes and the service the MCP tools share with them (wave 8 engines; contract.ts ENGINE_ROUTES and its RULES). The
 * pre-pass writes the order of checks and the two policy lines (E1 guarded, E2 reading) COMPLETE; W2 builds the rest (marked W2).
 *
 * Order of checks on every route: scope (need() for REST, run(scope) for MCP) → project (it exists; the grant covers it) → who may act:
 * an agent in guarded mode 403 engines_guarded (E1, actsAsOwner), a paused agent 403 engine_agents_paused, governance 'job' / 'edit'
 * (Observe and Propose credentials are refused) → body (core schemas: 400 invalid_request; 422 engine_bad_request with
 * details.problems for facts the schema cannot see: an unknown engine 404, a mode the engine does not offer, a placeholder naming
 * nothing, an input that is not in the project) → capacity (429 engine_busy) → the runner (W1; until wired, 501 engine_not_built).
 * The scan (core scanScript) never refuses: its findings come back as warnings with offsets in the 202 answer.
 *
 * W2: recipe expansion (engines/recipes/*: waveform, ASS with `ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts` and a font
 * input, denoise), `then` applied when the job succeeds as the submitter (the made watchThen pattern; outcome in report.autoApply),
 * the link import's address check (the sources track's safe-downloader policy: loopback, link-local, the machine's own addresses refused
 * as a fact, engine_link_address), the recipe of an asset rebuilt from provenance.engine and its blobs (missing inputs named).
 */
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { z } from 'zod';
import {
  ENGINE_JOB_TYPE, ENGINE_LIMITS, EngineApplyRequestSchema, EngineLinkRequestSchema, EngineRecipeRunRequestSchema, EngineRunRequestSchema,
  type ApplyEngineResultOutput, type EngineAssetRecipe, type EngineJobReport, type EngineWarning,
} from '@pulseframe/core';
import type { Principal } from '../governance.ts';
import { actsAsOwner } from '../autonomy.ts';
import type { Governance } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { engineError, engineOutputHeaders, notBuiltEngineRunner, type EngineApp, type EngineListAnswer, type EngineRecipesAnswer, type EngineRouteDeps, type EngineRunAnswer, type EngineRunner } from './contract.ts';

/** The engine operations behind the REST routes and the MCP tools. The caller has checked the scope. */
export interface EngineService {
  list(p: Principal): Promise<EngineListAnswer>;
  recipes(p: Principal): EngineRecipesAnswer;
  run(p: Principal, projectId: string, body: unknown): Promise<EngineRunAnswer>;
  link(p: Principal, projectId: string, body: unknown): Promise<EngineRunAnswer>;
  report(p: Principal, projectId: string, jobId: string): EngineJobReport;
  log(p: Principal, projectId: string, jobId: string): { path: string; bytes: number };
  output(p: Principal, projectId: string, jobId: string, name: string): { path: string; bytes: number; kind: 'video' | 'audio' | 'image' | 'json'; ext: string };
  still(p: Principal, projectId: string, jobId: string, name: string, index: number): { png: Buffer };
  apply(p: Principal, projectId: string, jobId: string, body: unknown): Promise<{ revision: number; output: ApplyEngineResultOutput; warnings: { why: EngineWarning; message: string }[] }>;
  dismiss(p: Principal, projectId: string, jobId: string): { dismissed: true };
  recipe(p: Principal, projectId: string, assetId: string): EngineAssetRecipe;
  /** the generic cancel of an engine.run job (http.ts /jobs/:jobId/cancel and MCP cancel_job dispatch here, never to capabilities.cancel) */
  cancel(p: Principal, jobId: string): { jobId: string; status: string; outcome: string };
}

const parse = <S extends z.ZodType>(schema: S, body: unknown): z.infer<S> => {
  const r = schema.safeParse(body);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};

export function createEngineService(store: Store, gov: Governance, runner: EngineRunner): EngineService {
  const project = (p: Principal, projectId: string) => { store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe'); };
  /** E1 (guarded mode closes engines to agents; ADR-0036: guarded is the owner's chosen "today"), the pause brake, then governance */
  const mayRun = (p: Principal, projectId: string, need: 'job' | 'edit') => {
    if (!actsAsOwner(p)) throw engineError('guarded', { mode: 'guarded' });
    if (p.kind === 'agent' && gov.isPaused(projectId)) throw engineError('agentsPaused', { projectId });
    gov.assertMayAct(p, projectId, need);
  };
  /** E2 (the made reading rule M1): whoever acts as the owner, or the credential that submitted the run */
  const ownRun = (p: Principal, projectId: string, jobId: string): EngineJobReport => {
    const r = runner.report(projectId, jobId);
    if (!actsAsOwner(p) && r.submittedBy !== p.actor) throw engineError('notYours', { jobId });
    return r;
  };
  return {
    async list(_p) { return { engines: await runner.list() }; },
    recipes(_p) { throw engineError('notBuilt'); }, // W2: { recipes: ENGINE_RECIPES }
    async run(p, projectId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'job');
      const recipe = EngineRecipeRunRequestSchema.safeParse(body);
      if (recipe.success) throw engineError('notBuilt', { recipe: recipe.data.recipe.id }); // W2: expand the recipe into an EngineRunRequest
      const req = parse(EngineRunRequestSchema, body);
      // W2: engine known and offering the mode, inputs in the project / catalogue, placeholders (substituteArgs), scanScript warnings, capacity
      return { ...(await runner.start(p, projectId, req, { warnings: [] })), warnings: [] };
    },
    async link(p, projectId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'job');
      const req = parse(EngineLinkRequestSchema, body);
      // W2: the address check (engine_link_address), capacity
      return { ...(await runner.startLink(p, projectId, req)), warnings: [] };
    },
    report(p, projectId, jobId) { project(p, projectId); return ownRun(p, projectId, jobId); },
    log(p, projectId, jobId) { project(p, projectId); ownRun(p, projectId, jobId); return runner.log(projectId, jobId); },
    output(p, projectId, jobId, name) { project(p, projectId); ownRun(p, projectId, jobId); return runner.output(projectId, jobId, name); },
    still(p, projectId, jobId, name, index) {
      project(p, projectId);
      if (index !== 0 && index !== 1 && index !== 2) throw engineError('noOutput', { index });
      ownRun(p, projectId, jobId);
      return runner.still(projectId, jobId, name, index);
    },
    async apply(p, projectId, jobId, body) {
      project(p, projectId);
      mayRun(p, projectId, 'edit');
      const req = parse(EngineApplyRequestSchema, body ?? {});
      ownRun(p, projectId, jobId);
      return runner.apply(p, projectId, jobId, req);
    },
    dismiss(p, projectId, jobId) { project(p, projectId); ownRun(p, projectId, jobId); runner.dismiss(projectId, jobId, p.actor); return { dismissed: true }; },
    recipe(p, projectId, _assetId) { project(p, projectId); throw engineError('notBuilt'); }, // W2: rebuild from provenance.engine + blobs
    cancel(p, jobId) {
      const j = store.getJob(jobId);
      if (j.type !== ENGINE_JOB_TYPE) throw engineError('jobNotFound', { jobId });
      ownRun(p, j.projectId, jobId);
      return runner.cancel(jobId, p.actor);
    },
  };
}

/** Registers the routes and returns their service: createApp hands it to the MCP endpoint (mcp.ts bindEngines), so REST and MCP share one runner. */
export function registerEngineRoutes(app: EngineApp, deps: EngineRouteDeps): EngineService {
  const { store, gov, need } = deps;
  const svc = createEngineService(store, gov, deps.runner ?? notBuiltEngineRunner);
  const P = '/api/v1/projects/:id';
  const json = async (c: { req: { json: () => Promise<unknown> } }) => c.req.json().catch(() => undefined);
  const stream = (path: string) => Readable.toWeb(fs.createReadStream(path)) as unknown as ReadableStream<Uint8Array>;

  app.get('/api/v1/engines', async (c) => { const p = need(c, 'observe'); return c.json(await svc.list(p)); });
  app.get('/api/v1/engines/recipes', (c) => { const p = need(c, 'observe'); return c.json(svc.recipes(p)); });
  app.post(`${P}/engines/runs`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.run(p, c.req.param('id'), await json(c)), 202); });
  app.post(`${P}/engines/link`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.link(p, c.req.param('id'), await json(c)), 202); });
  app.get(`${P}/engines/runs/:jobId`, (c) => { const p = need(c, 'observe'); return c.json(svc.report(p, c.req.param('id'), c.req.param('jobId'))); });
  app.get(`${P}/engines/runs/:jobId/log`, (c) => {
    const p = need(c, 'observe');
    const f = svc.log(p, c.req.param('id'), c.req.param('jobId'));
    return c.body(stream(f.path), 200, engineOutputHeaders({ kind: 'log', name: `log-${c.req.param('jobId')}`, download: c.req.query('download') === '1' }, f.bytes));
  });
  app.get(`${P}/engines/runs/:jobId/output/:name`, (c) => {
    const p = need(c, 'observe');
    const f = svc.output(p, c.req.param('id'), c.req.param('jobId'), c.req.param('name'));
    return c.body(stream(f.path), 200, engineOutputHeaders({ kind: f.kind, ext: f.ext, name: c.req.param('name') }, f.bytes));
  });
  app.get(`${P}/engines/runs/:jobId/output/:name/still/:index`, (c) => {
    const p = need(c, 'observe');
    const raw = c.req.param('index');
    const { png } = svc.still(p, c.req.param('id'), c.req.param('jobId'), c.req.param('name'), /^[0-2]$/.test(raw) ? Number(raw) : -1);
    return c.body(new Uint8Array(png), 200, engineOutputHeaders({ kind: 'still' }, png.length));
  });
  app.post(`${P}/engines/runs/:jobId/apply`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.apply(p, c.req.param('id'), c.req.param('jobId'), await json(c))); });
  app.post(`${P}/engines/runs/:jobId/dismiss`, (c) => { const p = need(c, 'edit'); return c.json(svc.dismiss(p, c.req.param('id'), c.req.param('jobId'))); });
  app.get(`${P}/engines/assets/:assetId/recipe`, (c) => { const p = need(c, 'observe'); return c.json(svc.recipe(p, c.req.param('id'), c.req.param('assetId'))); });
  return svc;
}
/** Retry-After of engine_busy, a polling interval (not an estimate). W2 uses it with ENGINE_LIMITS.queuedPerCredential / queuedTotal. */
export const ENGINE_BUSY_RETRY_SECONDS = 15;
export const ENGINE_QUEUE_LIMITS = { perCredential: ENGINE_LIMITS.queuedPerCredential, total: ENGINE_LIMITS.queuedTotal } as const;
