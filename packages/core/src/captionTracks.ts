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
import type { CaptionStyle, Sequence, Track } from './schema.ts';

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

/**
 * Per-caption style (owner 2026-12-01: «clicking a word/caption on the picture should open all style options for what I picked»).
 * A cue of a manual track keeps its own fields on the clip (`style`, so they move, split and copy with it); a caption of a transcript
 * track keeps them on the track by phrase (`caption.cueStyles[segmentId]`, the phrase being what a click picks). The ONE rule of what
 * a caption wears: its own fields over the track's style (which a format may already have changed, variants.ts). The engine
 * (captions.ts) and the editor read it here.
 */
export function cueStyleOverride(track: Track, cueId: string): Partial<CaptionStyle> | undefined {
  if (!track.caption) return undefined;
  if (track.caption.mode === 'transcript') return track.caption.cueStyles?.[cueId];
  const c = track.clips.find((x) => x.id === cueId);
  return c?.type === 'caption' ? c.style : undefined;
}
/** The style a caption of `track` wears: the track's style with the caption's own fields over it. Same object when it has none. */
export function captionStyleFor(track: Track, cueId: string): CaptionStyle {
  const base = track.caption!.style;
  const own = cueStyleOverride(track, cueId);
  return own ? { ...base, ...own } : base;
}
/** Every caption of `track` that has fields of its own: cue clip ids (manual) or segment ids (transcript), with those fields. */
export function cueStyleOverrides(track: Track): { cueId: string; style: Partial<CaptionStyle> }[] {
  if (!track.caption) return [];
  if (track.caption.mode === 'transcript') return Object.entries(track.caption.cueStyles ?? {}).map(([cueId, style]) => ({ cueId, style }));
  return track.clips.flatMap((c) => (c.type === 'caption' && c.style ? [{ cueId: c.id, style: c.style }] : []));
}
