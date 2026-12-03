/**
 * «הקלטה» — recording the screen, the camera and the microphone straight into the editor, and voice-over against the playing film
 * (wave 8 `capture`; capture-plan.md as corrected by capture-verify.md C1–C12 — the verifier wins — and the lead's decisions of
 * 2026-12-02 in .artifacts/wave8/decisions.md). LEAD-OWNED and frozen after the pre-pass: limits, the disk estimate (C1, complete),
 * the public op's argument schema and every refusal, the recording routes' refusals and wire types, the job's stage record.
 * The record on the asset is captureRecord.ts. W1 builds capturePlace.ts, the op body (captureOps.ts) and the server
 * (apps/server/src/recordings); W2 the browser engines (apps/web/src/editor/capture/*.engine.ts, uploader.ts); W3 the interface and the proof.
 *
 * Version 1 = browser capture: getDisplayMedia / getUserMedia + MediaRecorder for pictures, the story recorder engine for the voice;
 * chunks go to a durable `recording` job while the take runs (C5, C6). Cut (lead): pause, the latency measurement, «שקט יותר», the agent
 * request_recording tool, cursor log, teleprompter, region capture, the native helper.
 *
 * Open mode (lead): any credential that may edit may place takes (place_recording, also an MCP tool by registration); nobody but a
 * person can START a recording, because the browser asks for the screen every time and for camera/microphone once per origin (C11).
 * An agent that posts bytes to the recording routes gets the same import as any upload, recorded with its actor. No new gate.
 */
import { z } from 'zod';
import { OpError, type OpErrorCode } from './ops.ts';
import { RationalTimeSchema } from './schema.ts';
import { RECORDING_KINDS, RECORDING_MIME_RE, RECORDING_SESSION_RE, RECORDING_SURFACES, type RecordingKind, type RecordingRecord } from './captureRecord.ts';
import type { ImportJobView, ImportRoom } from './importView.ts';

export * from './captureRecord.ts';

/** The job type of a take while it is being recorded (apps/server/src/recordings). Its import is an ordinary 'import' job. */
export const RECORDING_JOB_TYPE = 'recording' as const;
/** The public op that places the takes of one session (captureOps.ts). */
export const CAPTURE_OP = 'place_recording' as const;
/**
 * The conform recipe of a screen or camera take (C2, lead decision): the conform-1 filter chain at `-preset veryfast -crf 15`. A
 * recipe name of its own so the import queue's reuse (keyed by recipe, not by target rate) never hands back a copy made at another rate.
 */
export const RECORDING_CONFORM_RECIPE = 'conform-rec-1' as const;
/** The layouts place_recording applies to one screen and one camera (layouts.ts ids carry the 'layout.' prefix: verify C8d was wrong there, layouts.ts:58). Hebrew UI: bottom-left; English: bottom-right. */
export const CAPTURE_LAYOUTS = ['layout.pip-bottom-left', 'layout.pip-bottom-right'] as const;
export type CaptureLayout = (typeof CAPTURE_LAYOUTS)[number];
/** The panel's picture rates for the SCREEN (the camera keeps the nearest standard rate to its measured one, C2c). */
export const CAPTURE_SCREEN_RATES = [{ num: 30, den: 1 }, { num: 60, den: 1 }] as const;

export const RECORDING_LIMITS = {
  /** one PUT …/parts/:seq body at most (a ~2 s slice is 2–3 MB) */
  partMaxBytes: 32 * 1024 ** 2,
  /** MediaRecorder.start(timesliceMs) */
  timesliceMs: 2000,
  /** a recording job with no part and no heartbeat for this long is finished as interrupted (C7; the proof passes its own, 3 s) */
  idleMs: 5 * 60_000,
  /** the page's heartbeat (background tabs get about one timer a minute) */
  heartbeatMs: 30_000,
  /** free space and the storage ceiling are checked again after this many bytes (C5e, as sources/job.ts) */
  roomCheckEveryBytes: 64 * 1024 ** 2,
  /** unsent bytes held in the page: a warning line at warn; the take stops and is kept at stop (a tab-crash guard, not a policy) */
  backlogWarnBytes: 128 * 1024 ** 2,
  backlogStopBytes: 1024 ** 3,
  /** at most three takes in one session: screen, camera, voice */
  maxTakes: 3,
  /** the voice part file starts with a RIFF/WAVE header of this many bytes, patched at finish/recovery (C6) */
  wavHeaderBytes: 44,
  /** C1: the conform of a take is estimated at this many times the take's bytes (an ESTIMATE, labelled so) */
  conformFactor: 2.5,
  /** the bitrates the engine asks for (bits per second); they size the "minutes that fit" estimate */
  bitsPerSecond: { screen30: 8_000_000, screen60: 12_000_000, camera: 4_000_000, voice48k: 768_000 },
  /** a voice part is raw 16-bit little-endian mono PCM (block size: the worklet's 2048-sample blocks) */
  voiceBitsPerSample: 16,
} as const;

