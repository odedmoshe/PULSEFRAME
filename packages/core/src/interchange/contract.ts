/**
 * «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» — timeline interchange (wave 8 `interchange`). LEAD-OWNED and frozen after the pre-pass:
 * the neutral form every reader produces and every writer reads, the limits, the note codes of the kept / approximated / dropped list,
 * the OTIO names we read and write, the internal op's argument schema, the wire types of the routes, and every refusal. Authority:
 * `.artifacts/wave8/decisions.md` «interchange» (2026-12-02) > `interchange-verify.md` (C1–C16) > `interchange-plan.md`.
 *
 * RULES THAT BIND EVERY BUILDER
 * - Own TypeScript, no dependency, no schema change. Formats in version 1: `.otio` export and import, FCP7 XML (`xmeml` v4) export
 *   with cuts, order, times, links, dissolves and markers only. CUT: EDL (and timecode/drop-frame with it), XML speed, audio levels and
 *   fades, the export-sheet tile, the title-marker tick box, the add-file button in the import dialog, `relativePath` matching, pinned
 *   upstream OTIO samples (hand-written fixtures instead).
 * - Import is the INTERNAL op `apply_timeline_import` (verify C7): the server reads the file with the pure core reader, plans the
 *   placements with the pure planner and commits ONE op with allowInternal. No public op, so neither assistant prompt digest moves.
 *   A client never sends snapped times: the route takes `{content, fileName, bindings, name}` only.
 * - OTIO time semantics (C1): a clip's length in its track is `source_range.duration`; a LinearTimeWarp only says how fast media is
 *   read inside it. Write `source_range = {start: sourceIn, duration: record duration}` plus `time_scalar`; read it the same way. The
 *   source span shown is duration × speed.
 * - Audio crossfades (C2) are written as the earlier clip at its base length plus an audio Transition.1 (SMPTE_Dissolve, in_offset 0,
 *   out_offset d) and read back as set_audio_crossfade semantics — never set_transition (picture only).
 * - Incoming transitions (C3): the cut stays where the file has it; our dissolve sits at the cut with frames = in_offset + out_offset
 *   (≤ 150), note `ix_transition_shifted`; a transition without handle is dropped alone (note), never the import.
 * - Numbers (C4): decimal text is read with JSON.parse's source text and our own decimal parser (exponent |e| ≤ 30, ≤ 40 digits); all
 *   arithmetic in BigInt; record edges are rounded to the PROJECT frame grid (half up, as T.nearestFrameIndex) and sourceIn to the
 *   clip's own rate grid when within 1/1000 frame, else to IX_FINE_TIMESCALE, BEFORE any RationalTime exists. So every IxTime of a
 *   read timeline fits RationalTimeSchema. Markers are snapped too; clip markers map through source_range to record time.
 * - Metadata (C5): `metadata.pulseframe` gives asset identity only (contentHash; never assetId). Times always come from the ranges.
 * - Untrusted text (C12): every name from a file goes through cleanIxName (complete, below); schema names are read with Object.hasOwn;
 *   nesting is checked by a string-aware scanner before JSON.parse (depth ≤ 64). A URL in a file is never fetched, a path never opened.
 * - Notes come back as JSON in the answer (C6), never in a header. Every format card says «לא נבדק עדיין» (static; C13).
 * - Open mode: an edit agent may plan, apply and export exactly like the owner; guarded mode is the normal edit/observe scopes (as
 *   shorts). Propose-mode credentials are refused the apply up front (a proposal cannot carry an internal step). No new gate.
 */
import { z } from 'zod';
import * as T from '@pulseframe/time';
import { OpError, type OpErrorCode } from '../ops.ts';
import { MARKER_COLORS, RateSchema, RationalTimeSchema } from '../schema.ts';
import { TRANSITION_IDS } from '../effects.ts';

export const INTERCHANGE_VERSION = 1 as const;
/** The internal op (verify C7). */
export const TIMELINE_IMPORT_OP = 'apply_timeline_import' as const;

