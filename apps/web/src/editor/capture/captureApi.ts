/**
 * REST calls of «הקלטה» (wave 8 capture; apps/server/src/recordings/contract.ts RECORDING_ROUTES, documented in openapi.ts). Kept apart
 * from apps/web/src/api.ts. Until W1 builds the runtime every call answers 501 recording_not_built (ApiFailure). Complete (lead).
 */
import type { RecordingAliveAnswer, RecordingAliveBody, RecordingCreateAnswer, RecordingCreateBody, RecordingDiscardAnswer, RecordingFinishAnswer, RecordingFinishBody, RecordingPartAnswer } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import type { RecordingApiPort } from './capture.contract.ts';

async function call<R>(path: string, init?: RequestInit): Promise<R> {
  const r = await fetch(`/api/v1${path}`, { credentials: 'same-origin', ...init });
  const data = r.headers.get('content-type')?.includes('json') ? await r.json() : undefined;
  if (!r.ok) throw new ApiFailure(r.status, data?.error?.code ?? 'http_error', data?.error?.message ?? `HTTP ${r.status}`, data?.error?.details, data?.error?.hint);
  return data as R;
}
const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const rec = (id: string) => `/recordings/${encodeURIComponent(id)}`;
export const captureApi: RecordingApiPort = {
  create: (projectId: string, body: RecordingCreateBody) => call<RecordingCreateAnswer>(`/projects/${encodeURIComponent(projectId)}/recordings`, json(body)),
  part: (recordingId: string, seq: number, bytes: Blob | Uint8Array) => call<RecordingPartAnswer>(`${rec(recordingId)}/parts/${seq}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream' }, body: bytes as BodyInit }),
  alive: (recordingId: string, body?: RecordingAliveBody) => call<RecordingAliveAnswer>(`${rec(recordingId)}/alive`, body && Object.keys(body).length ? json(body) : { method: 'POST' }),
  finish: (recordingId: string, body: RecordingFinishBody) => call<RecordingFinishAnswer>(`${rec(recordingId)}/finish`, json(body)),
  discard: (recordingId: string) => call<RecordingDiscardAnswer>(rec(recordingId), { method: 'DELETE' }),
};
