/**
 * REST calls of «מיומנויות» (wave 8 skills; apps/server/src/skills/contract.ts SKILLS_ROUTES, documented in openapi.ts). Kept apart
 * from apps/web/src/api.ts. Until W2 builds the runtime every call answers 501 skills_not_built (ApiFailure). No import/export here:
 * the interface for files is cut (REST and MCP keep them).
 */
import type { SkillDeleteAnswer, SkillFull, SkillListAnswer, SkillRunAnswer, SkillRunBody, SkillSaveAnswer, SkillSaveBody } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const send = (method: string, body?: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const skill = (id: string) => `/skills/${encodeURIComponent(id)}`;
export const skillsApi = {
  list: (full = false) => call<SkillListAnswer>(`/skills${full ? '?full=1' : ''}`),
  get: (skillId: string) => call<SkillFull>(skill(skillId)),
  /** derived on the server from the owner's edits of the clip (edits 'owner'); the ticked part keys */
  save: (body: SkillSaveBody) => call<SkillSaveAnswer>('/skills', send('POST', body)),
  remove: (skillId: string) => call<SkillDeleteAnswer>(skill(skillId), { method: 'DELETE' }),
  /** one apply_lesson transaction (label "Skill <id>"); 409 stale_revision → plan again */
  run: (projectId: string, skillId: string, body: SkillRunBody) => call<SkillRunAnswer>(`/projects/${encodeURIComponent(projectId)}/skills/${encodeURIComponent(skillId)}/run`, send('POST', body)),
};