// ------------------------------------------------------------------------------------------------------------------ formats
/** Export formats of version 1 (EDL cut, decisions 2026-12-02). Import: OTIO only. */
export const INTERCHANGE_FORMATS = ['otio', 'xmeml'] as const;
export type InterchangeFormat = (typeof INTERCHANGE_FORMATS)[number];
/** Per format: extension, media type, and whether the owner has reported opening such a file in another editor (static; C13, laptop rows I1/I2). */
export const INTERCHANGE_FORMAT_INFO: Readonly<Record<InterchangeFormat, { ext: string; mimeType: string; tried: false; import: boolean }>> = {
  otio: { ext: '.otio', mimeType: 'application/json', tried: false, import: true },
  xmeml: { ext: '.xml', mimeType: 'application/xml', tried: false, import: false },
};

// ------------------------------------------------------------------------------------------------------------------ limits
export const IX_LIMITS = {
  /** clips in one import, all tracks (decisions: 2,000 until the commit cost is measured) */ maxClips: 2000,
  /** JSON.stringify(IxTimeline) */ maxTimelineBytes: 1024 * 1024,
  /** a REST body (content included), checked before parsing → 413 */ maxBodyBytes: 8 * 1024 * 1024,
  /** the `content` an MCP tool takes (as import_captions caps its text) */ maxMcpContentBytes: 2 * 1024 * 1024,
  /** JSON nesting, counted by a string-aware scanner before JSON.parse */ maxDepth: 64,
  maxTracks: 64, maxMarkers: 2000, maxMedia: 2000,
  /** our TransitionSchema's frames */ maxTransitionFrames: 150,
  /** a speed ratio's terms (MediaClipSchema.speed) */ maxSpeedTerm: 8000,
  /** decimal text: digits and |exponent| (C4a) */ maxDecimalDigits: 40, maxExponent: 30,
  /** names: media basenames and clip names / track names / sequence name (code points, after cleanIxName) */ maxName: 256, maxTrackName: 128, maxSequenceName: 128, maxTimelineName: 200, maxFileName: 256,
} as const;
/**
 * The fine grid a sourceIn that is not on its clip's own rate grid is rounded to (C4a "else to the sample grid"): flicks, 1/705,600,000 s,
 * which holds the 48 kHz, 44.1 kHz, 24/25/30/50/60 fps grids exactly. The shift is stated (`ix_source_rounded`).
 */
export const IX_FINE_TIMESCALE = 705_600_000;

// ------------------------------------------------------------------------------------------------------------------ OTIO names
/** The OTIO_SCHEMA names the reader understands; anything else is the note `ix_unknown_schema` (read with Object.hasOwn, C12). */
export const OTIO_SCHEMAS = [
  'Timeline.1', 'Stack.1', 'Track.1', 'Clip.1', 'Clip.2', 'Gap.1', 'Transition.1', 'Marker.1', 'Marker.2',
  'LinearTimeWarp.1', 'FreezeFrame.1', 'ExternalReference.1', 'MissingReference.1', 'GeneratorReference.1', 'RationalTime.1', 'TimeRange.1',
] as const;
export type OtioSchemaName = (typeof OTIO_SCHEMAS)[number];
/** Our five marker colours ↔ OTIO Marker.2 colours (writer). */
export const OTIO_MARKER_COLOR_OUT: Readonly<Record<(typeof MARKER_COLORS)[number], string>> = { blue: 'BLUE', green: 'GREEN', yellow: 'YELLOW', red: 'RED', purple: 'PURPLE' };
/** OTIO colours read (nearest of ours; a labelled heuristic, note `ix_marker_color` for every colour not in OTIO_MARKER_COLOR_OUT). Unknown → blue. */
export const OTIO_MARKER_COLOR_IN: Readonly<Record<string, (typeof MARKER_COLORS)[number]>> = {
  BLUE: 'blue', GREEN: 'green', YELLOW: 'yellow', RED: 'red', PURPLE: 'purple',
  PINK: 'red', ORANGE: 'red', CYAN: 'blue', MAGENTA: 'purple', BLACK: 'blue', WHITE: 'yellow',
};
/** The label of the red marker an unbound clip leaves (document data; the planner is told the interface language). */
export const IX_MISSING_PREFIX = { he: 'חסר: ', en: 'Missing: ' } as const;
/** The OTIO transition_type we write for every transition (other types: approximated as a dissolve of the same length, note). */
export const OTIO_DISSOLVE = 'SMPTE_Dissolve' as const;

