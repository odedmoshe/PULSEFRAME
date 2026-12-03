/**
 * The server side of «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» (wave 8 `interchange`; core interchange/contract.ts). LEAD-OWNED and
 * frozen after the pre-pass: the route table, the MCP tool names, the runtime interface W2 builds (routes.ts calls it after its
 * checks), the not-built runtime and the route errors.
 *
 * RULES (decisions «interchange» 2026-12-02; verify C6, C7, C9, C14; ADR-0036):
 * - Export: 'observe'. The runtime calls `outputDoc` (export.ts, NOT moved: C9) first for its 404, reads the document through the same
 *   people projection as every read (peoplePrivacy.ts forPrincipal), then core toInterchange → writeOtio / writeXmeml. The answer is
 *   JSON {fileName, text, notes, …} (C6): no notes header, no content-disposition.
 * - Plan: 'observe', read-only: readOtio(content, {projectRate}) → suggestBindings → planImport (dry) → TimelineImportPlanAnswer.
 * - Apply: 'edit' scope, governance 'edit', propose-mode credentials refused up front (a proposal cannot carry the internal op),
 *   assertUnrestricted (it adds a sequence with tracks and clips) — exactly as shorts. The server reads and plans AGAIN from `content`
 *   (C7: no client sends snapped times), checks the owner's bindings (unknownRef, badBinding), and commits ONE apply_timeline_import
 *   with allowInternal through governance as the caller against body.expectedRevision ?? the planned revision (409 stale_revision).
 *   Open mode: an edit agent does all of this like the owner. No new gate.
 * - Untrusted input: the REST body is capped at IX_LIMITS.maxBodyBytes BEFORE parsing (413 ix_too_large, routes.ts); MCP content at
 *   IX_LIMITS.maxMcpContentBytes. Nothing in a file is fetched or opened (the core reader is pure; a source walk pins it).
 */
import type { Context, Hono } from 'hono';
import { INTERCHANGE_API, type InterchangeApiKey, type TimelineExportAnswer, type TimelineExportQuery, type TimelineImportAnswer, type TimelineImportBody, type TimelineImportPlanAnswer, type TimelineImportPlanBody } from '@pulseframe/core';
import type { Scope } from '../auth.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';

/** Every interchange route, as Hono registers it (peopleSurfaces.ts classifies each; openapi.ts documents each). */
export const INTERCHANGE_ROUTES = [
  'GET /api/v1/projects/:id/timeline-export',
  'POST /api/v1/projects/:id/timeline-import/plan',
  'POST /api/v1/projects/:id/timeline-import',
] as const;
/** The MCP tools (mcp.ts, through routes.ts createInterchangeService). `import_timeline` is a SERVER tool, not an op (C7). */
export const INTERCHANGE_MCP_TOOLS = ['export_timeline', 'plan_timeline_import', 'import_timeline'] as const;

export function interchangeError<K extends InterchangeApiKey>(key: K, details: Record<string, unknown> = {}, ...args: Parameters<(typeof INTERCHANGE_API)[K]['message']>): ApiError {
  const r = INTERCHANGE_API[key] as { status: number; code: string; message: (...a: unknown[]) => string; hint: string };
  return new ApiError(r.status, r.code, r.message(...args), details, r.hint);
}

/** W2 builds it (apps/server/src/interchange/runtime.ts). The checks are routes.ts's (createInterchangeService). */
export interface InterchangeRuntime {
  exportTimeline(p: Principal, projectId: string, q: TimelineExportQuery): Promise<TimelineExportAnswer>;
  plan(p: Principal, projectId: string, body: TimelineImportPlanBody): Promise<TimelineImportPlanAnswer>;
  /** after the apply checks: read + plan again, check bindings, ONE gov commit of apply_timeline_import (allowInternal) */
  apply(p: Principal, projectId: string, body: TimelineImportBody): Promise<TimelineImportAnswer>;
}
const notBuilt = (): never => { throw interchangeError('notBuilt'); };
export const notBuiltInterchangeRuntime: InterchangeRuntime = { exportTimeline: async () => notBuilt(), plan: async () => notBuilt(), apply: async () => notBuilt() };

/** What W2's runtime is built from (routes.ts and mcp.ts pass it). */
export interface InterchangeDeps { store: Store; gov: Governance }

export type InterchangeEnv = { Variables: { principal: Principal } };
export type InterchangeApp = Hono<InterchangeEnv>;
export interface InterchangeRouteDeps extends InterchangeDeps { need: (c: Context<InterchangeEnv>, scope: Scope) => Principal }