/**
 * C1 (complete): what the recording branch asks free for the conform of a take of `takeBytes` — an estimate, not the 0.6 bit/pixel
 * figure of importQueue.ts conformNeedBytes (which refuses every 40-minute 1080p take on an 11 GB laptop disk).
 */
export function recordingConformNeedBytes(takeBytes: number): number {
  if (!Number.isFinite(takeBytes) || takeBytes < 0) throw new RangeError(`recordingConformNeedBytes: ${takeBytes} is not a byte count`);
  return Math.ceil(takeBytes * RECORDING_LIMITS.conformFactor);
}
/**
 * C1 (complete): whole minutes of recording at `bitsPerSecond` (the sum over the session's takes) that fit in `room`: the take itself
 * (adopted, no second copy, C6) plus its conform estimate, within free disk less the reserve and within the storage ceiling. null when
 * neither is measurable here. Shown before «התחלה» as an estimate; it never blocks a start (warn and continue).
 */
export function recordingMinutesThatFit(room: Pick<ImportRoom, 'freeDiskBytes' | 'reserveBytes' | 'ceilingRoomBytes'>, bitsPerSecond: number): number | null {
  if (!(bitsPerSecond > 0)) throw new RangeError(`recordingMinutesThatFit: ${bitsPerSecond} is not a bitrate`);
  const disk = room.freeDiskBytes === null ? null : room.freeDiskBytes - room.reserveBytes;
  const avail = disk === null ? room.ceilingRoomBytes : room.ceilingRoomBytes === null ? disk : Math.min(disk, room.ceilingRoomBytes);
  if (avail === null) return null;
  const perMinute = (bitsPerSecond / 8) * 60 * (1 + RECORDING_LIMITS.conformFactor);
  return Math.max(0, Math.floor(avail / perMinute));
}

// ------------------------------------------------------------------------------------------------------------------ the op
const Id = z.string().min(1).max(64);
/** The lanes place_recording can make. */
export const CAPTURE_LANES = ['screen', 'camera', 'voice', 'computerSound', 'cameraSound'] as const;
export type CaptureLane = (typeof CAPTURE_LANES)[number];
/** Default lane names (Hebrew when the caller gives none; the English set is what the editor passes in English). */
export const CAPTURE_LANE_NAMES: Readonly<Record<'he' | 'en', Readonly<Record<CaptureLane, string>>>> = {
  he: { screen: 'מסך', camera: 'מצלמה', voice: 'קול', computerSound: 'קול המחשב', cameraSound: 'קול המצלמה' },
  en: { screen: 'Screen', camera: 'Camera', voice: 'Voice', computerSound: 'Computer sound', cameraSound: 'Camera sound' },
};
const LaneName = z.string().min(1).max(128).optional();
export const CAPTURE_ROLES = RECORDING_KINDS;
export type CaptureRole = RecordingKind;
export const PlaceRecordingTakeSchema = z
  .object({
    assetId: Id,
    role: z.enum(CAPTURE_ROLES),
    /** frame-aligned timeline start (assertAligned, as add_clip) */
    start: RationalTimeSchema,
    /** exact, any timescale, inside the asset (default 0) */
    sourceIn: RationalTimeSchema.optional(),
    /** frame-aligned; default the rest of the source after sourceIn, floored to whole frames */
    duration: RationalTimeSchema.optional(),
  })
  .strict();
