/**
 * The interchange routes and the one service REST and MCP share (wave 8 interchange; contract.ts INTERCHANGE_ROUTES). LEAD PRE-PASS:
 * the checks in order — scope (the caller: REST `need`, MCP `run`) → the project (governance) → for apply: propose mode refused,
 * governance 'edit', assertUnrestricted (as shorts) → the body (size, core schema) — then the runtime (runtime.ts, W2), which answers
 * 501 interchange_not_built until built. No policy gate: open and guarded mode differ only by the normal scopes. Lead-owned (frozen).
 */
import type { Context } from 'hono';
import { z } from 'zod';
import { IX_LIMITS, TimelineExportQuerySchema, TimelineImportBodySchema, TimelineImportPlanBodySchema } from '@pulseframe/core';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { interchangeError, type InterchangeApp, type InterchangeEnv, type InterchangeRouteDeps, type InterchangeRuntime } from './contract.ts';
import { createInterchangeRuntime } from './runtime.ts';

const parse = <S extends z.ZodType>(schema: S, raw: unknown): z.infer<S> => {
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};
/** The body as JSON, refused with 413 ix_too_large past `max` bytes BEFORE parsing. */
const jsonCapped = async (c: Context<InterchangeEnv>, max: number): Promise<unknown> => {
  const declared = Number(c.req.header('content-length') ?? '0');
  if (declared > max) throw interchangeError('tooLarge', { maxBytes: max }, max);
  const buf = await c.req.arrayBuffer().catch(() => { throw new ApiError(400, 'invalid_request', 'the body cannot be read'); });
  if (buf.byteLength > max) throw interchangeError('tooLarge', { maxBytes: max }, max);
  if (buf.byteLength === 0) return {};
  try { return JSON.parse(new TextDecoder().decode(buf)); } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
};
/** MCP content cap (the REST cap is on the whole body). */
const capContent = (raw: unknown, max: number): unknown => {
  const content = (raw as { content?: unknown } | null)?.content;
  if (typeof content === 'string' && Buffer.byteLength(content, 'utf8') > max) throw interchangeError('tooLarge', { maxBytes: max }, max);
  return raw;
};

/** The checks of every interchange action, shared by REST (below) and MCP (mcp.ts). Scope is the caller's (need / run). */
export function createInterchangeService(store: Store, gov: Governance, runtime: InterchangeRuntime = createInterchangeRuntime({ store, gov })) {
  return {
    exportTimeline: (p: Principal, projectId: string, raw: unknown) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      return runtime.exportTimeline(p, projectId, parse(TimelineExportQuerySchema, raw));
    },
    plan: (p: Principal, projectId: string, raw: unknown, mcp = false) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      return runtime.plan(p, projectId, parse(TimelineImportPlanBodySchema, mcp ? capContent(raw, IX_LIMITS.maxMcpContentBytes) : raw));
    },
    apply: (p: Principal, projectId: string, raw: unknown, mcp = false) => {
      store.getProject(projectId); gov.assertMayAct(p, projectId, 'observe');
      if (p.kind === 'agent' && p.mode === 'propose') throw interchangeError('proposeOnly', { mode: 'propose' });
      gov.assertMayAct(p, projectId, 'edit');
      gov.assertUnrestricted(p, 'import a timeline (it adds a sequence with its tracks and clips)');
      return runtime.apply(p, projectId, parse(TimelineImportBodySchema, mcp ? capContent(raw, IX_LIMITS.maxMcpContentBytes) : raw));
    },
  };
}
export type InterchangeService = ReturnType<typeof createInterchangeService>;

export function registerInterchangeRoutes(app: InterchangeApp, deps: InterchangeRouteDeps): InterchangeService {
  const { need } = deps;
  const svc = createInterchangeService(deps.store, deps.gov);
  const P = '/api/v1/projects/:id';
  app.get(`${P}/timeline-export`, async (c) => {
    const p = need(c, 'observe');
    const q = Object.fromEntries(Object.entries({ format: c.req.query('format'), sequenceId: c.req.query('sequenceId') || undefined, variantId: c.req.query('variantId') || undefined }).filter(([, v]) => v !== undefined));
    return c.json(await svc.exportTimeline(p, c.req.param('id'), q));
  });
  app.post(`${P}/timeline-import/plan`, async (c) => { const p = need(c, 'observe'); return c.json(await svc.plan(p, c.req.param('id'), await jsonCapped(c, IX_LIMITS.maxBodyBytes))); });
  app.post(`${P}/timeline-import`, async (c) => { const p = need(c, 'edit'); return c.json(await svc.apply(p, c.req.param('id'), await jsonCapped(c, IX_LIMITS.maxBodyBytes))); });
  return svc;
}
