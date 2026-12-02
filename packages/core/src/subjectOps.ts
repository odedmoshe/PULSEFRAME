/**
 * «עקבו אחרי הדמות» (wave 8 subject track; subjectContract.ts). Registered on import (index.ts). W1 owns this file after the pre-pass.
 *
 * set_variant_keyframes: until SUBJECT_OPS_BUILT it refuses notBuilt and changes nothing. The body W1 writes (subject-verify C8, C10;
 * plan §3.2), refusals in this order: mustVariant → the clip (findClip's not_found sentence) → pictureOnly (a media clip on a video
 * track; titles, drawn clips, captions, adjustment clips and sound refused) → assertAligned on every key time → the per-property list
 * replaces the stored one (null clears; an empty override is deleted, an empty `keyframes` object is deleted) → cap (formatKeyCount
 * of the document after the change > MAX_FORMAT_KEYS_TOTAL). Keys outside the clip are ACCEPTED (as master keys: a split keeps them).
 * Output SetVariantKeyframesOutput. Undo: the generic entity diff of the variant (exact).
 *
 * The helpers below are for the copy sites of ops.ts (overrideSites.allow.ts rows): W1 writes their bodies and calls them there.
 */
import * as T from '@pulseframe/time';
import { defineOp, OpError } from './ops.ts';
import { SET_VARIANT_KEYFRAMES_DESCRIPTION, SetVariantKeyframesArgsSchema, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, SubjectNotBuiltError, type SubjectRefusalKey, type SubjectRefusalRow } from './subjectContract.ts';
import type { ProjectDocument } from './schema.ts';

/** A refusal of this track (SUBJECT_REFUSALS): the row's code, its sentence and next step; details.why names the case. */
export function subjectRefusal<K extends SubjectRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof SUBJECT_REFUSALS)[K]['message']>): OpError {
  const r = SUBJECT_REFUSALS[key] as SubjectRefusalRow<unknown[]>;
  return new OpError(r.code, r.message(...values), { ...details, why: r.why }, r.hint);
}

/** Shift every format's keys of this clip by −delta (the shiftKeyframes rule exactly: keys outside the piece are kept). W1. */
export function shiftFormatKeys(_d: ProjectDocument, _clipId: string, _delta: T.RationalTime): void {
  throw new SubjectNotBuiltError('shiftFormatKeys');
}
/**
 * The held clip of a freeze (ops.ts freeze_frame): sample every format's keys of `fromClipId` at clip-local `local` into that format's
 * static override x/y/scale of `toClipId` and drop the keys there, as transformAt bakes the master keys. W1.
 */
export function bakeFormatKeys(_d: ProjectDocument, _fromClipId: string, _toClipId: string, _local: T.RationalTime): void {
  throw new SubjectNotBuiltError('bakeFormatKeys');
}

defineOp({
  name: 'set_variant_keyframes',
  version: 1,
  description: SET_VARIANT_KEYFRAMES_DESCRIPTION,
  args: SetVariantKeyframesArgsSchema,
  apply(_d, a) {
    if (!SUBJECT_OPS_BUILT) throw subjectRefusal('notBuilt', { variantId: a.variantId, clipId: a.clipId });
    throw subjectRefusal('notBuilt', { variantId: a.variantId, clipId: a.clipId }); // W1 replaces this line with the body above
  },
});
