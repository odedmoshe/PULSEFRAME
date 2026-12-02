/**
 * The format planner of «עקבו אחרי הדמות» (wave 8 subject; subjectContract.ts). W2 owns this file after the pre-pass. Pure.
 *
 * What W2 builds (subject-verify C5, C7, C8, C12; plan §3.3 and §4):
 * - planFormatReframe reads `projectOutput(doc, {sequenceId, variantId})` (sequences.ts), never projectVariant alone.
 * - reframe.ts is NOT edited (C7). x: cameraPath as it is. y: cameraPath with the axes swapped
 *   (`{frame:{width:H,height:W}, source:{width:Hs,height:Ws}, samples: v…}`; fitScale is symmetric; geometry.ts puts the centre at
 *   H/2 + y·H, the same sign). trackSamplesV below is the sibling of reframe.ts trackSamples that returns v.
 * - Per visible media clip on a video track: one set_variant_keyframes with the axes that move, and ONE static set_variant_override
 *   (x/y for an axis that does not move — never null, or the master's keys would still apply — and scale = framing when ≠ 1).
 *   Warning master_animation_replaced when the clip has master x/y/scale keys.
 * - Default subject per clip: the newest motion track of its file covering ≥ SUBJECT_TRACK_MIN_COVER of the clip's source range;
 *   frames outside the track get u = null and the camera holds (no track lists, no extra tracks created). Else the centre (clip_centred).
 * - Skipped with a warning, keeping what they have: rotated clips (rotated_skipped; reframeOps throws for those, the planner must not),
 *   clips with `follow` (follow_skipped), clips under a backdrop blur (backdrop_skipped). Stills: still_centred. Contain fit with
 *   framing 1: format_contain.
 * - Refusals (SUBJECT_ROUTE_REFUSALS): planTooLarge above MAX_FORMAT_PLAN_OPS, cap when formatKeyCount after the plan exceeds
 *   MAX_FORMAT_KEYS_TOTAL, badSubject. Key times T.frameTime(j, rate): exact; values IEEE + − × ÷ only.
 */
import type { ProjectDocument } from './schema.ts';
import { SubjectNotBuiltError, type FormatReframeBody, type FormatReframePlan, type SubjectSample } from './subjectContract.ts';

/** The plan of one format of one sequence. Throws SubjectNotBuiltError until W2. */
export function planFormatReframe(_doc: ProjectDocument, _variantId: string, _body: FormatReframeBody): FormatReframePlan {
  throw new SubjectNotBuiltError('planFormatReframe');
}
/** u and v of a motion track at each source frame of a clip's used range (null where the sample is not usable; reframe.ts isUsable). */
export function trackSamplesV(_doc: ProjectDocument, _clipId: string, _motionTrackId: string): SubjectSample[] {
  throw new SubjectNotBuiltError('trackSamplesV');
}
