/**
 * freeze_frame holds the keyed overlays that cross its point (audit 2026-12-02, decision D4). A title, drawing, effect clip or caption
 * that crosses the point stays up through the hold (it is lengthened, one clip stays one clip); its keyed channels — transform keys
 * and effect parameter keys — hold their value there: a key at the point with the value sampled there (the easing segment it falls in
 * divided by curves.ts splitSegment: exact for linear, hold and the cubic curves gentle, sharp and the custom bezier; ease-in and ease-out
 * are divided through their cubic handles, within float rounding but flagged approximate by splitSegment's bit-exact check; approximate for
 * ease-in-out, smooth, bounce and spring, and where a divided handle had to be clamped; the output lists them), a second
 * key with the same value at the end of the hold, and every later key later by the hold's length.
 */
import * as T from '@pulseframe/time';
import { effectParamRange, TRANSFORM_RANGE } from './animation.ts';
import { splitSegment } from './curves.ts';
import { ANIMATABLE, type Clip, type Keyframe } from './schema.ts';
import type { ValueRange } from './keyframe.ts';

/** One channel held at clip-local `at` for `len`; `exact` false when a curve could only be approximated. */
export function holdChannel(keys: readonly Keyframe[], at: T.RationalTime, len: T.RationalTime, rate: T.Rate, range: ValueRange): { keys: Keyframe[]; exact: boolean } {
  if (!keys.length) return { keys: [...keys], exact: true };
  const later = (k: Keyframe): Keyframe => ({ ...k, time: T.add(k.time, len) });
  // before the first key the first value holds, after the last the last: moving the later keys is the whole hold
  if (!T.lt(keys[0]!.time, at)) return { keys: keys.map(later), exact: true };
  if (!T.lt(at, keys[keys.length - 1]!.time)) return { keys: [...keys], exact: true };
  let list: readonly Keyframe[] = keys, exact = true;
  if (!keys.some((k) => T.eq(k.time, at))) { const s = splitSegment(keys, at, rate, range); list = s.keys; exact = s.exact; }
  const i = list.findIndex((k) => T.eq(k.time, at)), key = list[i]!;
  // the key at the point holds its value through the hold (a straight line between equal values is flat); the key at the end of
  // the hold carries the curve the point's key had, so what follows is drawn as before, later
  const flat: Keyframe = { time: key.time, value: key.value, easing: 'linear' };
  return { keys: [...list.slice(0, i), flat, later(key), ...list.slice(i + 1).map(later)], exact };
}
/** Hold every keyed channel of `clip` at clip-local `at` for `len`. Returns the channels that could only be approximated. */
export function holdClipKeys(clip: Clip, at: T.RationalTime, len: T.RationalTime, rate: T.Rate): string[] {
  const approximate: string[] = [];
  if (clip.keyframes) for (const p of ANIMATABLE) {
    const keys = clip.keyframes[p];
    if (!keys?.length) continue;
    const r = holdChannel(keys, at, len, rate, TRANSFORM_RANGE[p]);
    clip.keyframes[p] = r.keys;
    if (!r.exact) approximate.push(p);
  }
  for (const fx of clip.type === 'caption' ? [] : clip.effects ?? []) for (const [param, keys] of Object.entries(fx.keyframes ?? {})) {
    if (!keys.length) continue;
    const r = holdChannel(keys, at, len, rate, effectParamRange(fx.type, param));
    fx.keyframes![param] = r.keys;
    if (!r.exact) approximate.push(`${fx.type}.${param}`);
  }
  return approximate;
}
