/**
 * The copy-site helpers of «עקבו אחרי הדמות» (wave 8 subject; subjectContract.ts, overrideSites.allow.ts). Kept apart from
 * subjectOps.ts with no runtime import of ops.ts, because ops.ts calls them and subjectOps.ts registers an op at import time
 * (an ops.ts → subjectOps.ts import would run defineOp before the registry exists). subjectOps.ts re-exports them.
 */
import * as T from '@pulseframe/time';
import { sampleKeyframes, TRANSFORM_RANGE } from './animation.ts';
import { FORMAT_KEY_PROPS } from './subjectContract.ts';
import type { ProjectDocument } from './schema.ts';

const own = <V>(rec: Record<string, V>, key: string): V | undefined => (Object.hasOwn(rec, key) ? rec[key] : undefined);

/**
 * Shift every format's keys of this clip by −delta: the shiftKeyframes rule exactly (animation.ts) — every key moves, keys that land
 * outside the piece are kept. Call it beside each shiftKeyframes site, after copyOverrides for a right piece.
 */
export function shiftFormatKeys(d: ProjectDocument, clipId: string, delta: T.RationalTime): void {
  for (const v of Object.values(d.variants ?? {})) {
    const kf = own(v.overrides, clipId)?.keyframes;
    if (!kf) continue;
    for (const p of FORMAT_KEY_PROPS) { const keys = kf[p]; if (keys) kf[p] = keys.map((k) => ({ ...k, time: T.sub(k.time, delta) })); }
  }
}

/**
 * The held clip of a freeze (ops.ts freeze_frame): every format's keys of `fromClipId`, sampled at clip-local `local`, become that
 * format's static override x/y/scale of `toClipId`, and the keys are dropped there — as transformAt(src, a.at) bakes the master keys
 * into the held clip's transform. Run after copyOverrides(from → to); an override the copy did not make is cloned from `from`.
 */
export function bakeFormatKeys(d: ProjectDocument, fromClipId: string, toClipId: string, local: T.RationalTime): void {
  for (const v of Object.values(d.variants ?? {})) {
    const src = own(v.overrides, fromClipId);
    if (!src?.keyframes) continue;
    const to = own(v.overrides, toClipId) ?? (v.overrides[toClipId] = structuredClone(src));
    const baked: Partial<Record<(typeof FORMAT_KEY_PROPS)[number], number>> = {};
    for (const p of FORMAT_KEY_PROPS) { const keys = src.keyframes[p]; if (keys?.length) baked[p] = sampleKeyframes(keys, local, TRANSFORM_RANGE[p]); }
    if (Object.keys(baked).length) to.transform = { ...to.transform, ...baked };
    delete to.keyframes;
  }
}
