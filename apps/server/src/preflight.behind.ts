/**
 * Preflight rows of «מאחורי הדמות» (wave 8 behind; core subject.ts BEHIND_PREFLIGHT_CODES, severities and English messages; Hebrew in
 * packages/i18n/src/behind.ts `behind.preflight.*`). LEAD STUB (pre-pass): the signature is final, the body is W1's (behind-w1.md).
 * Until W1 builds it (BEHIND_PREFLIGHT_BUILT) it lists nothing, and preflight.ts's scope sentence does not name it.
 *
 * The rule (verifier C13): the FRAME WALK of trackingIssues (preflight.ts) — only the tracks of behind clips, of pictures with a
 * subject and of the pictures between them are kept; the frames of the behind clips' spans are evaluated once each, in order; each
 * frame reads `layer.behind` and the pictures' `subject` (engine behind.ts markBehind and resolveSubject), never interval arithmetic:
 *  - behind_no_subject: a behind overlay with no `behind` mark on the frame and no picture under it whose subject is merely inactive or
 *    in a transition (those have their own rows) — every frame the title shows in front for lack of a subject;
 *  - behind_in_transition: a picture under it with an active subject is in a transition there (C6);
 *  - subject_track_loss: a picture under it has a tracked subject that is inactive there (C5);
 *  - behind_covered: a picture between a subject picture of `under` and the overlay has opacity < 1, a mask or a blend mode (C2);
 *  - subject_masked: a subject picture of `under` has a mask and the placed outline reaches past it (C1).
 * Ranges are timeline frames [start, end); at most MAX_TRACK_RUNS ranges per clip and code, then one summing row (as trackingIssues).
 * Every row: severity 'warning' (BEHIND_PREFLIGHT_SEVERITY), ids [overlay clip id, picture clip id(s), motion track id where one],
 * message BEHIND_PREFLIGHT_MESSAGES[code](name(clip), frames(a, b)), no fix (each needs judgement).
 */
import * as T from '@pulseframe/time';
import { BEHIND_PREFLIGHT_MESSAGES, BEHIND_PREFLIGHT_SEVERITY, drawnName, type BehindPreflightCode, type Clip, type Mask, type ProjectDocument, type ResolvedSubject } from '@pulseframe/core';
import { evaluate, type ImageLayer, type Layer, type VideoLayer } from '@pulseframe/engine';
import type { PreflightIssue } from './preflight.ts';

/** True once W1 has built behindIssues. */
export const BEHIND_PREFLIGHT_BUILT = true;
/** Ranges listed per clip and code; any more are summed in one further row (the same number as preflight.ts trackingIssues). */
export const MAX_BEHIND_RUNS = 20;
const frames = (a: number, b: number) => (b - a === 1 ? `frame ${a}` : `frames ${a}–${b - 1}`);
type Picture = VideoLayer | ImageLayer;
const isPicture = (l: Layer): l is Picture => l.kind === 'video' || l.kind === 'image';

/**
 * subject_masked, a geometric rule of thumb (stated, not measured): the outline's vertices against the picture's own mask, both in
 * the picture's layer units (a rounded corner is tested in the picture's own pixels). Not mask: never. Mask: a vertex outside it.
 * Inverted mask: a vertex inside it, or the mask's centre inside the outline. The mask's feather is not counted, and for a
 * stabilised picture the shape follows the content while the mask stays on the picture's rectangle (a small drift not counted).
 */