export const PlaceRecordingArgsSchema = z
  .object({
    /** left out = the main sequence */
    sequenceId: Id.optional(),
    takes: z.array(PlaceRecordingTakeSchema).min(1).max(RECORDING_LIMITS.maxTakes),
    /** only with exactly one screen and one camera: the camera lane becomes the window (apply_layout's own body) */
    layoutId: z.enum(CAPTURE_LAYOUTS).optional(),
    /** the new lanes' names (the editor passes its interface language's; left out = CAPTURE_LANE_NAMES.he) */
    laneNames: z.object({ screen: LaneName, camera: LaneName, voice: LaneName, computerSound: LaneName, cameraSound: LaneName }).strict().optional(),
  })
  .strict();
export type PlaceRecordingArgs = z.infer<typeof PlaceRecordingArgsSchema>;
export type PlaceRecordingTake = z.infer<typeof PlaceRecordingTakeSchema>;
/** What place_recording returns (output): the lanes it made and the clip of each take, by role. */
export interface PlaceRecordingOutput {
  trackIds: Partial<Record<CaptureLane, string>>;
  clipIds: Partial<Record<CaptureRole, string>>;
}

// ------------------------------------------------------------------------------------------------------------------ refusals
/** One refusal: an existing OpError code, the reason (details.reason, the i18n key), English with the next step. Hebrew: i18n capture.ts HE_CAPTURE. */
export interface CaptureRefusalRow<A extends unknown[]> { code: OpErrorCode; reason: string; message: (...a: A) => string; hint: string }
const refusal = <A extends unknown[]>(code: OpErrorCode, reason: string, message: (...a: A) => string, hint: string): CaptureRefusalRow<A> => ({ code, reason, message, hint });
/** Every refusal of place_recording (fixed English; packages/evals/src/capture-wording.test.ts keeps the Hebrew in step). A step's own refusal passes through in its own words with details.step. */
export const CAPTURE_REFUSALS = {
  notBuilt: refusal('unknown_op', 'capture_not_built', () => 'place_recording: placing recordings is not built in this build yet', 'Nothing was changed. The recorded files are in the media drawer; place them with add_clip.'),
  duplicateRole: refusal('invalid_args', 'recording_duplicate_role', (role: string) => `the role ${role} is listed twice (screen, camera or voice)`, 'Give each role once: one screen, one camera, one voice.'),
  roleMismatch: refusal('incompatible', 'recording_role_mismatch', (assetId: string, role: string) => `the file ${assetId} does not fit the role ${role}: screen and camera need a picture, voice needs sound`, 'Choose a video file for screen or camera and a sound file for voice.'),
  layoutNeedsPair: refusal('invalid_args', 'recording_layout_needs_pair', () => 'picture-in-picture needs exactly one screen and one camera', 'Leave layoutId out, or place one screen and one camera together.'),
} as const;
export type CaptureRefusalKey = keyof typeof CAPTURE_REFUSALS;
export function captureRefusal<K extends CaptureRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof CAPTURE_REFUSALS)[K]['message']>): OpError {
  const r = CAPTURE_REFUSALS[key] as CaptureRefusalRow<unknown[]>;
  return new OpError(r.code, r.message(...values), { reason: r.reason, ...details }, r.hint);
}

/**
 * The recording routes' refusals (apps/server/src/recordings/routes.ts; C5). Fixed English with the next step; Hebrew in i18n capture.ts.
 * A full disk and the upload cap END the take and keep what arrived: the 507/413 answers say so, and the page shows the reason on the bar.
 */
