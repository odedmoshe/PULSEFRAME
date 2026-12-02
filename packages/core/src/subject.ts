/**
 * «מאחורי הדמות» — a title or a drawing passes behind the subject of a picture (wave 8 Batch C `behind`; .artifacts/wave8/
 * behind-plan.md as corrected by behind-verify.md C1–C18 and decisions.md). VERSION 1 IS SHAPES ONLY: the subject is a shape the
 * owner draws (an ellipse, a rectangle, or a polygon of 3–32 points) on a picture or video clip, fixed or following a motion track
 * of the same video file. There is no matte, no cut-out source, no sticker (`behind` on a media clip) and no choke; none of them is
 * reserved here (verifier C10, C11; cut list 1–4). The union of subject sources is additive later.
 *
 * LEAD CONTRACT (pre-pass), complete: the schemas, limits, the pure geometry (placement, polygon, box, quantisation), the refusal
 * table, the resolved render type, the preflight codes and the copy-site table. This file must not import ./schema.ts at runtime
 * (schema.ts imports it), like tracking.ts.
 *
 * Space: a shape lives in the picture's own source space, in MaskSchema LAYER UNITS (effects.ts MaskSchema; tracking.ts
 * RedactRegionSchema): a fraction of the placed picture's width (x) and height (y), centred on it, so it is independent of the
 * clip's transform, of every project size and of every format; the engine carries it through the picture's transform (and, for a
 * stabilised picture, through the content box `regionBox`, verifier "most likely to go wrong" 1).
 * - fixed (motionTrackId null): centre (x, y), size (width, height); a polygon's points as stored.
 * - tracked (a motion track of the clip's video file; never on a still, verifier C7): with u = x/TRACK_UNIT, v = y/TRACK_UNIT of the
 *   sample at the picture's OWN source frame and k = s/SIZE_UNIT for a region track (1 for a point track), the centre is
 *   (u−½ + k·x, v−½ + k·y), the size (k·width, k·height) and each point (u−½ + k·px, v−½ + k·py). The stored numbers are the shape
 *   at k = 1: the picker divides by k of the frame it was drawn on. A shape only moves, and with a region track also grows and
 *   shrinks; it NEVER rotates or changes its outline (tracks hold position and size only, tracking.ts).
 * - track loss (verifier C5, lead L1): where `lossFlags(track, fps, false)` flags the picture's source frame, or the frame lies
 *   outside the track, the subject contributes NO coverage and the title is shown in front there (never a held shape). The closing
 *   filter of lossFlags bounds the switching (ADR-0009: one change, not a flicker).
 * Edges: `feather`, a fraction of the OUTPUT frame height (0–0.01, 0–10.8 px at 1080); r = round(feather·H) at the graph's own size.
 */
import { z } from 'zod';
import type { OpErrorCode } from './ops.ts';
import { SIZE_UNIT, TRACK_UNIT, type MotionTrack, type TrackSample, type TrackStateName } from './tracking.ts';

// ---------------------------------------------------------------- limits and constants
export const MAX_SUBJECT_POINTS = 32;
export const MIN_SUBJECT_POINTS = 3;
/** The smallest box side of a shape, in layer units (as RedactRegionSchema). */
export const MIN_SUBJECT_SIZE = 0.01;
/** Feather limit: a fraction of the output frame height. */
export const MAX_SUBJECT_FEATHER = 0.01;
/** The coverage algorithm's version, copied into every resolved subject (and so into the frame key, engine frameKey.ts). */
export const SUBJECT_RULE = 1;
/** An ellipse is drawn as this inscribed polygon (its area is 0.13% below the true ellipse; stated, behind-plan §4). */
export const ELLIPSE_SEGMENTS = 72;
/** Every stored number of a shape is rounded to a multiple of this on input (verifier C12: the stored JSON stays short). */
export const SUBJECT_QUANTUM = 1e-6;
/** At most this many clips in one set_clip_behind. */
export const MAX_BEHIND_CLIPS = 50;

const Id = z.string().min(1).max(64);
/** Layer units of a position (MaskSchema, RedactRegionSchema). */
const U = z.number().min(-1).max(1);
const Size = z.number().min(MIN_SUBJECT_SIZE).max(2);
const Feather = z.number().min(0).max(MAX_SUBJECT_FEATHER);
export const SUBJECT_SHAPES = ['ellipse', 'rect', 'polygon'] as const;
export type SubjectShapeKind = (typeof SUBJECT_SHAPES)[number];