export function outlinePastMask(polygon: readonly (readonly [number, number])[], mask: Mask, w: number, h: number): boolean {
  if (!polygon.length) return false;
  const inside = (px: number, py: number): boolean => {
    const dx = px - mask.x, dy = py - mask.y, hw = mask.width / 2, hh = mask.height / 2;
    if (mask.shape === 'ellipse') return (dx / hw) ** 2 + (dy / hh) ** 2 <= 1;
    if (Math.abs(dx) > hw || Math.abs(dy) > hh) return false;
    const r = (mask.radius * Math.min(mask.width * w, mask.height * h)) / 2; // look.ts drawMaskShape: roundRect in layer pixels
    const ex = Math.abs(dx) * w - (hw * w - r), ey = Math.abs(dy) * h - (hh * h - r);
    return r <= 0 || ex <= 0 || ey <= 0 || ex * ex + ey * ey <= r * r;
  };
  if (!mask.invert) return polygon.some(([x, y]) => !inside(x, y));
  if (polygon.some(([x, y]) => inside(x, y))) return true;
  let c = false; // even-odd: is the mask's centre inside the outline
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!, [xj, yj] = polygon[j]!;
    if (yi > mask.y !== yj > mask.y && mask.x < ((xj - xi) * (mask.y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** A picture between the subject and the overlay that its own rectangle × opacity does not describe (C2): see-through, masked, blended, dissolving, or a still with transparency. */
function seeThrough(doc: ProjectDocument, l: Picture): boolean {
  if (l.transform.opacity < 1 || l.mask || (l.blend && l.blend !== 'normal') || l.transition) return true;
  return l.kind === 'image' && !!(Object.hasOwn(doc.assets, l.assetId) && doc.assets[l.assetId]!.image?.hasAlpha);
}

export function behindIssues(doc: ProjectDocument, rate: { num: number; den: number }): PreflightIssue[] {
  const seq = doc.sequences[doc.mainSequenceId];
  if (!seq) return [];
  const fi = (t: T.RationalTime) => T.frameIndexAt(t, rate);
  // the behind overlays (on drawn tracks only: a hidden track is not drawn, so it shows nothing in front either)
  const overlays = new Map<string, Clip>();
  let top = -1, lowestSubject = Infinity;
  seq.tracks.forEach((track, ti) => {
    if (track.hidden) return;
    for (const c of track.clips) {
      if ((c.type === 'text' || c.type === 'drawn') && c.behind) { overlays.set(c.id, c); top = Math.max(top, ti); }
      if (track.kind === 'video' && c.type === 'media' && c.subject) lowestSubject = Math.min(lowestSubject, ti);
    }
  });
  if (!overlays.size) return [];
  // the tracks that can matter: the overlays' own, and the picture tracks from the lowest one with a subject up to the top overlay
  const keep = seq.tracks.filter((t, ti) => t.clips.some((c) => overlays.has(c.id)) || (t.kind === 'video' && ti >= lowestSubject && ti < top));
  const only: ProjectDocument = { ...doc, sequences: { ...doc.sequences, [doc.mainSequenceId]: { ...seq, tracks: keep } } };
  const spans = [...overlays.values()].map((c) => [fi(c.start), fi(T.add(c.start, c.duration))] as [number, number]).sort((a, b) => a[0] - b[0]);
  const runs = new Map<string, { code: BehindPreflightCode; clipId: string; ids: Set<string>; ranges: [number, number][] }>();
  const mark = (code: BehindPreflightCode, clipId: string, f: number, ids: (string | null | undefined)[]) => {
    const key = `${code}|${clipId}`;
    let r = runs.get(key);
    if (!r) runs.set(key, (r = { code, clipId, ids: new Set([clipId]), ranges: [] }));
    for (const id of ids) if (id) r.ids.add(id);
    const last = r.ranges.at(-1);
    if (last && last[1] === f) last[1] = f + 1;
    else if (!last || last[1] < f) r.ranges.push([f, f + 1]);
  };
  const subjectClip = (clipId: string) => { const c = seq.tracks.flatMap((t) => t.clips).find((x) => x.id === clipId); return c?.type === 'media' ? c : undefined; };
  const trackOf = (clipId: string) => subjectClip(clipId)?.subject?.motionTrackId ?? null;
  let cursor = -1;
  for (const [a, b] of spans)
    for (let f = Math.max(a, cursor); f < b; f++) {
      cursor = f + 1;
      const g = evaluate(only, T.frameTime(f, rate));
      g.layers.forEach((l, i) => {
        if ((l.kind !== 'text' && l.kind !== 'drawn') || !overlays.has(l.clipId)) return;
        const below = g.layers.slice(0, i).map((p, j) => [p, j] as const).filter((x): x is readonly [Picture, number] => isPicture(x[0]) && !!x[0].subject);
        const inTransition = below.filter(([p]) => p.subject!.active && p.transition);
        const lost = below.filter(([p]) => !p.subject!.active);
        for (const [p] of inTransition) mark('behind_in_transition', l.clipId, f, [p.clipId]);
        for (const [p] of lost) mark('subject_track_loss', l.clipId, f, [p.clipId, trackOf(p.clipId)]);
        if (!l.behind) { if (!inTransition.length && !lost.length) mark('behind_no_subject', l.clipId, f, []); return; }
        for (const j of l.behind.under) {
          const p = g.layers[j] as Picture;
          for (let k = j + 1; k < i; k++) { const q = g.layers[k]!; if (isPicture(q) && seeThrough(only, q)) mark('behind_covered', l.clipId, f, [p.clipId, q.clipId]); }
          if (p.mask && outlinePastMask((p.subject as ResolvedSubject).polygon, p.mask, p.sourceWidth, p.sourceHeight)) mark('subject_masked', l.clipId, f, [p.clipId, trackOf(p.clipId)]);
        }
      });
    }
  const name = (c: Clip) => (c.type === 'text' ? `the title "${c.text.slice(0, 30)}"` : c.type === 'drawn' ? `the ${drawnName(c.drawn).en.toLowerCase()}` : c.id);
  const out: PreflightIssue[] = [];
  for (const r of runs.values()) {
    const c = overlays.get(r.clipId)!;
    for (const [a, b] of r.ranges.slice(0, MAX_BEHIND_RUNS))
      out.push({ code: r.code, severity: BEHIND_PREFLIGHT_SEVERITY[r.code], message: BEHIND_PREFLIGHT_MESSAGES[r.code](name(c), frames(a, b)), ids: [...r.ids], range: { startFrame: a, endFrame: b } });
    if (r.ranges.length > MAX_BEHIND_RUNS) {
      const more = r.ranges.slice(MAX_BEHIND_RUNS);
      out.push({ code: r.code, severity: BEHIND_PREFLIGHT_SEVERITY[r.code], message: `${more.length} more stretch(es) of the same on ${name(c)}, ${more.reduce((n, [x, y]) => n + y - x, 0)} frame(s) in all, from frame ${more[0]![0]} to frame ${more.at(-1)![1] - 1}`, ids: [...r.ids] });
    }
  }
  return out;
}