export const RECORDING_API = {
  notBuilt: { status: 501, code: 'recording_not_built', message: () => 'recording into the editor is not built in this build yet', hint: 'Nothing was recorded. Record in another program and import the file.' },
  notARecording: { status: 409, code: 'not_a_recording', message: (jobId: string) => `job ${jobId} is not a recording`, hint: 'Use the recording id that POST …/recordings returned.' },
  notYours: { status: 403, code: 'not_your_recording', message: () => 'this recording was started by another credential', hint: 'Only the credential that started a recording (or the owner) sends its parts, finishes or discards it.' },
  closed: { status: 409, code: 'recording_closed', message: (status: string) => `the recording is already ${status}`, hint: 'Start a new recording; what arrived before it closed was kept.' },
  outOfOrder: { status: 409, code: 'part_out_of_order', message: (expected: number) => `parts arrive in order; the next one expected is ${expected}`, hint: 'Send the parts one at a time, in order, starting from the expected one.' },
  busy: { status: 409, code: 'part_busy', message: () => 'another part of this recording is still being written', hint: 'Wait for the answer to the part in flight, then send again.' },
  resendDiffers: { status: 409, code: 'part_resend_differs', message: (seq: number) => `part ${seq} was already written with other bytes`, hint: 'Send the next part; a part is written once.' },
  partTooLarge: { status: 413, code: 'part_too_large', message: (max: number) => `a part is at most ${max} bytes`, hint: 'Send shorter slices (the page records 2-second slices).' },
  capReached: { status: 413, code: 'recording_cap_reached', message: (max: number) => `the recording reached this server's upload limit of ${max} bytes; what was recorded up to here is kept`, hint: 'The take was finished and is being imported. Record the rest as a new take, or raise PF_MAX_UPLOAD_BYTES.' },
  diskFull: { status: 507, code: 'disk_full', message: () => 'the disk is full; what was recorded up to here is kept', hint: 'The take was finished and is being imported. Free space on the disk before recording again.' },
  /** additive (lead, after W2): a take finished with no part at all — nothing is imported */
  empty: { status: 400, code: 'recording_empty', message: () => 'the recording holds no sound or picture; nothing was imported', hint: 'Check that the microphone, screen or camera was picked and delivering, then record again.' },
  /** finish named parts but the server holds NONE (with ≥ 1 part held a mismatch is not refused: the take is kept as interrupted, `missing`) */
  partsMissing: { status: 409, code: 'recording_parts_missing', message: (sent: number) => `the page sent ${sent} parts but none reached the server; nothing was kept`, hint: 'Record the take again.' },
} as const;
export type RecordingApiKey = keyof typeof RECORDING_API;

/** The pure helpers say this until W1 builds them; the routes answer 501 recording_not_built. */
export class CaptureNotBuilt extends Error {
  constructor(what: string) { super(`${what}: recording into the editor is not built in this build yet`); this.name = 'CaptureNotBuilt'; }
}

// ------------------------------------------------------------------------------------------------------------------ wire types
/** POST /api/v1/projects/:id/recordings (edit) — opens one take: a durable `recording` job and its part file in the data dir's tmp/. */
export const RecordingCreateBodySchema = z
  .object({
    kind: z.enum(RECORDING_KINDS),
    session: z.string().regex(RECORDING_SESSION_RE),
    /** the recorder's type; 'audio/wav' for the voice (its parts are raw PCM, C6) */
    mime: z.string().min(1).max(80).regex(RECORDING_MIME_RE),
    /** screen: the panel's 30/1 or 60/1; camera: what it asked (the conform keeps its measured rate's nearest standard, C2c); voice: none */
    rate: z.object({ num: z.number().int().positive(), den: z.number().int().positive() }).strict().optional(),
    /** the file name the asset gets (no device label), e.g. «הקלטת מסך 2026-12-02 14.32.mkv»; cleaned like every upload name */
    name: z.string().min(1).max(256),
    /** voice only: the PCM the parts carry (the server writes the 44-byte header for it) */
    pcm: z.object({ sampleRate: z.number().int().min(8000).max(384_000), channels: z.literal(1) }).strict().optional(),
  })
  .strict();
export type RecordingCreateBody = z.infer<typeof RecordingCreateBodySchema>;
export interface RecordingCreateAnswer { recordingId: string; parts: 0; partBytes: number }
/**
 * PUT /api/v1/recordings/:rid/parts/:seq (edit; body = the part's bytes, ≤ partMaxBytes). seq is the next one (from 0); a resend of the
 * last written seq with the same sha256 answers 200 and writes nothing. `stopped` is set when this part ended the take (the upload cap,
 * C5d): the page stops its recorders and finishes.
 */
export interface RecordingPartAnswer { recordingId: string; seq: number; parts: number; partBytes: number; resent?: true; stopped?: { code: 'recording_cap_reached'; maxBytes: number } }
/** POST /api/v1/recordings/:rid/alive (edit; body RecordingAliveBody, may be empty) — the heartbeat (every heartbeatMs) */
export interface RecordingAliveAnswer { recordingId: string; idleMs: number }
/**
 * The heartbeat's body (lead, after W1; all optional, an empty body is fine): the take's measured startOffsetUs as the page knows it so
 * far. The server keeps the last one, so a take finished by the idle limit, a restart or the server's own stop keeps its offset.
 */