/**
 * The stored subject of a media clip (MediaClipSchema.subject). One arm in version 1 (`source: 'shape'`); a later source is a new
 * arm of a discriminated union, so `source` is stored now. For a polygon, x/y/width/height are its box DERIVED from the points with
 * polygonBox (validation recomputes it with the same function and wants exact equality, verifier C12); callers never give it.
 */
export const SubjectShapeSchema = z.object({
  source: z.literal('shape'),
  shape: z.enum(SUBJECT_SHAPES),
  x: U, y: U, width: Size, height: Size,
  points: z.array(z.tuple([U, U])).min(MIN_SUBJECT_POINTS).max(MAX_SUBJECT_POINTS).optional(),
  motionTrackId: Id.nullable(),
  feather: Feather,
}).strict();
export const SubjectSchema = SubjectShapeSchema;
export type Subject = z.infer<typeof SubjectSchema>;
/** Absent and false mean "in front" (the field is deleted on false: a document without it is byte-identical). */
export const BehindSchema = z.literal(true);

/**
 * set_clip_subject's input. ellipse/rect: x, y, width, height (no points). polygon: points only (its box is worked out). motionTrackId
 * defaults to null (fixed), feather to 0. null removes the subject.
 */
export const SubjectInputSchema = z.object({
  source: z.literal('shape'),
  shape: z.enum(SUBJECT_SHAPES),
  x: U.optional(), y: U.optional(), width: Size.optional(), height: Size.optional(),
  points: z.array(z.tuple([U, U])).max(MAX_SUBJECT_POINTS).optional(),
  motionTrackId: Id.nullable().optional(),
  feather: Feather.optional(),
}).strict();
export type SubjectInput = z.infer<typeof SubjectInputSchema>;
export const BehindOpArgs = {
  /** public; output { subject } (the stored subject, or null). */
  set_clip_subject: z.object({ clipId: Id, subject: SubjectInputSchema.nullable() }).strict(),
  /** public; output { clipIds }. Writes `behind: true` or deletes it; idempotent. */
  set_clip_behind: z.object({ clipIds: z.array(Id).min(1).max(MAX_BEHIND_CLIPS), behind: z.boolean() }).strict(),
} as const;
/** The two public ops of the track (all public; both are in ASSISTANT_EXCLUDED_OPS, verifier C8). */
export const BEHIND_OPS = ['set_clip_subject', 'set_clip_behind'] as const;
/** Both op bodies are complete in the pre-pass (they share subjectProblem with validation); the fuzz rows are on. */
export const BEHIND_OPS_BUILT = true;
/** The clip fields of this track, by clip type: what every copier and the own-template key classification must decide (copy table below). */
export const BEHIND_CLIP_FIELDS = { media: ['subject'], text: ['behind'], drawn: ['behind'] } as const;

// ---------------------------------------------------------------- pure geometry (shared by validation, the engine and the editor)
/** Round to SUBJECT_QUANTUM (1e-6; the same for the same input everywhere: one multiply, Math.round, one divide). */
export const subjectQuantise = (v: number): number => { const q = Math.round(v * 1_000_000) / 1_000_000; return q === 0 ? 0 : q; }; // never −0
/** A polygon's box: centre and size of the min/max of its points. Validation and set_clip_subject use exactly this function. */
export function polygonBox(points: readonly (readonly [number, number])[]): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [px, py] of points) { if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py; }
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, width: x1 - x0, height: y1 - y0 };
}
/** Where a shape is at one source frame, in layer units (see the file comment for the three cases). sample null = as stored. */
export function subjectPlacement(s: Subject, t: MotionTrack | null, sample: TrackSample | null): { x: number; y: number; width: number; height: number; points?: [number, number][] } {
  if (!t || !sample || s.motionTrackId === null) return { x: s.x, y: s.y, width: s.width, height: s.height, ...(s.points ? { points: s.points.map(([a, b]) => [a, b] as [number, number]) } : {}) };
  const ox = sample.x / TRACK_UNIT - 0.5, oy = sample.y / TRACK_UNIT - 0.5;
  const k = t.kind === 'region' ? sample.s / SIZE_UNIT : 1;
  return { x: ox + k * s.x, y: oy + k * s.y, width: k * s.width, height: k * s.height, ...(s.points ? { points: s.points.map(([a, b]) => [ox + k * a, oy + k * b] as [number, number]) } : {}) };
}
let ellipseTable: [number, number][] | null = null;
/** cos and sin of 2πk/ELLIPSE_SEGMENTS, k = 0 … ELLIPSE_SEGMENTS−1, worked out once (Math.cos/Math.sin: V8's port, the same in Node and Chromium). */
const unitCircle = (): [number, number][] => (ellipseTable ??= Array.from({ length: ELLIPSE_SEGMENTS }, (_, k) => [Math.cos((2 * Math.PI * k) / ELLIPSE_SEGMENTS), Math.sin((2 * Math.PI * k) / ELLIPSE_SEGMENTS)] as [number, number]));
/** The outline drawn and rasterised, in layer units: an ellipse as its inscribed ELLIPSE_SEGMENTS-gon, a rectangle as 4 corners, a polygon as its points. */
export function subjectPolygon(shape: SubjectShapeKind, p: { x: number; y: number; width: number; height: number; points?: [number, number][] }): [number, number][] {
  if (shape === 'polygon') return (p.points ?? []).map(([a, b]) => [a, b]);
  const hw = p.width / 2, hh = p.height / 2;
  if (shape === 'rect') return [[p.x - hw, p.y - hh], [p.x + hw, p.y - hh], [p.x + hw, p.y + hh], [p.x - hw, p.y + hh]];
  return unitCircle().map(([c, s]) => [p.x + hw * c, p.y + hh * s]);
}

