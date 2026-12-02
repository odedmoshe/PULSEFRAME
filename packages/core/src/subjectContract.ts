/**
 * «אנשים ונושא» version 1 — «עקבו אחרי הדמות»: a linked format's framing follows the subject (wave 8 subject track;
 * .artifacts/wave8/subject-plan.md SHAPE A as corrected by subject-verify.md C1–C12 and the lead's decisions of 2026-12-02).
 * LEAD-OWNED CONTRACT, frozen after the pre-pass: builders report a change here, they do not make it (the three *_BUILT flags are the
 * exception: each builder flips its own).
 *
 * No model. The subject of a clip is an existing motion track of its file (made by hand with the existing tracker, ADR-0015), else the
 * centre. NO detect job, no `faces` role, no worker change, no stored box (verifier C1/C2; shape B waits for the owner).
 *
 * What is stored. `VariantOverride.keyframes` (schema.ts FormatKeyframesSchema): x, y and scale keys of ONE clip in ONE format,
 * clip-local rationals exactly as master keys (frame-aligned, may lie outside the clip after a split, as master keys do).
 *
 * The rules (verifier C5, lead decision "format keys win like master keys"):
 * - Projection (variants.ts projectVariant, lead-built): after the static override, every property with format keys takes them as
 *   the clip's keys in that format — they replace the master's keys of that property; before the first key the first key holds
 *   (sampleKeyframes), so the static value of that property is not a base. A format without the field projects byte for byte as before.
 * - set_variant_override is UNCHANGED (args, description, body): it keeps format keys, as set_clip_transform keeps master keys
 *   (ops.ts set_clip_transform). So ASSISTANT_PROMPT_DIGEST does not move. If a digest test fails, find what changed; never re-pin.
 * - Copy and write sites: every one is classified in packages/evals/src/overrideSites.allow.ts (the source walk, verifier C3) and
 *   W1 makes every `todo` row true; the property fuzz (core subjectCopies.property.test.ts) is the second guard.
 * - replace_clip_asset and replace_clip_media KEEP format keys (C4); replace_clip_media adds the warning FORMAT_KEYS_KEPT_ON_MEDIA.
 * - The document-wide cap MAX_FORMAT_KEYS_TOTAL is checked only in set_variant_keyframes and in the planner, never on split or copy
 *   (the ink precedent, inkContract.ts).
 *
 * Hebrew of every refusal: packages/i18n/src/subject.ts HE_SUBJECT (packages/evals/src/subject-wording.test.ts keeps them in step).
 */
import { z } from 'zod';
import { KeyframeSchema, MAX_TRANSFORM_KEYS, type Keyframe } from './keyframe.ts';
import type { OpCall, OpErrorCode } from './ops.ts';
import type { ProjectDocument } from './schema.ts';

// ---------------------------------------------------------------- flags (each builder flips only its own)
/** W1: set_variant_keyframes' body, validation, every todo row of overrideSites.allow.ts and the property fuzz are built. */
export const SUBJECT_OPS_BUILT: boolean = false;
/** W2: planFormatReframe (subjectReframe.ts), the plan route and the MCP tool answer for real (apps/server/src/subject/). */
export const SUBJECT_PLAN_BUILT: boolean = false;

// ---------------------------------------------------------------- data
/** The properties a format may key (rotation and opacity are not: no rotation in version 1; opacity is not framing). */
export const FORMAT_KEY_PROPS = ['x', 'y', 'scale'] as const;
export type FormatKeyProp = (typeof FORMAT_KEY_PROPS)[number];
/** Keys of all formats, all clips and all three properties together (lead decision: 24,000; verifier C8). */
export const MAX_FORMAT_KEYS_TOTAL = 24_000;
/**
 * At most this many operations in one format plan. It is the transaction cap (apps/server/src/http.ts and MCP apply_transaction: 200),
 * so a plan is always ONE undo. A longer film is planned in parts with `clipIds` (refusal planTooLarge says so). Verifier C12.
 */
export const MAX_FORMAT_PLAN_OPS = 200;
/** «כמה קרוב»: the framing zoom of the plan (1 = cover exactly; the clamp keeps the frame filled at every value). */
export const FORMAT_FRAMING = { min: 1, max: 1.5, default: 1 } as const;
/** A file's track is the default subject of a clip when it covers at least this share of the clip's source range (plan §3.3). */
export const SUBJECT_TRACK_MIN_COVER = 0.5;

/** The keys of one clip in one format, as stored. Times are clip-local rationals; easing is the master keys' set. */
export type FormatKeyframes = Partial<Record<FormatKeyProp, Keyframe[]>>;