export const RecordingAliveBodySchema = z.object({ startOffsetUs: z.number().int().min(0).max(60_000_000).optional() }).strict();
export type RecordingAliveBody = z.infer<typeof RecordingAliveBodySchema>;
/** POST /api/v1/recordings/:rid/finish (edit) — what the page measured; the server checks parts/bytes against what it holds. */
export const RecordingFinishBodySchema = z
  .object({
    parts: z.number().int().min(0),
    bytes: z.number().int().min(0),
    /** recorded wall time of the take as the page measured it (progress and the conform timeout only; never timeline time, C2) */
    activeMs: z.number().int().min(0).max(24 * 3600_000),
    startOffsetUs: z.number().int().min(0).max(60_000_000),
    surface: z.enum(RECORDING_SURFACES).optional(),
    computerSound: z.boolean().optional(),
    /** voice-over only (C10): the record's voiceOver as captureClock + voiceOverPlacement computed it */
    voiceOver: z.object({ anchor: RationalTimeSchema, sampleRate: z.number().int().positive().max(384_000), latencySamples: z.number().int().min(0).max(96_000), latencySource: z.enum(['stated']) }).strict().optional(),
    /** the page itself ended the take early (track ended, backlog stop, page hiding): kept, marked interrupted */
    interrupted: z.literal(true).optional(),
  })
  .strict();
export type RecordingFinishBody = z.infer<typeof RecordingFinishBodySchema>;
export interface RecordingFinishAnswer { recordingId: string; importJob: ImportJobView; interrupted?: true; missing?: { sent: number; held: number } }
/** DELETE /api/v1/recordings/:rid (edit; also POST /jobs/:id/cancel) — the part file removed, the job canceled; nothing is imported. */
export interface RecordingDiscardAnswer { recordingId: string; status: 'canceled' | 'already-finished' }

/**
 * The recording job's input and stage (one JSON in the job row, written BEFORE each step it names, as sources/job.ts; C5f, C6, C7):
 * 'recording' while parts arrive → 'adopting' once the part's sha256 is known and written here → 'imported' with importJobId once the
 * import job exists. Recovery: 'recording' stays running (the page's queue retries) until idleMs passes without a part or heartbeat;
 * 'adopting' with the blob present creates the import job; 'imported' waits for that job instead of importing twice.
 */
export interface RecordingJobInput {
  kind: RecordingKind; session: string; mime: string; name: string;
  rate?: { num: number; den: number };
  pcm?: { sampleRate: number; channels: 1 };
  stage: 'recording' | 'adopting' | 'imported';
  parts: number; partBytes: number;
  /** of the last written part, for the idempotent resend (C5c) */
  lastSeq: number | null; lastSha256: string | null;
  /** ms since the epoch of the last part or heartbeat (the idle limit) */
  lastSeenAt: number;
  /** the last startOffsetUs the page sent in a heartbeat (as the page measured it); used when no finish brings one */
  lastStartOffsetUs?: number;
  /** stage 'adopting' and after: sha256:<hex> of the whole part file (WAV header patched first for the voice) */
  adoptHash?: string;
  importJobId?: string;
  /** set by finish (from the body) or by the idle limit / recovery */
  finish?: { activeMs: number | null; startOffsetUs: number; surface?: RecordingRecord['surface']; computerSound?: boolean; voiceOver?: RecordingRecord['voiceOver']; interrupted?: true; reason?: 'idle' | 'disk_full' | 'recording_cap_reached' | 'parts_missing' | 'page' };
}
/** The recording job's output when it succeeded. */
export interface RecordingJobOutput { importJobId: string; interrupted?: true }
/**
 * What the import job of a screen/camera take adds to its output (C2, lead decision): whether every video packet lay within half a
 * frame of one constant grid at the target rate with one packet per slot — a READING recorded per take so the laptop wave decides
 * whether the exact remux path is worth building (it is not built in version 1). null when it could not be read.
 */
export interface RecordingConformReading { gridFit: boolean | null; rate: { num: number; den: number }; packets: number | null; recipe: typeof RECORDING_CONFORM_RECIPE }