// ---------------------------------------------------------------- render quantities (never stored; engine evaluate.ts)
/**
 * A picture's subject as the evaluator resolves it at THIS picture's own source frame (barePicture; a time tap, the stutter picture
 * and a velocity ramp's picture carry their own: withPictureOf, verifier C7). Never stored; part of the graph, so of the frame key.
 */
export interface ResolvedSubject {
  v: typeof SUBJECT_RULE;
  shape: SubjectShapeKind;
  /** The outline in layer units (subjectPolygon of subjectPlacement); empty when inactive. */
  polygon: [number, number][];
  /** Fraction of the output frame height. */
  feather: number;
  /** fixed, or the track's state at the source frame, or 'outside' (the frame lies outside the track). */
  state: TrackStateName | 'fixed' | 'outside';
  /** False where the title is shown in front (C5: lossFlags with weakIsLost=false flags the frame, or it is outside the track). */
  active: boolean;
  /** The picture's source frame (0 for a still). */
  sourceFrame: number;
}

// ---------------------------------------------------------------- refusals (Hebrew: packages/i18n/src/behind.ts HE_BEHIND)
interface Refusal<A extends unknown[]> { code: OpErrorCode; message: (...a: A) => string; hint?: string }
const refusal = <A extends unknown[]>(code: OpErrorCode, message: (...a: A) => string, hint?: string): Refusal<A> => ({ code, message, ...(hint ? { hint } : {}) });
/**
 * Every refusal of set_clip_subject and set_clip_behind besides the generic ones (not_found / track_locked of mustClip, the missing
 * motion track of mustMotionTrack, the schema). The messages are fixed: HE_BEHIND recognises them by their shape. The key is also
 * put in the refusal's details as `refusal` (verifier names: subject_not_picture, behind_kind, subject_track_other_file …).
 */
export const BEHIND_REFUSALS = {
  notPicture: refusal('incompatible', () => 'a subject can be marked only on a picture or video clip on a picture track', 'Select a picture or a video clip on a picture track.'),
  multicam: refusal('incompatible', () => 'a subject cannot be marked on a multicam segment in this version', 'Detach the clip from its multicam group first.'),
  trackOnStill: refusal('incompatible', () => 'a still picture has no motion to follow; its subject stays where it is drawn', 'Leave motionTrackId null for a still picture.'),
  trackOtherFile: refusal('incompatible', () => 'that motion track belongs to another file', 'Use a motion track of this clip\'s own file (get_motion_track), or start one with create_motion_track.'),
  shapeBox: refusal('invalid_args', () => 'an ellipse or a rectangle needs x, y, width and height, and has no points', 'Give its centre and size in layer units, or use shape polygon with points.'),
  polygonPoints: refusal('invalid_args', (min: number, max: number) => `a polygon needs ${min} to ${max} points and no x, y, width or height (its box is worked out from the points)`, 'Give the points only.'),
  tooSmall: refusal('out_of_bounds', (min: number) => `the shape is smaller than ${min} of the picture in width or height`, 'Draw a larger shape.'),
  noSubject: refusal('invalid_args', () => 'this clip has no subject to remove', 'Nothing to remove.'),
  behindKind: refusal('incompatible', () => 'only a title or a drawing can go behind the subject', 'Select a title or a drawing.'),
  repeated: refusal('invalid_args', () => 'a clip is named more than once', 'Name each clip once.'),
} as const;
export type BehindRefusalKey = keyof typeof BEHIND_REFUSALS;
/** The verifier's names of the refusals (details.refusal). */
export const BEHIND_REFUSAL_NAMES: Record<BehindRefusalKey, string> = {
  notPicture: 'subject_not_picture', multicam: 'subject_multicam', trackOnStill: 'subject_track_still', trackOtherFile: 'subject_track_other_file',
  shapeBox: 'subject_shape_box', polygonPoints: 'subject_polygon', tooSmall: 'subject_too_small', noSubject: 'subject_none', behindKind: 'behind_kind', repeated: 'behind_repeated',
};