// ------------------------------------------------------------------------------------------------------------------ the neutral form
const IxTime = RationalTimeSchema;
const Speed = z.object({ num: z.number().int().min(1).max(IX_LIMITS.maxSpeedTerm), den: z.number().int().min(1).max(IX_LIMITS.maxSpeedTerm) }).strict();
/** One media reference of the file. `name` is cleanIxName(basename) — compared with asset names only; `url` is shown, never fetched or opened. */
export const IxMediaRefSchema = z.object({
  ref: z.string().regex(/^m\d{1,5}$/),
  name: z.string().max(IX_LIMITS.maxName),
  url: z.string().max(2048).optional(),
  /** the file's own available_range, on IX grids (C4a); absent for stills (C11) */
  availableStart: IxTime.optional(), availableDuration: IxTime.optional(), rate: RateSchema.optional(),
  /** from metadata.pulseframe.contentHash only (C5) */
  hash: z.string().regex(/^sha256:[0-9a-f]{64}$/).optional(),
}).strict();
export type IxMediaRef = z.infer<typeof IxMediaRefSchema>;
/**
 * A transition INTO a clip. On a video track: a picture transition (`dissolve`, or `other` with the file's / our type name, approximated
 * as a dissolve). On an audio track: an audio crossfade (C2; the writer emits SMPTE_Dissolve in 0 / out d, the planner reads it as
 * set_audio_crossfade semantics). Offsets are the file's, on the project frame grid.
 */
export const IxTransitionSchema = z.object({
  type: z.enum(['dissolve', 'other']),
  name: z.string().max(64).optional(),
  inOffset: IxTime, outOffset: IxTime,
}).strict();
export const IxClipSchema = z.object({
  kind: z.literal('clip'),
  name: z.string().max(IX_LIMITS.maxName),
  /** IxMediaRef.ref, or null (a clip with no usable reference) */
  media: z.string().nullable(),
  /** absolute record start and length on the timeline's grid (project frames), each edge rounded once from its exact sum (never accumulated) */
  at: IxTime, duration: IxTime,
  /** from the file's own start (availableStart already subtracted; C4a grids) */
  sourceIn: IxTime,
  /** source span = duration × speed (C1) */
  speed: Speed.optional(),
  reverse: z.literal(true).optional(), freeze: z.literal(true).optional(),
  enabled: z.boolean(),
  /** written from our clip gain (OTIO: metadata only); read only from our own metadata */
  gain: z.number().min(0).max(8).optional(),
  transitionIn: IxTransitionSchema.optional(),
  /** same key on a picture and a sound clip = a link (from metadata, or inferred on equal media and record range: a heuristic, note) */
  linkKey: z.string().max(40).optional(),
}).strict();
export type IxClip = z.infer<typeof IxClipSchema>;
export const IxItemSchema = z.discriminatedUnion('kind', [IxClipSchema]);
export type IxItem = z.infer<typeof IxItemSchema>;
export const IxTrackSchema = z.object({
  kind: z.enum(['video', 'audio']),
  name: z.string().max(IX_LIMITS.maxTrackName),
  /** OTIO Track `enabled: false` ↔ our hidden (video) / muted (audio) track (C11) */
  enabled: z.boolean(),
  items: z.array(IxItemSchema).max(IX_LIMITS.maxClips),
}).strict();
export type IxTrack = z.infer<typeof IxTrackSchema>;
export const IxMarkerSchema = z.object({ at: IxTime, label: z.string().max(200), color: z.enum(MARKER_COLORS) }).strict();
/**
 * The neutral timeline. `rate` is the FILE's rate (export: the project rate); `gridRate` the rate every record time is aligned to (the
 * project rate on both sides). Video tracks are listed bottom-most first (schema.ts layer order), then audio tracks in file order.
 * Positions are absolute, so gaps are not stored.
 */
export const IxTimelineSchema = z.object({
  name: z.string().max(IX_LIMITS.maxTimelineName),
  rate: RateSchema,
  gridRate: RateSchema,
  tracks: z.array(IxTrackSchema).max(IX_LIMITS.maxTracks),
  /** on the Timeline's Stack, in stack time (C11) */
  markers: z.array(IxMarkerSchema).max(IX_LIMITS.maxMarkers),
  media: z.array(IxMediaRefSchema).max(IX_LIMITS.maxMedia),
}).strict().superRefine((t, ctx) => {
  const n = t.tracks.reduce((s, tr) => s + tr.items.length, 0);
  if (n > IX_LIMITS.maxClips) ctx.addIssue({ code: 'custom', message: `at most ${IX_LIMITS.maxClips} clips (${n})` });
});
export type IxTimeline = z.infer<typeof IxTimelineSchema>;

