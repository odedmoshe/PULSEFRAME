/**
 * «הקלטה» — the recording routes' server contract (wave 8 `capture`; plan §3.4 as corrected by verify C1, C2, C5, C6, C7; core
 * captureContract.ts). LEAD-OWNED and frozen after the pre-pass: the route list, the runtime interface W1 builds, the not-built runtime,
 * the error helper and the per-job check (assertMayHandleRecording, complete).
 *
 * Routes on the main listener only, authenticated like imports (ADR-0002):
 *   POST   /api/v1/projects/:id/recordings          edit; assertMayAct + assertUnrestricted → 201 RecordingCreateAnswer
 *   PUT    /api/v1/recordings/:rid/parts/:seq       edit; assertMayHandleRecording → 200 RecordingPartAnswer (body: the part's bytes)
 *   POST   /api/v1/recordings/:rid/alive            edit; assertMayHandleRecording → 200 RecordingAliveAnswer
 *   POST   /api/v1/recordings/:rid/finish           edit; assertMayHandleRecording → 200 RecordingFinishAnswer
 *   DELETE /api/v1/recordings/:rid                  edit; assertMayHandleRecording → 200 RecordingDiscardAnswer
 * The generic POST /jobs/:id/cancel and MCP cancel_job dispatch a `recording` job to runtime.cancel (C5g; http.ts and mcp.ts lines).
 *
 * What W1 builds behind RecordingsRuntime (recordings/runtime.ts + job.ts; verify C5–C7, plan §3.4):
 *  - create: a durable job of type RECORDING_JOB_TYPE, status running, input RecordingJobInput stage 'recording'; the part file
 *    `<tmp>/rec_<jobId>.part` (0600); a voice part file starts with a 44-byte RIFF/WAVE placeholder for body.pcm.
 *  - putPart: ONE writer per recording (a per-rid lock; a second PUT while one streams → part_busy); seq must be the next
 *    (part_out_of_order { expected }); a resend of the last seq with the same sha256 → 200 resent, nothing written; other bytes →
 *    part_resend_differs; ≤ partMaxBytes (part_too_large); cumulative bytes against uploadCapFor(cfg) (guarded mode 2 GiB): at the cap
 *    the take is FINISHED and kept (answer `stopped`, then 413 recording_cap_reached for later parts); free space and the storage
 *    ceiling every roomCheckEveryBytes (as sources/job.ts) — a full disk finishes the take as interrupted with what arrived (507
 *    disk_full, RECORDING_API.diskFull); fsync after each part; the job row's partBytes/lastSha256/lastSeenAt updated.
 *  - alive: lastSeenAt; finish: parts/bytes checked (a mismatch keeps the take as interrupted, `missing`), then ADOPT (C6): hash the part
 *    in place (voice: patch the RIFF sizes with pwrite at offset 0, truncate to an even byte count first), write adoptHash to the stage,
 *    then imports.adopt(...) creates the blob by rename and the import job in one synchronous step; stage 'imported' + importJobId;
 *    the recording job succeeds with RecordingJobOutput.
 *  - discard / cancel: part removed, job canceled; nothing imported.
 *  - recover (C7): 'recording' jobs stay running and the idle limit is re-armed; one with no part or heartbeat for idleMs is finished
 *    as interrupted (with ≥ 1 part) or canceled (none); 'adopting' with the blob present → the import job is created; 'imported' waits
 *    for its import job. Orphan rec_*.part files of finished jobs are removed by importQueue.recover() (third pattern, C5f).
 *  - the import queue's `recording` branch (importQueue.ts / ingest.ts, W1): screen/camera are ALWAYS conformed with
 *    RECORDING_CONFORM_RECIPE to the record's rate (screen) or the nearest standard rate to the measured one (camera, C2c); the conform
 *    need is recordingConformNeedBytes(take bytes) (C1); durationSeconds = max(probe, activeMs/1000) for progress and the timeout only;
 *    a RecordingConformReading (gridFit) in the import job's output; provenanceOf adds upload.recording. The voice WAV goes as-is.
 */
import type { Context, Hono } from 'hono';
import { RECORDING_API, RECORDING_JOB_TYPE, type RecordingAliveAnswer, type RecordingAliveBody, type RecordingApiKey, type RecordingCreateAnswer, type RecordingCreateBody, type RecordingDiscardAnswer, type RecordingFinishAnswer, type RecordingFinishBody, type RecordingPartAnswer } from '@pulseframe/core';
import type { Readable } from 'node:stream';
import type { Principal, Scope } from '../auth.ts';
import type { Config } from '../config.ts';
import type { Governance } from '../governance.ts';
import type { ImportQueue } from '../importContracts.ts';
import { actsAsOwner, ownerKeeps } from '../autonomy.ts';
import { ApiError, type JobRow, type Store } from '../store.ts';

