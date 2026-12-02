/**
 * The clip-local clock of a clip's content (audit 2026-12-02, decision D1). Three things a clip draws read a clock that starts at the
 * clip's start (found in the engine, nothing else does): a title's loop animation (textAnimation.ts unitPose, phase), a confetti burst
 * (overlays.ts burstParticles, clip-local seconds), and the pages of a manual caption cue (captions.ts, the fraction of the cue that
 * has passed). When an edit moves a clip's start past its content (the right part of a split, a start trim, cut_range, insert_gap,
 * the crossing parts of a freeze, the parts of a speed curve) the clock moves with the content: `clockOffset` (and, for a cue, the
 * whole length its pages are spread over, `clockTotal`). Ink keeps its own payload offset (inkContract.ts: it also moves the drawing
 * time with the play speed, so the two are not merged).
 */
import * as T from '@pulseframe/time';
import { AUDIENCE_TABLE_V1 } from './audienceContract.ts';
import { captionStyleFor } from './captionTracks.ts';
import type { CaptionStyle, Clip, ProjectDocument, Track } from './schema.ts';

/** A confetti burst, enabled or not (a burst switched on later plays from where the content is). */
const hasBurst = (c: Clip) => c.type !== 'caption' && (c.effects ?? []).some((e) => e.type === 'overlay.confetti' && e.params.mode === 'burst');
/**
 * True when a manual cue shows more than one page in the master or in any format or audience version (engine captions.ts
 * captionPages: greedy pages of maxLines × maxCharsPerLine characters, words joined by one space). A one-page cue draws the same
 * at every moment, so it has no clock to keep (and its document does not change when it is cut).
 */
export function cuePages(d: ProjectDocument, track: Track, cue: Clip): boolean {
  if (cue.type !== 'caption' || !track.caption) return false;
  const words = cue.text.split(/\s+/).filter(Boolean);
  if (words.length < 2) return false;
  const length = words.reduce((n, w) => n + w.length, 0) + words.length - 1;
  const own = captionStyleFor(track, cue.id);
  const styles: Pick<CaptionStyle, 'maxLines' | 'maxCharsPerLine'>[] = [own];
  for (const v of Object.values(d.variants ?? {})) {
    const s = { ...track.caption.style, ...v.captionStyle, ...(cue.style ?? {}) };
    styles.push(s);
    if (v.audience?.profile === 'grandparents') styles.push({ maxLines: s.maxLines, maxCharsPerLine: Math.min(s.maxCharsPerLine, AUDIENCE_TABLE_V1.captionMaxCharsPerLine) });
  }
  return styles.some((s) => length > s.maxLines * s.maxCharsPerLine);
}
/** True when what the clip draws reads its clip-local clock (on `track` of `d`): only then is an offset stored. */
export function readsClock(d: ProjectDocument, track: Track, c: Clip): boolean {
  if (c.type === 'caption') return cuePages(d, track, c);
  if (c.type === 'text' && c.animation?.loop) return true;
  return hasBurst(c);
}
/** The clip's clock at clip-local time `local`: local + clockOffset. */
export const clockAt = (c: Pick<Clip, 'clockOffset'>, local: T.RationalTime): T.RationalTime => (c.clockOffset ? T.add(local, c.clockOffset) : local);
/**
 * The content of `clip` (on `track`) now starts `delta` later in it than before (a right part, a trimmed start): its clock moves by
 * `delta`. `whole` is the length the clip had before the edit (a cue keeps spreading its pages over it). Call beside shiftKeyframes.
 */
export function shiftClock(d: ProjectDocument, track: Track, clip: Clip, delta: T.RationalTime, whole: T.RationalTime): void {
  if (!readsClock(d, track, clip)) return;
  if (clip.type === 'caption') clip.clockTotal ??= T.normalize(whole);
  const next = T.add(clip.clockOffset ?? T.ZERO, delta);
  if (T.isZero(next)) delete clip.clockOffset; else clip.clockOffset = T.normalize(next);
}
/** The left part of a divided cue that pages keeps spreading its pages over the whole cue. */
export function keepPageSpan(d: ProjectDocument, track: Track, clip: Clip, whole: T.RationalTime): void {
  if (clip.type === 'caption' && cuePages(d, track, clip)) clip.clockTotal ??= T.normalize(whole);
}
