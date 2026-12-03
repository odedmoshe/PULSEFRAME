/**
 * Soft start and end of an effect clip (an adjustment clip, ADR-0016): its opacity is the strength of its effects (the engine's
 * adjustment pass mixes by it, evaluate.ts adjustLayer), so a soft start is opacity keys rising from 0 and a soft end keys falling
 * to 0. ONE replace_clip_keyframes writes the whole opacity list; both 0 clears it (the clip keeps its opacity).
 */
import * as T from '@pulseframe/time';
import type { Clip, OpCall, ProjectDocument, Track } from '@pulseframe/core';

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

// ---------- what the effect clip acts on (core AdjustmentTargetSchema; the engine's AdjustLayer.only) ----------
export type EffectTargetMode = 'all' | 'track' | 'clip';
/** Why a limited effect clip draws nothing now: its clip or lane is gone, or its clip does not play in the effect clip's time. */
export type EffectTargetMissing = 'gone' | 'outside' | 'lane_gone' | null;
export interface EffectTargetView {
  mode: EffectTargetMode;
  /** The picture and title lanes under the effect lane, topmost first (the picker of «שורה אחת»), plus the chosen one if it is elsewhere. */
  lanes: { id: string; track: Track }[];
  /** The picture, title and drawn clips on those lanes that play during the effect clip, topmost lane first (the picker of «קליפ אחד»), plus the chosen one if it is elsewhere. */
  clips: { id: string; track: Track; clip: Clip }[];
  /** The chosen track or clip id (mode track / clip). */
  chosen: string | null;
  /** Present when the chosen clip was divided by an edit and the effect follows its parts: how many parts are left (D2). */
  parts?: number;
  missing: EffectTargetMissing;
}
const visualLane = (t: Track) => t.kind === 'video' || t.kind === 'text';
const visualClip = (c: Clip) => c.type === 'media' || c.type === 'text' || c.type === 'drawn';
const during = (c: Clip, a: Clip) => T.lt(c.start, T.add(a.start, a.duration)) && T.lt(a.start, T.add(c.start, c.duration));

/** The inspector's view of an effect clip's target in `doc` (its main sequence holds the clip); null for any other clip. */
export function effectTargetView(doc: ProjectDocument, clip: Clip): EffectTargetView | null {
  if (clip.type !== 'adjustment') return null;
  const tracks = Object.values(doc.sequences).map((s) => s.tracks).find((ts) => ts.some((t) => t.clips.some((c) => c.id === clip.id))) ?? [];
  const at = tracks.findIndex((t) => t.clips.some((c) => c.id === clip.id));
  const under = tracks.slice(0, Math.max(0, at)).filter(visualLane).reverse();
  const lanes = under.map((track) => ({ id: track.id, track }));
  const clips = under.flatMap((track) => track.clips.filter((c) => visualClip(c) && during(c, clip)).map((c) => ({ id: c.id, track, clip: c })));
  const tg = clip.target;
  if (!tg) return { mode: 'all', lanes, clips, chosen: null, missing: null };
  if ('trackId' in tg) {
    const t = tracks.find((x) => x.id === tg.trackId);
    if (t && !lanes.some((l) => l.id === t.id)) lanes.push({ id: t.id, track: t });
    return { mode: 'track', lanes, clips, chosen: tg.trackId, missing: t ? null : 'lane_gone' };
  }
  // {clipIds}: the parts of one clip an edit divided (core StoredAdjustmentTargetSchema, D2); the picker shows the part that plays
  // during the effect clip (else the first part that is left), and `parts` counts the parts that are left
  const ids = 'clipIds' in tg ? tg.clipIds : [tg.clipId];
  const all = tracks.flatMap((track) => track.clips.map((c) => ({ id: c.id, track, clip: c })));
  const live = ids.map((id) => all.find((x) => x.id === id)).filter((x): x is NonNullable<typeof x> => !!x);
  const hit = live.find((x) => during(x.clip, clip)) ?? live[0];
  if (hit && !clips.some((c) => c.id === hit.id)) clips.push(hit);
  return { mode: 'clip', lanes, clips, chosen: hit?.id ?? ids[0]!, missing: !hit ? 'gone' : live.some((x) => during(x.clip, clip)) ? null : 'outside', ...(live.length > 1 ? { parts: live.length } : {}) };
}

/**
 * The ONE set_adjustment_target that gives the effect clip `mode` (with `id`, or the first lane / clip of the picker); null when
 * nothing would change or there is nothing to choose (`why` says which).
 */
export function effectTargetOp(doc: ProjectDocument, clip: Clip, mode: EffectTargetMode, id?: string): OpCall | null | { why: 'nolane' | 'noclip' } {
  const v = effectTargetView(doc, clip);
  if (!v) return null;
  if (mode === 'all') return v.mode === 'all' ? null : { op: 'set_adjustment_target', args: { clipId: clip.id, target: null } };
  const pick = id ?? (mode === v.mode && v.chosen ? v.chosen : (mode === 'track' ? v.lanes[0]?.id : v.clips[0]?.id));
  if (!pick) return { why: mode === 'track' ? 'nolane' : 'noclip' };
  if (mode === v.mode && pick === v.chosen) return null;
  return { op: 'set_adjustment_target', args: { clipId: clip.id, target: mode === 'track' ? { trackId: pick } : { clipId: pick } } };
}
