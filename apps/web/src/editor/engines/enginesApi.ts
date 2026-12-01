/**
 * REST calls of «מנועים» (wave 8 engines; apps/server/src/engines/contract.ts ENGINE_ROUTES, documented in openapi.ts). Kept apart from
 * apps/web/src/api.ts. Until W1/W2 build the server every call answers 501 engine_not_built (ApiFailure).
 */
import type { ApplyEngineResultOutput, EngineApplyRequest, EngineAssetRecipe, EngineInfo, EngineJobReport, EngineLinkRequest, EngineRecipeInfo, EngineRecipeRunRequest, EngineRunRequest } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const P = (id: string) => `/projects/${encodeURIComponent(id)}/engines`;
const run = (projectId: string, jobId: string) => `${P(projectId)}/runs/${encodeURIComponent(jobId)}`;
type Warning = { why: string; message: string; at?: number };
export const enginesApi = {
  list: () => call<{ engines: EngineInfo[] }>('/engines'),
  recipes: () => call<{ recipes: EngineRecipeInfo[] }>('/engines/recipes'),
  run: (projectId: string, req: EngineRunRequest | EngineRecipeRunRequest) => call<{ jobId: string; warnings: Warning[] }>(`${P(projectId)}/runs`, post(req)),
  link: (projectId: string, req: EngineLinkRequest) => call<{ jobId: string; warnings: Warning[] }>(`${P(projectId)}/link`, post(req)),
  report: (projectId: string, jobId: string) => call<EngineJobReport>(run(projectId, jobId)),
  logUrl: (projectId: string, jobId: string) => `/api/v1${run(projectId, jobId)}/log`,
  outputUrl: (projectId: string, jobId: string, name: string) => `/api/v1${run(projectId, jobId)}/output/${encodeURIComponent(name)}`,
  stillUrl: (projectId: string, jobId: string, name: string, k: 0 | 1 | 2) => `/api/v1${run(projectId, jobId)}/output/${encodeURIComponent(name)}/still/${k}`,
  apply: (projectId: string, jobId: string, req: EngineApplyRequest) => call<{ revision: number; output: ApplyEngineResultOutput; warnings: Warning[] }>(`${run(projectId, jobId)}/apply`, post(req)),
  dismiss: (projectId: string, jobId: string) => call<{ dismissed: true }>(`${run(projectId, jobId)}/dismiss`, post({})),
  recipe: (projectId: string, assetId: string) => call<EngineAssetRecipe>(`${P(projectId)}/assets/${encodeURIComponent(assetId)}/recipe`),
  /** the generic job cancel (POST /api/v1/jobs/:jobId/cancel) stops an engine run's whole process tree */
  cancel: (jobId: string) => call<{ jobId: string; status: string; outcome: string }>(`/jobs/${encodeURIComponent(jobId)}/cancel`, post({})),
};
