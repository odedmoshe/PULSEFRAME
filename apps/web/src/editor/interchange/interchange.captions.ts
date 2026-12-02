/**
 * The separate captions file of «ייצוא לתוכנת עריכה אחרת» (wave 8 interchange): the EXISTING captions export (GET /projects/:id/captions,
 * apps/server/src/http.ts exportCaptions), asked for as SRT for the same sequence and linked format as the timeline file, then saved as a
 * Blob. Nothing new on the server; kept here so api.ts stays untouched.
 */
import { ApiFailure } from '../../api.ts';

export function captionsUrl(projectId: string, sequenceId: string | null, mainSequenceId: string, variantId: string | null): string {
  const qs = new URLSearchParams({ format: 'srt' });
  if (sequenceId && sequenceId !== mainSequenceId) qs.set('sequence', sequenceId);
  if (variantId) qs.set('variant', variantId);
  return `/api/v1/projects/${encodeURIComponent(projectId)}/captions?${qs.toString()}`;
}
export async function fetchCaptionsSrt(url: string): Promise<string> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) {
    const data = r.headers.get('content-type')?.includes('json') ? await r.json().catch(() => undefined) : undefined;
    throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  }
  return r.text();
}