/** The number of format keys in the whole document (every variant, clip and property). Complete. */
export function formatKeyCount(doc: ProjectDocument): number {
  let n = 0;
  for (const v of Object.values(doc.variants ?? {})) for (const ov of Object.values(v.overrides)) if (ov.keyframes) for (const p of FORMAT_KEY_PROPS) n += ov.keyframes[p]?.length ?? 0;
  return n;
}
/** True when any format holds at least one key for this clip (the refuse / bake / not-healable sites of verifier C3 read this). Complete. */
export function hasFormatKeys(doc: ProjectDocument, clipId: string): boolean {
  for (const v of Object.values(doc.variants ?? {})) {
    const ov = Object.hasOwn(v.overrides, clipId) ? v.overrides[clipId] : undefined;
    if (ov?.keyframes && FORMAT_KEY_PROPS.some((p) => (ov.keyframes![p]?.length ?? 0) > 0)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- the operation
const KeysArg = z.array(KeyframeSchema).min(1).max(MAX_TRANSFORM_KEYS).nullable().optional();
/**
 * set_variant_keyframes (public; in ASSISTANT_EXCLUDED_OPS; LEARN no('formats')). `keys`: per property the WHOLE new array (replace),
 * null clears that property, a property left out is kept; `keys: null` clears all three. Undo is the generic entity diff of the variant.
 */
export const SetVariantKeyframesArgsSchema = z.object({
  variantId: z.string(),
  clipId: z.string(),
  keys: z.object({ x: KeysArg, y: KeysArg, scale: KeysArg }).strict().nullable()
    .describe('per property the whole new key list (clip-local, frame-aligned times; same easings as clip keys); null clears that property; a property left out is kept; keys null clears all three'),
}).strict();
export type SetVariantKeyframesArgs = z.infer<typeof SetVariantKeyframesArgsSchema>;
export interface SetVariantKeyframesOutput { keyframes: FormatKeyframes | null; total: number }
export const SET_VARIANT_KEYFRAMES_DESCRIPTION = 'Set position keys of one picture clip for one format only («עקבו אחרי הדמות»): x, y and scale keys at clip-local, frame-aligned times. In that format they replace the master\'s keys of those properties and win over the format\'s fixed position (as clip keys win over the clip\'s transform); the master and other formats are untouched. Each property given is replaced by the whole list; null clears it; keys null clears all three. Pictures on picture tracks only (not titles, captions, effect clips or sound). At most 2,000 keys per property and 24,000 format keys in the whole project. plan_format_reframe returns these operations for a format.';

// ---------------------------------------------------------------- refusals (Hebrew: packages/i18n/src/subject.ts HE_SUBJECT)
export interface SubjectRefusalRow<A extends unknown[]> { code: OpErrorCode; why: string; message: (...a: A) => string; hint: string }
const refusal = <A extends unknown[]>(code: OpErrorCode, why: string, message: (...a: A) => string, hint: string): SubjectRefusalRow<A> => ({ code, why, message, hint });
/**
 * Existing codes only; `why` goes into details.why. An unknown variant or clip keeps the existing sentences (mustVariant, findClip);
 * a key off the frame grid keeps assertAligned's sentence. Order in the body (W1): notBuilt → variant → clip → pictureOnly → aligned →
 * cap. `keyOutside` is for the planner and agents' inputs only (verifier C8: the op accepts keys outside the clip, as master keys).
 */
export const SUBJECT_REFUSALS = {
  notBuilt: refusal('unknown_op', 'subject_not_built', () => 'set_variant_keyframes: per-format position keys are not built in this build yet', 'Nothing was changed. Use set_variant_override for a fixed position in the format.'),
  pictureOnly: refusal('incompatible', 'format_keys_picture_only', () => 'per-format position keys apply to pictures on picture tracks only', 'Choose a video or photo clip on a picture track; titles, captions, effect clips and sound keep set_variant_override.'),
  cap: refusal('out_of_bounds', 'format_keys_cap', (n: number, max: number) => `the formats would hold ${n} position keys; at most ${max} in the whole project`, 'Remove the keys of a format you no longer need («ביטול העקיבה»), or plan fewer clips.'),
  speedRefused: refusal('incompatible', 'format_keys_speed', () => 'this clip has position keys in a format; dividing its speed into parts would replay them from the start of every part', 'Remove the format keys first («ביטול העקיבה»), change the speed, then follow the subject again.'),
} as const;
export type SubjectRefusalKey = keyof typeof SUBJECT_REFUSALS;

/** replace_clip_media's warning (C4): the file changed, the format keys were kept and may no longer follow the subject. */
export const FORMAT_KEYS_KEPT_ON_MEDIA = 'format_keys_kept';
/** The multicam report's `dropped.what` when applyLook drops a segment's format keys (C3). */
export const FORMAT_KEYS_DROPPED = 'variant_keyframes';

// ---------------------------------------------------------------- the plan (W2: subjectReframe.ts, apps/server/src/subject/)
/** Per file: a motion track id of that file, or 'centre'. A file left out takes its default (SUBJECT_TRACK_MIN_COVER, newest first). */
export const FormatReframeBodySchema = z.object({
  sequenceId: z.string().optional().describe('the sequence to plan (default: the main edit)'),
  subjects: z.record(z.string(), z.string()).optional().describe('per asset id: a motion track id of that file, or "centre"'),
  framing: z.number().min(FORMAT_FRAMING.min).max(FORMAT_FRAMING.max).default(FORMAT_FRAMING.default).describe('«כמה קרוב»: 1 = cover exactly, up to 1.5'),
  clipIds: z.array(z.string()).min(1).max(MAX_FORMAT_PLAN_OPS).optional().describe('plan only these clips (a long film is planned in parts)'),
}).strict();
export type FormatReframeBody = z.infer<typeof FormatReframeBodySchema>;

/**
 * Warnings of a plan (each with clipId; wording in i18n subject.warn.*). Version 1 has no stale_track and no track lists (cut).
 * rotated / follow / backdrop: the clip is skipped and keeps what it has (C7: warn and continue).
 */
export const FORMAT_REFRAME_WARNINGS = ['clip_centred', 'still_centred', 'track_mostly_lost', 'format_contain', 'rotated_skipped', 'follow_skipped', 'backdrop_skipped', 'master_animation_replaced'] as const;
export type FormatReframeWarningCode = (typeof FORMAT_REFRAME_WARNINGS)[number];
export interface FormatReframeWarning { code: FormatReframeWarningCode; clipId: string; details: Record<string, unknown> }
/** One clip of the plan: where its subject came from and how many keys each axis got (0 = fixed position). */
export interface FormatReframeShot { clipId: string; source: 'track' | 'centre'; motionTrackId: string | null; xKeys: number; yKeys: number; heldFrames: number }
/** The plan route's and MCP plan_format_reframe's answer. The client or agent applies `operations` as ONE transaction (one undo). */
export interface FormatReframePlanView { revision: number; sequenceId: string; variantId: string; operations: OpCall[]; shots: FormatReframeShot[]; warnings: FormatReframeWarning[]; note: string }
/** The pure planner's result (no revision: the route adds it). */
export interface FormatReframePlan { operations: OpCall[]; shots: FormatReframeShot[]; warnings: FormatReframeWarning[] }

/** Route and MCP refusals of the plan (status, code, English sentence, next step; Hebrew in HE_SUBJECT). */
export const SUBJECT_ROUTE_REFUSALS = {
  notBuilt: { status: 501, code: 'subject_not_built', message: () => 'following the subject in a format is not built in this build yet', hint: 'Nothing was changed. Set a fixed position in the format (set_variant_override).' },
  notFormat: { status: 404, code: 'not_found', message: (id: string) => `format variant ${id} not found`, hint: 'List the formats (list_variants) and pass one of their ids.' },
  planTooLarge: { status: 422, code: 'plan_too_large', message: (n: number, max: number) => `the plan needs ${n} operations; at most ${max} fit one undoable step`, hint: 'Pass clipIds to plan the film in parts, and apply each part.' },
  cap: { status: 422, code: 'format_keys_cap', message: (n: number, max: number) => `the formats would hold ${n} position keys; at most ${max} in the whole project`, hint: 'Remove the keys of a format you no longer need («ביטול העקיבה»), or plan fewer clips.' },
  badSubject: { status: 422, code: 'subject_track_invalid', message: (assetId: string) => `the subject chosen for file ${assetId} is not a motion track of that file`, hint: 'Pass a motion track id of the same file (list_motion_tracks), or "centre".' },
} as const;
export type SubjectRouteRefusalKey = keyof typeof SUBJECT_ROUTE_REFUSALS;
/** The REST route (W2) and its MCP tool. Observe scope, read-only. peopleSurfaces: reader-document. */
export const SUBJECT_PLAN_ROUTE = 'POST /api/v1/projects/:id/variants/:variantId/reframe-plan' as const;
export const SUBJECT_MCP_TOOLS = ['plan_format_reframe'] as const;
/** The plan's note (the route answers it in the credential's language; Hebrew in subject.note). */
export const SUBJECT_PLAN_NOTE = 'The framing is a rule of thumb (a dead zone, a speed limit and smoothing, the numbers of the shorts planner); nobody has looked at it yet.';

/** Thrown by a pure function of this track that is not built yet (subjectReframe.ts, subjectOps.ts helpers). */
export class SubjectNotBuiltError extends Error {
  readonly code = 'subject_not_built';
  constructor(readonly fn: string) { super(`${fn}: following the subject in a format is not built in this build yet`); }
}
/** Re-exported for the planner's callers: the sample type the format planner reads from a motion track (u, v in 0..1 of the source). */
export interface SubjectSample { frame: number; u: number | null; v: number | null }