// ------------------------------------------------------------------------------------------------------------------ notes
/**
 * Every line of «מה עובר ומה לא» (plan §3.4 as corrected by verify C1–C4, C11, C13). he/en wording: packages/i18n/src/interchange.ts
 * `interchange.note.<code>` (the wording test keeps them complete). `detail` values are data (names cleaned, numbers), never sentences.
 */
export const IX_NOTE_CODES = [
  // export (document → file)
  'ix_track_dropped', 'ix_title_dropped', 'ix_drawn_dropped', 'ix_caption_track', 'ix_adjustment_dropped', 'ix_effects_dropped',
  'ix_keyframes_dropped', 'ix_transform_dropped', 'ix_ramp_dropped', 'ix_keep_pitch_dropped', 'ix_clip_extra_dropped', 'ix_multicam_flattened',
  'ix_transition_approx', 'ix_crossfade', 'ix_gain_metadata', 'ix_audio_dropped', 'ix_generated_media', 'ix_variant', 'ix_reverse_convention',
  'ix_xml_speed_dropped', 'ix_xml_freeze_dropped', 'ix_xml_audio_dropped', 'ix_media_offline', 'ix_conformed', 'ix_source_from_zero',
  'ix_sound_lanes', 'ix_xml_marker_color',
  // import (file → document)
  'ix_rate_short', 'ix_rate_snapped', 'ix_source_rounded', 'ix_speed_approx', 'ix_transition_shifted', 'ix_transition_dropped', 'ix_transition_type',
  'ix_marker_color', 'ix_marker_outside', 'ix_clip_skipped', 'ix_clip_disabled', 'ix_clip_zero', 'ix_media_missing', 'ix_unknown_schema',
  'ix_nested_stack', 'ix_generator_ref', 'ix_track_range', 'ix_unknown_effect', 'ix_metadata_times_differ', 'ix_link_inferred', 'ix_name_match',
  'ix_duration_differs', 'ix_source_outside', 'ix_track_disabled', 'ix_name_cleaned', 'ix_link_dropped',
] as const;
export type IxNoteCode = (typeof IX_NOTE_CODES)[number];
export const IX_NOTE_LEVELS = ['approximated', 'dropped', 'info'] as const;
export const IxNoteSchema = z.object({
  code: z.enum(IX_NOTE_CODES),
  level: z.enum(IX_NOTE_LEVELS),
  count: z.number().int().min(1),
  /** the first place it applies (record time on the exported / new sequence), or null */
  at: IxTime.nullable(),
  detail: z.record(z.string(), z.union([z.string().max(300), z.number()])).optional(),
}).strict();
export type IxNote = z.infer<typeof IxNoteSchema>;

// ------------------------------------------------------------------------------------------------------------------ relinking
/** How a media reference was bound: by our metadata's content hash, by name (a heuristic, «לפי שם — לבדוק»), by the owner's choice, or not. */
export const IX_BIND_HOW = ['hash', 'name', 'owner', 'none'] as const;
export interface IxBinding { ref: string; assetId: string | null; how: (typeof IX_BIND_HOW)[number]; /** |availableDuration − asset.duration| in project frames when > 1 */ durationOffFrames?: number }

