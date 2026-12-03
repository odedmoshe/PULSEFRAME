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
 * The copy-site helpers of ops.ts (overrideSites.allow.ts rows) are re-exported from subjectKeys.ts.
 */
import { assertAligned, defineOp, findClip, OpError } from './ops.ts';
import { FORMAT_KEY_PROPS, formatKeyCount, MAX_FORMAT_KEYS_TOTAL, SET_VARIANT_KEYFRAMES_DESCRIPTION, SetVariantKeyframesArgsSchema, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, type FormatKeyframes, type SetVariantKeyframesOutput, type SubjectRefusalKey, type SubjectRefusalRow } from './subjectContract.ts';

/** A refusal of this track (SUBJECT_REFUSALS): the row's code, its sentence and next step; details.why names the case. */
export function subjectRefusal<K extends SubjectRefusalKey>(key: K, details: Record<string, unknown>, ...values: Parameters<(typeof SUBJECT_REFUSALS)[K]['message']>): OpError {
  const r = SUBJECT_REFUSALS[key] as SubjectRefusalRow<unknown[]>;
  return new OpError(r.code, r.message(...values), { ...details, why: r.why }, r.hint);
}

/** shiftFormatKeys and bakeFormatKeys live in subjectKeys.ts (ops.ts calls them; no import cycle through this file's defineOp). */
export { bakeFormatKeys, shiftFormatKeys } from './subjectKeys.ts';

const own = <V>(rec: Record<string, V>, key: string): V | undefined => (Object.hasOwn(rec, key) ? rec[key] : undefined);

defineOp({
  name: 'set_variant_keyframes',
  version: 1,
  description: SET_VARIANT_KEYFRAMES_DESCRIPTION,
  args: SetVariantKeyframesArgsSchema,
  apply(d, a) {
    if (!SUBJECT_OPS_BUILT) throw subjectRefusal('notBuilt', { variantId: a.variantId, clipId: a.clipId });
    // mustVariant's sentence (ops.ts)
    const v = own(d.variants ?? {}, a.variantId);
    if (!v) throw new OpError('not_found', `variant ${a.variantId} not found`, { variantId: a.variantId }, 'get_summary lists the variants.');
    // set_variant_override's not_found sentence for the clip
    const f = findClip(d, a.clipId);
    if (!f) throw new OpError('not_found', `clip ${a.clipId} not found`, { clipId: a.clipId });
    if (f.clip.type !== 'media' || f.track.kind !== 'video') throw subjectRefusal('pictureOnly', { variantId: v.id, clipId: f.clip.id, clipType: f.clip.type, trackKind: f.track.kind });
    for (const p of FORMAT_KEY_PROPS) for (const k of a.keys?.[p] ?? []) assertAligned(d, k.time, `keys.${p} time`);
    const cur = own(v.overrides, a.clipId);
    const kf: FormatKeyframes = a.keys === null ? {} : { ...structuredClone(cur?.keyframes ?? {}) };
    if (a.keys) for (const p of FORMAT_KEY_PROPS) {
      const given = a.keys[p];
      if (given === null) delete kf[p];
      else if (given !== undefined) kf[p] = structuredClone(given);
    }
    const next = { ...cur };
    if (FORMAT_KEY_PROPS.some((p) => kf[p] !== undefined)) next.keyframes = kf; else delete next.keyframes;
    if (Object.keys(next).length === 0) delete v.overrides[a.clipId]; else v.overrides[a.clipId] = next;
    const total = formatKeyCount(d);
    if (total > MAX_FORMAT_KEYS_TOTAL) throw subjectRefusal('cap', { variantId: v.id, clipId: a.clipId, total, max: MAX_FORMAT_KEYS_TOTAL }, total, MAX_FORMAT_KEYS_TOTAL);
    const output: SetVariantKeyframesOutput = { keyframes: next.keyframes ?? null, total };
    const n = FORMAT_KEY_PROPS.reduce((s, p) => s + (kf[p]?.length ?? 0), 0);
    return { affectedIds: [v.id], summary: `Format ${v.name}: ${n ? `${n} position key(s) on` : 'position keys cleared from'} clip`, output: { ...output } };
  },
});