const P = '/api/v1/projects/:id';
/** Every route of this track (openapi.ts documents each; peopleSurfaces.ts classifies each). */
export const RECORDING_ROUTES = [
  `POST ${P}/recordings`,
  'PUT /api/v1/recordings/:rid/parts/:seq',
  'POST /api/v1/recordings/:rid/alive',
  'POST /api/v1/recordings/:rid/finish',
  'DELETE /api/v1/recordings/:rid',
] as const;

/** What W1's runtime is built from (index.ts). */
export interface RecordingsDeps {
  cfg: Config; store: Store; gov: Governance; imports: ImportQueue | null;
  /** TEST and PROOF only (labelled): a shorter idle limit (the proof uses 3 s) and a free-space stand-in. Never from the environment. */
  test?: { idleMs?: number; freeBytes?: (dir: string) => number | null };
}
export interface PartRequest { seq: number; body: Readable; declaredBytes: number | null; signal?: AbortSignal }
/** W1 builds the real runtime (recordings/runtime.ts + recordings/job.ts). Every method gets a principal the route already checked. */
export interface RecordingsRuntime {
  create(p: Principal, projectId: string, body: RecordingCreateBody): RecordingCreateAnswer;
  putPart(p: Principal, job: JobRow, part: PartRequest): Promise<RecordingPartAnswer>;
  alive(p: Principal, job: JobRow, body?: RecordingAliveBody): RecordingAliveAnswer;
  finish(p: Principal, job: JobRow, body: RecordingFinishBody): Promise<RecordingFinishAnswer>;
  discard(p: Principal, job: JobRow): RecordingDiscardAnswer;
  /** POST /jobs/:jobId/cancel and MCP cancel_job for type 'recording' (after assertMayHandleRecording) */
  cancel(p: Principal, job: JobRow): { jobId: string; status: string; outcome: 'canceled' | 'already-finished' };
  /** restart recovery (index.ts, after imports.recover): open takes continue (C7); returns how many are open */
  recover(): number;
  /** the idle-limit timers let go (close) */
  stop(): void;
}

export type RecordingsEnv = { Variables: { principal: Principal } };
export type RecordingsApp = Hono<RecordingsEnv>;
/** What routes.ts gets from http.ts (one-line delegation; no builder edits http.ts). */
export interface RecordingsRouteDeps {
  store: Store; gov: Governance;
  need: (c: Context<RecordingsEnv>, scope: Scope) => Principal;
  /** absent = the not-built runtime */
  runtime?: RecordingsRuntime;
}

/** A recording route's error from the core RECORDING_API table. */
export function recordingError<K extends RecordingApiKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof RECORDING_API)[K]['message']>): ApiError {
  const r = RECORDING_API[key];
  return new ApiError(r.status, r.code, (r.message as (...a: unknown[]) => string)(...values), details, r.hint);
}

/**
 * Who may send parts to, heartbeat, finish, discard or cancel a recording (verify C5a; the import rule assertMayHandleImportJob):
 * a job of another type is 409 not_a_recording; the owner may handle any take; any other credential must be allowed to edit the
 * project (paused and project limits hold), must not be limited to tracks or a time range, and — unless open mode stamps it as acting
 * for the owner (A24, as imports) — handles only takes it started (403 not_your_recording).
 */
export function assertMayHandleRecording(gov: Pick<Governance, 'assertMayAct' | 'assertUnrestricted'>, p: Principal, job: JobRow): void {
  if (job.type !== RECORDING_JOB_TYPE) throw recordingError('notARecording', { jobId: job.id, type: job.type }, job.id);
  if (ownerKeeps(p)) return;
  gov.assertMayAct(p, job.projectId, 'edit');
  gov.assertUnrestricted(p, 'record into the project');
  if (actsAsOwner(p)) return;
  if (job.actor !== p.actor) throw recordingError('notYours', { jobId: job.id, startedBy: job.actor });
}

/** The runtime until W1 lands: every call answers 501 recording_not_built (after the route's checks). */
export const notBuiltRecordingsRuntime: RecordingsRuntime = {
  create: () => { throw recordingError('notBuilt', {}); },
  putPart: async () => { throw recordingError('notBuilt', {}); },
  alive: () => { throw recordingError('notBuilt', {}); },
  finish: async () => { throw recordingError('notBuilt', {}); },
  discard: () => { throw recordingError('notBuilt', {}); },
  cancel: () => { throw recordingError('notBuilt', {}); },
  recover: () => 0,
  stop: () => {},
};
