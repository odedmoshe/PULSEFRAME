/**
 * REST call of «עקבו אחרי הדמות» (wave 8 subject; core SUBJECT_PLAN_ROUTE, documented in openapi.ts). Kept apart from apps/web/src/api.ts.
 * Until W2 builds the planner the route answers 501 subject_not_built (ApiFailure). The answer's `operations` are committed by the caller
 * as ONE transaction (editor.commit), with expectedRevision = the answer's revision. Frozen after the pre-pass.
 */
import type { FormatReframeBody, FormatReframePlanView } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

export const subjectApi = {
  /** read-only (observe scope) */
  async planFormatReframe(projectId: string, variantId: string, body: Partial<FormatReframeBody>): Promise<FormatReframePlanView> {
    const r = await fetch(`/api/v1/projects/${encodeURIComponent(projectId)}/variants/${encodeURIComponent(variantId)}/reframe-plan`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
    if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
    return data as FormatReframePlanView;
  },
};
