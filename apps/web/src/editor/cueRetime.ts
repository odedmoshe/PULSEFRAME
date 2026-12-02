/**
 * The edge of a caption that follows the transcript, dragged on the timeline (journey audit 2026-12-02, round 3): the timeline time
 * goes through the clip that shows the phrase (its trim and speed; sourceAt) to the file's own time, and becomes ONE
 * retime_transcript_phrase. Every clip of the file that shows the phrase follows (the transcript changed, not the clip). Pure.
 */
import * as T from '@pulseframe/time';
import { clipEnd, sourceAt, type MediaClip, type OpCall, type ProjectDocument } from '@pulseframe/core';

/** The phrase, its edge in the file's time, and the clip whose stretch of the file holds that edge (forward, constant or ramped; reversed and frozen clips are left out). */
function edgeClip(doc: ProjectDocument, assetId: string, segmentId: string, edge: 'start' | 'end') {
  const seg = doc.transcripts[assetId]?.segments.find((s) => s.id === segmentId);
  if (!seg) return null;
  const segEnd = T.add(seg.start, seg.duration);
  const edgeSource = edge === 'start' ? seg.start : segEnd;
  const clips = (doc.sequences[doc.mainSequenceId]?.tracks ?? []).flatMap((t) => t.clips).filter((c): c is MediaClip => c.type === 'media' && c.assetId === assetId && !c.reverse && !c.freeze);
  const clip = clips.find((c) => T.lte(c.sourceIn, edgeSource) && T.lte(edgeSource, sourceAt(c, clipEnd(c)))) ?? clips[0];
  return clip ? { seg, segEnd, edgeSource, clip } : null;
}

export function cueRetimeOp(doc: ProjectDocument, assetId: string, segmentId: string, edge: 'start' | 'end', timelineTime: T.RationalTime): OpCall | null {
  const e = edgeClip(doc, assetId, segmentId, edge);
  if (!e) return null;
  const { seg, segEnd, clip } = e;
  const s = sourceAt(clip, timelineTime);
  const start = edge === 'start' ? s : seg.start, end = edge === 'end' ? s : segEnd;
  if (!T.lt(start, end) || T.isNegative(start)) return null;
  return { op: 'retime_transcript_phrase', args: { assetId, segmentId, start, duration: T.sub(end, start) } };
}

/**
 * The keyboard pair beside the drag (whole-system audit 2026-12-02, follow-up round, P3): move a chosen cue's start or end by
 * `frames` timeline frames (negative: earlier), through cueRetimeOp, so the drag and the keys make the same one op. The edge's
 * timeline frame is the frame of the clip whose file time is nearest the edge (sourceAt is monotone on a forward clip: a binary
 * search, exact through trim, speed and ramps). Null when the move would cross the other edge or no clip shows the phrase.
 */
export function cueNudgeOp(doc: ProjectDocument, assetId: string, segmentId: string, edge: 'start' | 'end', frames: number): OpCall | null {
  const e = edgeClip(doc, assetId, segmentId, edge);
  if (!e) return null;
  const rate = doc.settings.frameRate;
  const first = T.frameIndexAt(e.clip.start, rate), last = Math.max(first, T.frameIndexAt(clipEnd(e.clip), rate));
  // smallest frame whose file time reaches the edge
  let lo = first, hi = last;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (T.lt(sourceAt(e.clip, T.frameTime(mid, rate)), e.edgeSource)) lo = mid + 1; else hi = mid; }
  let at = lo;
  if (at > first) {
    // exact comparison: the frame before lies below the edge, this one at or above it; the nearer one wins (ties: this one)
    const below = T.sub(e.edgeSource, sourceAt(e.clip, T.frameTime(at - 1, rate))), above = T.sub(sourceAt(e.clip, T.frameTime(at, rate)), e.edgeSource);
    if (T.lt(below, above)) at -= 1;
  }
  const target = at + frames;
  if (target < 0) return null;
  return cueRetimeOp(doc, assetId, segmentId, edge, T.frameTime(target, rate));
}

/** Words of the eight cue-edge commands (the palette and the shortcuts list). Hebrew: nouns of action, no gendered forms. */
export const CUE_NUDGE_STRINGS = {
  he: { startEarlier: 'תחילת הכתובית: פריים מוקדם יותר', startLater: 'תחילת הכתובית: פריים מאוחר יותר', endEarlier: 'סוף הכתובית: פריים מוקדם יותר', endLater: 'סוף הכתובית: פריים מאוחר יותר',
    startEarlier5: 'תחילת הכתובית: 5 פריימים מוקדם יותר', startLater5: 'תחילת הכתובית: 5 פריימים מאוחר יותר', endEarlier5: 'סוף הכתובית: 5 פריימים מוקדם יותר', endLater5: 'סוף הכתובית: 5 פריימים מאוחר יותר' },
  en: { startEarlier: 'Caption start one frame earlier', startLater: 'Caption start one frame later', endEarlier: 'Caption end one frame earlier', endLater: 'Caption end one frame later',
    startEarlier5: 'Caption start five frames earlier', startLater5: 'Caption start five frames later', endEarlier5: 'Caption end five frames earlier', endLater5: 'Caption end five frames later' },
} as const;
/** The chords: Alt+, / Alt+. move the start, Ctrl+, / Ctrl+. the end (, earlier, . later, as the cut loupe rolls); with Shift, five frames. */
export const CUE_NUDGE_KEYS = [
  { id: 'cue.startEarlier', edge: 'start', frames: -1, key: 'Alt+Comma', word: 'startEarlier' },
  { id: 'cue.startLater', edge: 'start', frames: 1, key: 'Alt+Period', word: 'startLater' },
  { id: 'cue.startEarlier5', edge: 'start', frames: -5, key: 'Alt+Shift+Comma', word: 'startEarlier5' },
  { id: 'cue.startLater5', edge: 'start', frames: 5, key: 'Alt+Shift+Period', word: 'startLater5' },
  { id: 'cue.endEarlier', edge: 'end', frames: -1, key: 'Mod+Comma', word: 'endEarlier' },
  { id: 'cue.endLater', edge: 'end', frames: 1, key: 'Mod+Period', word: 'endLater' },
  { id: 'cue.endEarlier5', edge: 'end', frames: -5, key: 'Mod+Shift+Comma', word: 'endEarlier5' },
  { id: 'cue.endLater5', edge: 'end', frames: 5, key: 'Mod+Shift+Period', word: 'endLater5' },
] as const;