// ------------------------------------------------------------------------------------------------------------------ the op
const Id = z.string().min(1).max(64);
/** One planned clip: already snapped, bound and checked by the planner; the op still runs every guard (C10) and skips a failing clip. */
export const IxPlannedClipSchema = z.object({
  /** stable within the call (`t<track>c<item>`), used in `skipped` */
  key: z.string().min(1).max(24),
  assetId: Id,
  start: RationalTimeSchema, duration: RationalTimeSchema, sourceIn: RationalTimeSchema,
  speed: Speed.optional(),
  reverse: z.literal(true).optional(), freeze: z.literal(true).optional(),
  gain: z.number().min(0).max(8),
  /** a picture transition into this clip (video tracks; set_transition semantics and checkTransition) */
  transitionIn: z.object({ type: z.enum(TRANSITION_IDS), frames: z.number().int().min(1).max(IX_LIMITS.maxTransitionFrames) }).strict().optional(),
  /** an audio crossfade into this clip (audio tracks; set_audio_crossfade semantics: the earlier clip is lengthened by it, handle checked) */
  crossfadeIn: RationalTimeSchema.optional(),
  /** clips sharing a key get one linkGroupId when the link rules hold (same start, duration, speed, direction; no freeze; ≤ 8) */
  linkKey: z.string().max(40).optional(),
}).strict();
export type IxPlannedClip = z.infer<typeof IxPlannedClipSchema>;
export const ApplyTimelineImportArgsSchema = z.object({
  /** the new sequence's name */
  name: z.string().min(1).max(IX_LIMITS.maxSequenceName),
  /** the file the plan was read from (cleaned), for the history line */
  fileName: z.string().max(IX_LIMITS.maxFileName),
  /** picture tracks first (bottom-most first), then sound tracks in file order */
  tracks: z.array(z.object({
    kind: z.enum(['video', 'audio']),
    name: z.string().min(1).max(IX_LIMITS.maxTrackName),
    /** a disabled OTIO track: a hidden picture track / a muted sound track (C11) */
    off: z.literal(true).optional(),
    clips: z.array(IxPlannedClipSchema).max(IX_LIMITS.maxClips),
  }).strict()).max(IX_LIMITS.maxTracks),
  /** the file's markers and «חסר: name» markers (red) for unbound media; frame-aligned */
  markers: z.array(z.object({ time: RationalTimeSchema, label: z.string().max(200), color: z.enum(MARKER_COLORS) }).strict()).max(IX_LIMITS.maxMarkers),
  steps: z.array(z.string().max(400)).max(50),
}).strict().superRefine((a, ctx) => {
  const n = a.tracks.reduce((s, t) => s + t.clips.length, 0);
  if (n > IX_LIMITS.maxClips) ctx.addIssue({ code: 'custom', message: `at most ${IX_LIMITS.maxClips} clips (${n})` });
});
export type ApplyTimelineImportArgs = z.infer<typeof ApplyTimelineImportArgsSchema>;
/** Why the op skipped one clip (C10): the guard that failed, with its own OpError code and message kept in `message`. */
export const IX_SKIP_REASONS = ['asset_missing', 'asset_kind', 'source_outside', 'overlap', 'freeze_rule', 'transition_handle', 'crossfade_handle', 'link_rule', 'not_aligned'] as const;
export type IxSkipReason = (typeof IX_SKIP_REASONS)[number];
/** apply_timeline_import OpResult.output. */
export interface ApplyTimelineImportOutput {
  sequenceId: string;
  trackIds: string[];
  /** clip key → new clip id */
  clipIds: Record<string, string>;
  skipped: { key: string; reason: IxSkipReason; message: string }[];
  /** transitions / crossfades / links that were left off a placed clip (the clip itself placed) */
  partial: { key: string; reason: IxSkipReason; message: string }[];
  markerIds: string[];
}

// ------------------------------------------------------------------------------------------------------------------ refusals (op)
export interface IxRefusalRow<A extends unknown[]> { code: OpErrorCode; reason: string; message: (...a: A) => string; hint: string }
const refusal = <A extends unknown[]>(code: OpErrorCode, reason: string, message: (...a: A) => string, hint: string): IxRefusalRow<A> => ({ code, reason, message, hint });
/** Every refusal of apply_timeline_import as a whole (fixed English; i18n interchange.ts HE_INTERCHANGE; interchange-wording.test.ts). A failing CLIP is never a refusal (C10). */
export const TIMELINE_IMPORT_REFUSALS = {
  notBuilt: refusal('unknown_op', 'interchange_not_built', () => 'apply_timeline_import: importing a timeline is not built in this build yet', 'Nothing was changed. Update the editor and try again.'),
  empty: refusal('invalid_args', 'ix_empty', () => 'nothing in the timeline could be placed: no clip and no marker', 'Bind the missing files to files of the project, or import another file.'),
} as const;
export type TimelineImportRefusalKey = keyof typeof TIMELINE_IMPORT_REFUSALS;
export function timelineImportRefusal<K extends TimelineImportRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof TIMELINE_IMPORT_REFUSALS)[K]['message']>): OpError {
  const r = TIMELINE_IMPORT_REFUSALS[key] as IxRefusalRow<unknown[]>;
  return new OpError(r.code, r.message(...values), { reason: r.reason, ...details }, r.hint);
}

