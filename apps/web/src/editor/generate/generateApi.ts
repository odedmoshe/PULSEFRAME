/**
 * REST calls of «יצירה» (wave 8 generate; apps/server/src/generate/routes.ts, core GENERATE_ROUTES, documented in openapi.ts). Kept apart
 * from apps/web/src/api.ts. Until W1 builds the runtime the project routes and the list answer 501 generate_not_built (ApiFailure); the
 * limits and the key are complete. A held amount is released through the existing jobs route with the ledger row id.
 */
import type { GenerateApplyAnswer, GenerateApplyBody, GenerateEstimateAnswer, GenerateLimitsAnswer, GenerateLimitsBody, GenerateRequestBody, GenerationJobView, GeneratorStateView } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const proj = (id: string) => `/projects/${encodeURIComponent(id)}/generate`;
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
export const generateApi = {
  list: () => call<GeneratorStateView[]>('/generate'),
  limits: () => call<GenerateLimitsAnswer>('/generate/limits'),
  /** the owner's own session (403 owner_required otherwise) */
  setLimits: (body: GenerateLimitsBody) => call<GenerateLimitsAnswer>('/generate/limits', send('PUT', body)),
  /** the owner's own session; never answers the value */
  setKey: (service: string, key: string) => call<{ service: string; keySet: boolean; keyAddedAt: string | null }>(`/generate/${encodeURIComponent(service)}/credentials`, send('PUT', { key })),
  deleteKey: (service: string) => call<{ service: string; keySet: boolean; keyAddedAt: string | null }>(`/generate/${encodeURIComponent(service)}/credentials`, send('DELETE')),
  /** no call to any service */
  estimate: (projectId: string, body: GenerateRequestBody) => call<GenerateEstimateAnswer>(`${proj(projectId)}/estimate`, send('POST', body)),
  /** COSTS MONEY: the request; 202 with the job */
  start: (projectId: string, body: GenerateRequestBody) => call<GenerationJobView>(proj(projectId), send('POST', body)),
  get: (projectId: string, jobId: string) => call<GenerationJobView>(`${proj(projectId)}/${encodeURIComponent(jobId)}`),
  cancel: (projectId: string, jobId: string) => call<GenerationJobView>(`${proj(projectId)}/${encodeURIComponent(jobId)}/cancel`, send('POST', {})),
  candidateUrl: (projectId: string, jobId: string, index: number) => `/api/v1${proj(projectId)}/${encodeURIComponent(jobId)}/candidates/${index}`,
  /** ONE undoable step */
  apply: (projectId: string, jobId: string, body: GenerateApplyBody) => call<GenerateApplyAnswer>(`${proj(projectId)}/${encodeURIComponent(jobId)}/apply`, send('POST', body)),
  dismiss: (projectId: string, jobId: string, candidates?: number[]) => call<GenerationJobView>(`${proj(projectId)}/${encodeURIComponent(jobId)}/dismiss`, send('POST', candidates ? { candidates } : {})),
  /** the owner's own session: the existing release route, with the ledger row id */
  releaseHeld: (ledgerId: string) => call<{ jobId: string; ledger: unknown }>(`/jobs/${encodeURIComponent(ledgerId)}/budget/release`, send('POST', {})),
};
