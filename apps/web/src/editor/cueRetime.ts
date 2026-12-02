/**
 * The edge of a caption that follows the transcript, dragged on the timeline (journey audit 2026-12-02, round 3): the timeline time
 * goes through the clip that shows the phrase (its trim and speed; sourceAt) to the file's own time, and becomes ONE
 * retime_transcript_phrase. Every clip of the file that shows the phrase follows (the transcript changed, not the clip). Pure.
 */
import * as T from '@pulseframe/time';
import { clipEnd, sourceAt, type MediaClip, type OpCall, type ProjectDocument } from '@pulseframe/core';

export function cueRetimeOp(doc: ProjectDocument, assetId: string, segmentId: string, edge: 'start' | 'end', timelineTime: T.RationalTime): OpCall | null {
  const seg = doc.transcripts[assetId]?.segments.find((s) => s.id === segmentId);
  if (!seg) return null;
  const segEnd = T.add(seg.start, seg.duration);
  // the clip whose stretch of the file holds the edge being moved, forward and constant or ramped (sourceAt); reversed clips run the file backwards and are left out
  const edgeSource = edge === 'start' ? seg.start : segEnd;
  const clips = (doc.sequences[doc.mainSequenceId]?.tracks ?? []).flatMap((t) => t.clips).filter((c): c is MediaClip => c.type === 'media' && c.assetId === assetId && !c.reverse && !c.freeze);
  const clip = clips.find((c) => T.lte(c.sourceIn, edgeSource) && T.lte(edgeSource, sourceAt(c, clipEnd(c)))) ?? clips[0];
  if (!clip) return null;
  const s = sourceAt(clip, timelineTime);
  const start = edge === 'start' ? s : seg.start, end = edge === 'end' ? s : segEnd;
  if (!T.lt(start, end) || T.isNegative(start)) return null;
  return { op: 'retime_transcript_phrase', args: { assetId, segmentId, start, duration: T.sub(end, start) } };
}
