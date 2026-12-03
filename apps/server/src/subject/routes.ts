/**
 * The format plan route of «עקבו אחרי הדמות» and the one service REST and MCP share (wave 8 subject; core SUBJECT_PLAN_ROUTE,
 * SUBJECT_MCP_TOOLS). LEAD PRE-PASS: the checks in order — scope (the caller: REST `need`, MCP `run`, both observe) → the project
 * (governance observe) → the body (core FormatReframeBodySchema, 400) → the sequence and the format (404, through projectOutput) — then
 * 501 subject_not_built in a build without SUBJECT_PLAN_BUILT (this build has it). Read-only: nothing is committed here; the client or agent applies `operations` in ONE
 * transaction. No policy gate (open by default). W2 (built): `answer` runs planFormatReframe (core subjectReframe.ts) and maps its refusals (SUBJECT_ROUTE_REFUSALS: 422
 * plan_too_large, format_keys_cap, subject_track_invalid).
 */
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { FormatReframeBodySchema, OutputTargetError, planFormatReframe, projectOutput, SUBJECT_PLAN_BUILT, SUBJECT_PLAN_NOTE, SUBJECT_ROUTE_REFUSALS, SubjectPlanError, type FormatReframeBody, type FormatReframePlanView, type ProjectDocument } from '@pulseframe/core';
import type { Governance, Principal } from '../governance.ts';
import type { Scope } from '../auth.ts';
import { ApiError, type Store } from '../store.ts';

export type SubjectEnv = { Variables: { principal: Principal } };
export interface SubjectRouteDeps { store: Store; gov: Governance; need: (c: Context<SubjectEnv>, scope: Scope) => Principal }

/** A route refusal of this track as an ApiError (status, code, English sentence, next step). */
export function subjectRouteError(key: keyof typeof SUBJECT_ROUTE_REFUSALS, details: Record<string, unknown>, ...values: unknown[]): ApiError {
  const r = SUBJECT_ROUTE_REFUSALS[key] as { status: number; code: string; message: (...a: unknown[]) => string; hint: string };
  return new ApiError(r.status, r.code, r.message(...values), details, r.hint);
}

/** The real answer: planFormatReframe on the stored document, its revision and the note; the planner's refusals as 422 with their words. */
function answer(doc: ProjectDocument, revision: number, variantId: string, body: FormatReframeBody): FormatReframePlanView {
  try {
    const plan = planFormatReframe(doc, variantId, body);
    return { revision, sequenceId: body.sequenceId ?? doc.mainSequenceId, variantId, operations: plan.operations, shots: plan.shots, warnings: plan.warnings, note: SUBJECT_PLAN_NOTE };
  } catch (e) {
    if (e instanceof SubjectPlanError) throw subjectRouteError(e.key, e.details, ...e.values);
    throw e;
  }
}

export function createSubjectService(store: Store, gov: Governance) {
  return {
    plan: (p: Principal, projectId: string, variantId: string, raw: unknown): FormatReframePlanView => {
      const proj = store.getProject(projectId);
      gov.assertMayAct(p, projectId, 'observe');
      const r = FormatReframeBodySchema.safeParse(raw ?? {});
      if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues.slice(0, 10) });
      try { projectOutput(proj.doc, { sequenceId: r.data.sequenceId ?? proj.doc.mainSequenceId, variantId }); } catch (e) {
        if (e instanceof OutputTargetError) throw e.code === 'variant_not_found' ? subjectRouteError('notFormat', { variantId }, variantId) : new ApiError(404, 'not_found', e.message, e.details);
        throw e;
      }
      if (!SUBJECT_PLAN_BUILT) throw subjectRouteError('notBuilt', { variantId });
      return answer(proj.doc, proj.revision, variantId, r.data);
    },
  };
}
export type SubjectService = ReturnType<typeof createSubjectService>;

export function registerSubjectRoutes(app: Hono<SubjectEnv>, deps: SubjectRouteDeps): SubjectService {
  const svc = createSubjectService(deps.store, deps.gov);
  app.post('/api/v1/projects/:id/variants/:variantId/reframe-plan', async (c) => {
    const p = deps.need(c, 'observe');
    const raw = await c.req.json().catch(() => ({}));
    return c.json(svc.plan(p, c.req.param('id'), c.req.param('variantId'), raw));
  });
  return svc;
}
