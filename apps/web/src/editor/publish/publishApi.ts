/**
 * REST calls of «פרסום» (wave 8 publish; apps/server/src/publish/contract.ts PUBLISH_ROUTES, documented in openapi.ts). Kept apart
 * from apps/web/src/api.ts. Until W1 builds the runtime every call answers 501 publish_not_built (ApiFailure).
 */
import type { DestinationState, PublishBody, PublishPlan, PublishPlanBody, PublishSettings, PublishStartAnswer, SignInStart, YoutubeClientBody } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const proj = (id: string) => `/projects/${encodeURIComponent(id)}`;
export const publishApi = {
  destinations: () => call<DestinationState[]>('/publish/destinations'),
  settings: () => call<PublishSettings>('/publish/settings'),
  setFolder: (folder: string | null) => call<PublishSettings>('/publish/settings', send('PUT', { folder })),
  /** the owner's own session only (403 owner_required otherwise) */
  setClient: (body: YoutubeClientBody) => call<DestinationState>('/publish/youtube/client', send('PUT', body)),
  deleteClient: () => call<DestinationState>('/publish/youtube/client', { method: 'DELETE' }),
  /** the owner opens `authorizeUrl` in their own browser (a plain link with rel="noopener noreferrer"; nothing is opened for them) */
  signIn: () => call<SignInStart>('/publish/youtube/sign-in', send('POST')),
  signOut: () => call<DestinationState>('/publish/youtube/sign-in', { method: 'DELETE' }),
  plan: (projectId: string, body: PublishPlanBody) => call<PublishPlan>(`${proj(projectId)}/publish/plan`, send('POST', body)),
  /** 202; progress through the editor's job events (type `publish`), cancel through the existing cancel_job / POST /jobs/:id/cancel */
  publish: (projectId: string, body: PublishBody) => call<PublishStartAnswer>(`${proj(projectId)}/publish`, send('POST', body)),
};
