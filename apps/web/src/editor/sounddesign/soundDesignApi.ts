/**
 * REST calls of «הצעות סאונד» (wave 8 sounddesign; apps/server/src/soundDesign/contract.ts SOUND_DESIGN_ROUTES, documented in
 * openapi.ts). Kept apart from apps/web/src/api.ts. Until W2 builds the runtime every call answers 501 sounddesign_not_built (ApiFailure).
 * The ten tiles play GET /api/v1/booth/items/sfx:<id>/audio and answer PUT /api/v1/booth/answers/sfx:<id> through the booth's own client
 * (booth/), with `played` from x-pf-content-sha256 (verify C4).
 */
import type { SoundDesignApplyAnswer, SoundDesignApplyBody, SoundDesignPlanView, SoundDesignSoundsView } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const proj = (id: string) => `/projects/${encodeURIComponent(id)}`;
export const soundDesignApi = {
  sounds: () => call<SoundDesignSoundsView>('/sound-design/sounds'),
  plan: (projectId: string, sequenceId?: string) => call<SoundDesignPlanView>(`${proj(projectId)}/sound-suggestions${sequenceId ? `?sequenceId=${encodeURIComponent(sequenceId)}` : ''}`),
  /** ONE undoable step; 409 stale_revision when the project moved since the plan */
  apply: (projectId: string, body: SoundDesignApplyBody) => call<SoundDesignApplyAnswer>(`${proj(projectId)}/sound-suggestions/apply`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
};