// ---------------------------------------------------------------- preflight (apps/server/src/preflight.behind.ts; verifier C13)
/**
 * The preflight rows of the track: all warnings, none blocks (shapes-only v1 has nothing missing to refuse). Found by the FRAME
 * WALK the tracking rows use (preflight.ts trackingIssues: evaluate the frames of the behind clips' spans, read `layer.behind` and
 * the pictures' `subject`), never by interval arithmetic (C13).
 * - behind_no_subject: a behind title or drawing on frames where no picture below it in the layer order has an active subject
 *   (none marked, the picture deleted, moved away, on a hidden track, or below a title on a lower track; C16's wording).
 * - behind_in_transition: frames where the only subject pictures are in a transition (either side, C6): shown in front there.
 * - subject_track_loss: frames where a tracked subject is lost or outside its track (C5): shown in front there.
 * - behind_covered: another picture between the subject picture and the title is transparent, masked or blended, so its own
 *   rectangle does not hide the subject (C2: an opaque rectangle between is handled by the coverage and needs no row).
 * - subject_masked: the shape reaches past the picture's own mask (crop): letters vanish over background there (C1; intersect later).
 */
export const BEHIND_PREFLIGHT_CODES = ['behind_no_subject', 'behind_in_transition', 'subject_track_loss', 'behind_covered', 'subject_masked'] as const;
export type BehindPreflightCode = (typeof BEHIND_PREFLIGHT_CODES)[number];
export const BEHIND_PREFLIGHT_SEVERITY: Record<BehindPreflightCode, 'warning'> = { behind_no_subject: 'warning', behind_in_transition: 'warning', subject_track_loss: 'warning', behind_covered: 'warning', subject_masked: 'warning' };
/** The English message of each row; `what` names the clip (preflight.ts name()), `frames` the range (preflight.ts frames()). */
export const BEHIND_PREFLIGHT_MESSAGES: Record<BehindPreflightCode, (what: string, frames: string) => string> = {
  behind_no_subject: (what, frames) => `on ${frames} ${what} is set to pass behind the subject, but no picture under it in the layer order has a subject marked there, so it is shown in front. Mark the subject of the picture, or move the title over it`,
  behind_in_transition: (what, frames) => `on ${frames} the picture under ${what} is in a transition, so it is shown in front there. Check these frames`,
  subject_track_loss: (what, frames) => `on ${frames} the tracking of the subject under ${what} is lost or outside its track, so it is shown in front there. Correct the track (edit_motion_track), or check these frames`,
  behind_covered: (what, frames) => `on ${frames} a see-through, masked or blended picture lies between the subject and ${what}; the letters are cut where the subject is under it. Check these frames`,
  subject_masked: (what, frames) => `on ${frames} the subject shape under ${what} reaches past the picture's own mask, so letters are cut over the background there. Draw the shape inside the visible picture`,
};

// ---------------------------------------------------------------- what every copier does with the two fields (verifier C14)
export type CopyFate = 'carried' | 'dropped' | 'cleared' | 'not-made';
/**
 * Every place a clip is copied, rebuilt or changed under the two fields, and what happens to `subject` (media) and `behind` (titles,
 * drawings). core subjectCopies.test.ts checks each row against the real code ("not-made": the site builds clips from steps or
 * plans that have no such field, so a new clip never has one; the row says how a regenerated clip with one is kept).
 */
