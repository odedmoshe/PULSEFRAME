/**
 * REST calls of «ייצוא/ייבוא ציר זמן» (wave 8 interchange; apps/server/src/interchange/contract.ts INTERCHANGE_ROUTES, documented in
 * openapi.ts). Kept apart from apps/web/src/api.ts. Until W2 builds the runtime every call answers 501 interchange_not_built (ApiFailure).
 * The export answer is JSON (verify C6): the dialog makes the Blob download from `text` under `fileName` with `mimeType`.
 */
import type { TimelineExportAnswer, TimelineExportQuery, TimelineImportAnswer, TimelineImportBody, TimelineImportPlanAnswer, TimelineImportPlanBody } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const proj = (id: string) => `/projects/${encodeURIComponent(id)}`;
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const interchangeApi = {
  exportTimeline: (projectId: string, q: TimelineExportQuery) => {
    const qs = new URLSearchParams({ format: q.format, ...(q.sequenceId ? { sequenceId: q.sequenceId } : {}), ...(q.variantId ? { variantId: q.variantId } : {}) });
    return call<TimelineExportAnswer>(`${proj(projectId)}/timeline-export?${qs.toString()}`);
  },
  /** read-only */
  planImport: (projectId: string, body: TimelineImportPlanBody) => call<TimelineImportPlanAnswer>(`${proj(projectId)}/timeline-import/plan`, post(body)),
  /** ONE undoable step; 409 stale_revision when the project moved since the plan */
  importTimeline: (projectId: string, body: TimelineImportBody) => call<TimelineImportAnswer>(`${proj(projectId)}/timeline-import`, post(body)),
};