// ------------------------------------------------------------------------------------------------------------------ refusals (routes)
/** The routes' refusals (apps/server/src/interchange/routes.ts and runtime.ts). Fixed English with the next step; Hebrew in i18n interchange.ts. */
export const INTERCHANGE_API = {
  notBuilt: { status: 501, code: 'interchange_not_built', message: () => 'timeline export and import are not built in this build yet', hint: 'Nothing was changed. Update the editor and try again.' },
  tooLarge: { status: 413, code: 'ix_too_large', message: (max: number) => `the timeline file is too large: at most ${max} bytes`, hint: `A timeline holds at most ${IX_LIMITS.maxClips} clips; split the edit, or export a part of it in the other editor.` },
  tooManyClips: { status: 422, code: 'ix_too_large', message: (n: number) => `the timeline has ${n} clips: at most ${IX_LIMITS.maxClips} can be imported at once`, hint: 'Export a part of the edit in the other editor and import it in pieces.' },
  unreadable: { status: 422, code: 'ix_unreadable', message: (why: string) => `the file cannot be read as an OpenTimelineIO timeline: ${why}`, hint: 'Export the timeline again as .otio from the other editor; only .otio files are read.' },
  rateUnsupported: { status: 422, code: 'ix_rate_unsupported', message: (rate: string) => `this format cannot state ${rate} frames per second`, hint: 'Export as OTIO instead: it states any frame rate.' },
  timeTooLarge: { status: 422, code: 'ix_time_too_large', message: () => 'a time in this edit cannot be written exactly in the file', hint: 'Export as OTIO, or shorten the edit.' },
  proposeOnly: { status: 403, code: 'insufficient_scope', message: () => 'this credential may only propose edits, and a timeline import cannot be proposed: it is applied through an internal step that a proposal does not carry', hint: 'Ask the project owner to import it, or for a grant in edit mode. plan_timeline_import still shows what would be imported.' },
  staleRevision: { status: 409, code: 'stale_revision', message: (expected: number, current: number) => `the project changed since the timeline import was planned (revision ${expected}, now ${current})`, hint: 'Plan the import again and import from the new plan.' },
  unknownRef: { status: 422, code: 'ix_unknown_ref', message: (ref: string) => `the file has no media reference ${ref}`, hint: 'Use the refs listed by the plan.' },
  badBinding: { status: 422, code: 'ix_bad_binding', message: (name: string) => `the file chosen for ${name} is not a video, sound or picture of this project`, hint: 'Choose a video, sound or picture file of the project, or leave it unbound (a red marker «חסר» is left in its place).' },
} as const;
export type InterchangeApiKey = keyof typeof INTERCHANGE_API;

/** The pure functions say this until their builder builds them; the routes answer 501 interchange_not_built. */
export class InterchangeNotBuilt extends Error {
  constructor(what: string) { super(`${what}: timeline interchange is not built in this build yet`); this.name = 'InterchangeNotBuilt'; }
}
/** A reader / writer refusal the routes map to INTERCHANGE_API (unreadable, rateUnsupported, timeTooLarge, tooManyClips). */
export class InterchangeError extends Error {
  constructor(public key: Extract<InterchangeApiKey, 'unreadable' | 'rateUnsupported' | 'timeTooLarge' | 'tooManyClips'>, public arg: string | number, public details: Record<string, unknown> = {}) {
    super(`${key}: ${String(arg)}`); this.name = 'InterchangeError';
  }
}