export const BEHIND_COPY_SITES: readonly { site: string; subject: CopyFate; behind: CopyFate; why: string }[] = [
  { site: 'split_clip', subject: 'carried', behind: 'carried', why: 'both halves (structuredClone); the subject is in source frames, so it stays on the same picture' },
  { site: 'trim_clip / slip / speed / reverse / freeze', subject: 'carried', behind: 'carried', why: 'the same clip; the subject is resolved at each picture\'s own source frame' },
  { site: 'duplicate_clips (copy and paste)', subject: 'carried', behind: 'carried', why: 'a copy of the clip' },
  { site: 'paste_attributes', subject: 'dropped', behind: 'dropped', why: 'no attribute group holds either (C14: «מיקום וגודל» is not bent; a subject belongs to one file)' },
  { site: 'replace_clip_asset', subject: 'cleared', behind: 'carried', why: 'the shape was drawn on the earlier file (L6: even a same-content derived copy)' },
  { site: 'replace_clip_media', subject: 'cleared', behind: 'carried', why: 'another file' },
  { site: 'a made, engine or generated file replacing a clip (apply_generation, apply_engine_result, apply_made_clip)', subject: 'cleared', behind: 'carried', why: 'mediaApply.ts replaces through replace_clip_media: another file' },
  { site: 'multicam switch (apply_take / cut points)', subject: 'cleared', behind: 'carried', why: 'the segment shows another angle\'s file' },
  { site: 'remove_motion_track unbind', subject: 'cleared', behind: 'carried', why: 'a subject following the removed track is removed with it (motionTrackUsers.subject)' },
  { site: 'apply_template (templates and packs)', subject: 'not-made', behind: 'not-made', why: 'steps are add_clip / add_text without the fields; a regenerated clip carrying one counts as a hand edit (fingerprint) and is kept' },
  { site: 'own template (save the film as a template, sibling track owntemplate)', subject: 'dropped', behind: 'dropped', why: 'LISTED as not kept by its key-classification whitelist (decisions.md owntemplate), never copied' },
  { site: 'variants and audience versions (projectVariant)', subject: 'carried', behind: 'carried', why: 'a format projects the document; per-format transform, format keys (VariantOverride.keyframes, ADR-0050) and hiding apply as usual (the subject is in layer units, so it follows the format\'s framing)' },
  { site: 'versions (composeRestore) and «מה השתנה» (describeDiff)', subject: 'carried', behind: 'carried', why: 'a restore takes clips whole; a followed motion track missing now is re-added (its id is a string the restored clip names)' },
  { site: 'export to another editor (interchange toInterchange)', subject: 'dropped', behind: 'dropped', why: 'noted ix_clip_extra_dropped (what names subject); titles and drawings are not written at all (ix_title_dropped, ix_drawn_dropped)' },
  { site: 'archives and backups', subject: 'carried', behind: 'carried', why: 'the document travels whole; a shape is ordinary document data like mask and redact (C15)' },
  { site: 'family film, story, growing-up planners and the beat montage', subject: 'not-made', behind: 'not-made', why: 'they build clips from steps; regeneration keeps a clip with either field as a hand edit (fingerprint)' },
  { site: 'shorts (shortsPlan)', subject: 'not-made', behind: 'not-made', why: 'pictures are built fresh from source carrying only redact, and shorts carry no titles (C14)' },
  { site: 'new clips of recordings, timeline import, sources and lessons (place_recording, apply_timeline_import, use_source_item, apply_lesson)', subject: 'not-made', behind: 'not-made', why: 'they add clips without either field; neither op is learnable (LEARN), so a lesson never replays them' },
];

// ---------------------------------------------------------------- what the owner reads (Hebrew and English: packages/i18n/src/behind.ts)
/** The decided sentences, word for word (plan §1, verifier C5, C16). */
export const BEHIND_SENTENCES = {
  edges: { he: 'הקצוות הם הצורה שציירתם, לא זיהוי של הדמות', en: 'The edges are the shape you drew, not a detection of the subject' },
  moves: { he: 'הצורה זזה עם הנקודה (ובאזור מסומן גם גדלה וקטנה). היא לא מסתובבת ולא משנה צורה, ולכן ידיים ופנים שזזים יכולים לעבור מעל האותיות או מתחתן.', en: 'The shape moves with the point (and with a marked area it also grows and shrinks). It does not turn or change its outline, so moving hands and faces can pass over the letters or under them.' },
  noSubject: { he: 'אין דמות מסומנת בתמונה שמתחת לכותרת בסדר השכבות', en: 'No subject is marked in the picture under the title in the layer order' },
} as const;
