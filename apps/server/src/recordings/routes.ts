/**
 * The recording routes (wave 8 `capture`; contract.ts RECORDING_ROUTES). LEAD PRE-PASS: every route registered with its checks in
 * order — scope (edit) → the project (governance: assertMayAct edit, assertUnrestricted) or the recording job (assertMayHandleRecording,
 * C5a) → the body (core schemas; seq a whole number; a part's declared length ≤ partMaxBytes) — then the runtime, which answers 501
 * recording_not_built until W1 builds it. W1 owns this file after the pre-pass and keeps the checks. No owner-only route: any credential
 * that may edit records into a project it may edit (open by default); starting the browser's capture needs a person anyway (C11).
 */
import { Readable } from 'node:stream';
import type { Context } from 'hono';
import { z } from 'zod';
import { RECORDING_LIMITS, RecordingAliveBodySchema, RecordingCreateBodySchema, RecordingFinishBodySchema } from '@pulseframe/core';
import { declaredLength } from '../importRoutes.ts';
import { ApiError } from '../store.ts';
import { assertMayHandleRecording, notBuiltRecordingsRuntime, recordingError, type RecordingsApp, type RecordingsEnv, type RecordingsRouteDeps } from './contract.ts';

const parse = async <S extends z.ZodType>(c: Context<RecordingsEnv>, schema: S): Promise<z.infer<S>> => {
  let raw: unknown = {};
  try { const t = await c.req.text(); raw = t ? JSON.parse(t) : {}; } catch { throw new ApiError(400, 'invalid_request', 'the body is not JSON'); }
  const r = schema.safeParse(raw);
  if (!r.success) throw new ApiError(400, 'invalid_request', z.prettifyError(r.error), { issues: r.error.issues });
  return r.data;
};

export function registerRecordingRoutes(app: RecordingsApp, deps: RecordingsRouteDeps): void {
  const { store, gov, need } = deps;
  const rt = deps.runtime ?? notBuiltRecordingsRuntime;
  /** The recording job of :rid, checked for this principal (C5a). */
  const take = (c: Context<RecordingsEnv>) => {
    const p = need(c, 'edit');
    const job = store.getJob(c.req.param('rid')!);
    assertMayHandleRecording(gov, p, job);
    return { p, job };
  };

  app.post('/api/v1/projects/:id/recordings', async (c) => {
    const p = need(c, 'edit');
    const projectId = c.req.param('id');
    store.getProject(projectId);
    gov.assertMayAct(p, projectId, 'edit');
    gov.assertUnrestricted(p, 'record into the project');
    const b = await parse(c, RecordingCreateBodySchema);
    if ((b.kind === 'voice') !== (b.pcm !== undefined)) throw new ApiError(400, 'invalid_request', 'a voice recording names its PCM (pcm: { sampleRate, channels: 1 }), and only a voice recording does');
    if (b.kind === 'voice' && b.rate !== undefined) throw new ApiError(400, 'invalid_request', 'a voice recording has no picture rate');
    return c.json(rt.create(p, projectId, b), 201);
  });
  app.put('/api/v1/recordings/:rid/parts/:seq', async (c) => {
    const { p, job } = take(c);
    const raw = c.req.param('seq');
    if (!/^\d{1,9}$/.test(raw)) throw new ApiError(400, 'invalid_request', 'seq is a whole number from 0');
    const declared = declaredLength(c.req.header('content-length'));
    if (declared !== null && declared > RECORDING_LIMITS.partMaxBytes) throw recordingError('partTooLarge', { maxBytes: RECORDING_LIMITS.partMaxBytes }, RECORDING_LIMITS.partMaxBytes);
    if (!c.req.raw.body) throw new ApiError(400, 'empty_upload', 'request has no body');
    return c.json(await rt.putPart(p, job, { seq: Number(raw), body: Readable.fromWeb(c.req.raw.body as never), declaredBytes: declared, signal: c.req.raw.signal }));
  });
  app.post('/api/v1/recordings/:rid/alive', async (c) => { const { p, job } = take(c); const b = await parse(c, RecordingAliveBodySchema); return c.json(rt.alive(p, job, b)); });
  app.post('/api/v1/recordings/:rid/finish', async (c) => {
    const { p, job } = take(c);
    const b = await parse(c, RecordingFinishBodySchema);
    return c.json(await rt.finish(p, job, b));
  });
  app.delete('/api/v1/recordings/:rid', (c) => { const { p, job } = take(c); return c.json(rt.discard(p, job)); });
}
