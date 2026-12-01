/**
 * Caption tracks that show the same thing (owner report 2026-12-01: three caption lanes with the same cues). One rule, read by
 * add_caption_track (reuse instead of adding a copy), remove_duplicate_caption_tracks (the one undoable clean-up) and the editor
 * (the «איחוד כתוביות כפולות» line). Pure: no document is changed here.
 *
 * Two caption tracks are copies of each other when
 *  - both show a transcript and follow the same track (the same linkedTrackId, or both none): their words come from the same
 *    transcript at the same times, so the cues are the same; or
 *  - both hold cues of their own and the cues are identical (same text, start and duration, in order), at least one cue.
 */
import * as T from '@pulseframe/time';
import type { Sequence, Track } from './schema.ts';

const isCaption = (t: Track) => t.kind === 'caption' && !!t.caption;

/** The transcript caption track of `seq` that a new transcript track following `linkedTrackId` would copy, if any (first one). */
export function sameTranscriptTrack(seq: Sequence, linkedTrackId: string | null): Track | undefined {
  const all = seq.tracks.filter((t) => isCaption(t) && t.caption!.mode === 'transcript');
  // no link asked: any transcript track already shows the transcript of what plays; a link asked: one following that track, or none
  return linkedTrackId === null ? all.find((t) => !t.hidden) ?? all[0] : all.find((t) => t.caption!.linkedTrackId === linkedTrackId);
}

const sameCues = (a: Track, b: Track) => a.clips.length > 0 && a.clips.length === b.clips.length && a.clips.every((c, i) => {
  const o = b.clips[i]!;
  return c.type === 'caption' && o.type === 'caption' && c.text === o.text && T.eq(c.start, o.start) && T.eq(c.duration, o.duration);
});

export interface CaptionDuplicateGroup {
  /** The track that stays: the first visible one in track order, else the first. Its style and name are kept. */
  keep: string;
  /** The copies, in track order. */
  copies: string[];
}

/** Groups of caption tracks of `seq` that show the same thing; each group has a track to keep and at least one copy. */
export function duplicateCaptionGroups(seq: Sequence): CaptionDuplicateGroup[] {
  const groups: Track[][] = [];
  for (const t of seq.tracks) {
    if (!isCaption(t)) continue;
    const g = groups.find((x) => {
      const h = x[0]!;
      if (h.caption!.mode !== t.caption!.mode) return false;
      return t.caption!.mode === 'transcript' ? h.caption!.linkedTrackId === t.caption!.linkedTrackId : sameCues(h, t);
    });
    if (g) g.push(t); else groups.push([t]);
  }
  return groups.filter((g) => g.length > 1).map((g) => {
    const keep = g.find((t) => !t.hidden) ?? g[0]!;
    return { keep: keep.id, copies: g.filter((t) => t !== keep).map((t) => t.id) };
  });
}
