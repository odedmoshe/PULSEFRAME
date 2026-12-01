/**
 * Soft start and end of an effect clip (an adjustment clip, ADR-0016): its opacity is the strength of its effects (the engine's
 * adjustment pass mixes by it, evaluate.ts adjustLayer), so a soft start is opacity keys rising from 0 and a soft end keys falling
 * to 0. ONE replace_clip_keyframes writes the whole opacity list; both 0 clears it (the clip keeps its opacity).
 */
import * as T from '@pulseframe/time';
import type { Clip, OpCall } from '@pulseframe/core';

/** The soft start and end (in frames) the clip's opacity keys make now: 0 for an edge that does not fade from or to 0. */
export function softFades(clip: Clip, rate: T.Rate): { inF: number; outF: number } {
  const keys = clip.type === 'caption' ? [] : clip.keyframes?.opacity ?? [];
  const last = T.frameIndexAt(clip.duration, rate) - 1;
  let inF = 0, outF = 0;
  if (keys.length >= 2 && T.frameIndexAt(keys[0]!.time, rate) === 0 && keys[0]!.value === 0) inF = T.frameIndexAt(keys[1]!.time, rate);
  const k = keys.length, end = keys[k - 1];
  if (k >= 2 && end && end.value === 0 && T.frameIndexAt(end.time, rate) === last && !(k === 2 && inF > 0)) outF = last - T.frameIndexAt(keys[k - 2]!.time, rate);
  return { inF, outF };
}

/**
 * The op that gives the clip a soft start of `inF` frames and a soft end of `outF` frames (whole numbers, cut so that they fit in
 * the clip one after the other); null when nothing would change or the clip is not an effect clip.
 */
export function softFadeOps(clip: Clip, rate: T.Rate, inF: number, outF: number): OpCall | null {
  if (clip.type !== 'adjustment') return null;
  const last = T.frameIndexAt(clip.duration, rate) - 1;
  if (last < 1) return null;
  let a = Math.max(0, Math.round(inF)), b = Math.max(0, Math.round(outF));
  a = Math.min(a, last); b = Math.min(b, last - a);
  const now = softFades(clip, rate);
  if (now.inF === a && now.outF === b) return null;
  const o = clip.transform.opacity, ft = (n: number) => T.frameTime(n, rate);
  if (!a && !b) return { op: 'replace_clip_keyframes', args: { clipId: clip.id, property: 'opacity', keys: null, at: ft(now.inF) } }; // where the strength is full now
  const keys: { time: T.RationalTime; value: number; easing: 'linear' }[] = [];
  if (a) keys.push({ time: ft(0), value: 0, easing: 'linear' }, { time: ft(a), value: o, easing: 'linear' });
  if (b) { if (!a || last - b > a) keys.push({ time: ft(last - b), value: o, easing: 'linear' }); keys.push({ time: ft(last), value: 0, easing: 'linear' }); }
  return { op: 'replace_clip_keyframes', args: { clipId: clip.id, property: 'opacity', keys } };
}