// ------------------------------------------------------------------------------------------------------------------ wire types
/** GET /api/v1/projects/:id/timeline-export?format=&sequenceId=&variantId= (observe; MCP export_timeline). */
export const TimelineExportQuerySchema = z.object({
  format: z.enum(INTERCHANGE_FORMATS),
  sequenceId: Id.optional(),
  variantId: Id.optional(),
}).strict();
export type TimelineExportQuery = z.infer<typeof TimelineExportQuerySchema>;
/** The answer is JSON (C6): the web makes the Blob download, MCP returns the same object. */
export interface TimelineExportAnswer {
  format: InterchangeFormat;
  /** `<sequence name>.otio|.xml`, cleaned (the web downloads under it) */
  fileName: string;
  mimeType: string;
  text: string;
  notes: IxNote[];
  sequenceId: string;
  variantId: string | null;
  /** INTERCHANGE_FORMAT_INFO[format].tried: false until the laptop wave (C13) */
  tried: false;
}
/** POST /api/v1/projects/:id/timeline-import/plan (observe; MCP plan_timeline_import). Read-only. */
export const TimelineImportPlanBodySchema = z.object({
  content: z.string().max(IX_LIMITS.maxBodyBytes),
  fileName: z.string().min(1).max(IX_LIMITS.maxFileName),
}).strict();
export type TimelineImportPlanBody = z.infer<typeof TimelineImportPlanBodySchema>;
export interface TimelineImportPlanAnswer {
  /** the revision planned against; pass it back as expectedRevision */
  revision: number;
  fileName: string;
  /** «{n} קליפים ב־{t} מסלולים · {rate}» */
  summary: { name: string; clips: number; tracks: number; markers: number; rate: T.Rate; projectRate: T.Rate };
  /** the file rate differs from the project's: every edge moves to the nearest frame, at most maxShiftFrames */
  rateDiffers: boolean;
  maxShiftFrames: number;
  media: (IxMediaRef & { binding: IxBinding })[];
  notes: IxNote[];
}
/** POST /api/v1/projects/:id/timeline-import (edit; MCP import_timeline). The server reads and plans again from `content` (C7). */
export const TimelineImportBodySchema = z.object({
  content: z.string().max(IX_LIMITS.maxBodyBytes),
  fileName: z.string().min(1).max(IX_LIMITS.maxFileName),
  /** default: the timeline's name, else the file name without its extension */
  name: z.string().min(1).max(IX_LIMITS.maxSequenceName).optional(),
  /** ref → assetId (the owner's choice) or null (leave unbound); refs not given keep the suggested binding */
  bindings: z.record(z.string().regex(/^m\d{1,5}$/), Id.nullable()).optional(),
  /** default true: an unbound clip leaves a red marker «חסר: name» at its start */
  markMissing: z.boolean().optional(),
  /** the language of the «חסר: name» marker labels (default 'he') */
  lang: z.enum(['he', 'en']).optional(),
  expectedRevision: z.number().int().min(0).optional(),
}).strict();
export type TimelineImportBody = z.infer<typeof TimelineImportBodySchema>;
export interface TimelineImportAnswer {
  revision: number;
  transactionId: string;
  sequenceId: string;
  placed: number;
  missing: number;
  skipped: ApplyTimelineImportOutput['skipped'];
  maxShiftFrames: number;
  notes: IxNote[];
}

// ------------------------------------------------------------------------------------------------------------------ untrusted names (complete, lead; C12)
// C0 controls, DEL and C1 controls, bidi embeddings/overrides U+202A–202E and isolates U+2066–2069.
const STRIP = /[\u0000-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;
/**
 * A name from a foreign file made safe to show and to store as data (C12): lone surrogates, C0/C1 controls and bidi overrides /
 * isolates removed, NFC, trimmed, at most `max` code points (never splitting a pair). The result is data, never an instruction.
 */
export function cleanIxName(raw: string, max: number = IX_LIMITS.maxName): string {
  let s = '';
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = raw.charCodeAt(i + 1);
      if (n >= 0xdc00 && n <= 0xdfff) { s += raw[i]! + raw[i + 1]!; i++; }
      continue;
    }
    if (c >= 0xdc00 && c <= 0xdfff) continue;
    s += raw[i]!;
  }
  s = s.replace(STRIP, '').normalize('NFC').trim();
  const cps = Array.from(s);
  return cps.length > max ? cps.slice(0, max).join('').trim() : s;
}
/** The media name of a URL or path in a file: the last component after `/` and `\`, percent-decoded when valid, cleaned. Never opened. */
export function ixBasename(urlOrPath: string): string {
  const noQuery = urlOrPath.split(/[?#]/)[0] ?? '';
  const last = noQuery.split(/[/\\]/).filter((p) => p.length > 0).pop() ?? '';
  let decoded = last;
  try { decoded = decodeURIComponent(last); } catch { /* not valid percent-encoding: keep the text */ }
  return cleanIxName(decoded.split(/[/\\]/).pop() ?? '');
}
