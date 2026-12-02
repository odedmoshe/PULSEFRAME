/**
 * Where a library file goes when it is added to the timeline: the arguments of `add_clip`, decided from the document alone.
 * No editor state and no DOM, so the decisions can be tested against the real operation.
 */
import * as T from '@pulseframe/time';
import { clipEnd, type Asset, type Clip, type ProjectDocument, type Track } from '@pulseframe/core';

type Span = Pick<Clip, 'start' | 'duration'>;

/** The length `add_clip` gives a clip of this file when none is named: the whole source cut to whole frames (a still picture gets 5 s). */
export function addedClipDuration(asset: Pick<Asset, 'kind' | 'duration'>, rate: T.Rate): T.RationalTime {
  return asset.kind === 'image' ? T.rt(5, 1) : T.frameTime(T.frameCount(asset.duration, rate), rate);
}

/**
 * True when no clip of the track overlaps [start, end). Ranges are half-open, as in the operations: a clip that ends exactly
 * at `start`, or begins exactly at `end`, only touches the range and leaves it free.
 */
export function trackFreeAt(track: { clips: readonly Span[] }, start: T.RationalTime, end: T.RationalTime): boolean {
  return !track.clips.some((c) => T.lt(c.start, end) && T.lt(start, clipEnd(c as Clip)));
}

/**
 * The sound target to name in `add_clip` for a sound that would take [start, start + duration): the target when it is free
 * there, otherwise null. A named sound track is used as given, even on top of another clip (that is how crossfades are
 * made), so an occupied target must not be named: automatic placement then finds a free sound track and never stacks.
 */
export function soundTargetIfFree(doc: ProjectDocument, targetId: string | null, start: T.RationalTime, duration: T.RationalTime): string | null {
  const track = targetId ? doc.sequences[doc.mainSequenceId]?.tracks.find((t) => t.id === targetId) : undefined;
  if (!track || track.kind !== 'audio' || track.locked) return null;
  return trackFreeAt(track, start, T.add(start, duration)) ? track.id : null;
}

const hasPicture = (a: Asset) => !!a.video || a.kind === 'image';

/**
 * The + button of a library card. A picture goes after what is already on the timeline (`appendPoint`), on the picture target;
 * a sound-only file (music, a recording) starts at the playhead. The sound (the file itself, or the linked sound of a picture
 * file) goes to the sound target only while that track is free there.
 */
export function addAssetArgs(doc: ProjectDocument, assetId: string, p: { appendPoint: T.RationalTime; playhead: T.RationalTime; videoTarget: string | null; audioTarget: string | null }): Record<string, unknown> {
  const a = doc.assets[assetId];
  const picture = !!a && hasPicture(a);
  const start = picture ? p.appendPoint : p.playhead;
  const au = a?.audio ? soundTargetIfFree(doc, p.audioTarget, start, addedClipDuration(a, doc.settings.frameRate)) : null;
  const where = picture ? { ...(p.videoTarget ? { trackId: p.videoTarget } : {}), ...(au ? { audioTrackId: au } : {}) } : au ? { trackId: au } : {};
  return { assetId, start, ...where };
}

/**
 * A library file dropped on the timeline at `start`: on the track it was dropped on when the track suits it (a picture file
 * on a picture track, a sound-only file on a sound track), otherwise on the first free track. The linked sound of a picture
 * file goes to the sound target while that track is free there. null: nothing to place (unknown file, or a colour table).
 */
export function dropAssetArgs(doc: ProjectDocument, assetId: string, p: { start: T.RationalTime; trackId: string | null; audioTarget: string | null }): Record<string, unknown> | null {
  const a = doc.assets[assetId];
  if (!a || a.kind === 'lut') return null;
  const picture = hasPicture(a);
  let tr = p.trackId ? doc.sequences[doc.mainSequenceId]?.tracks.find((t) => t.id === p.trackId) : undefined;
  // a sound dropped on a sound track that is taken there stays only as a crossfade (soundDropTrack); otherwise the nearest free one
  if (!picture && tr && !tr.locked && tr.kind === 'audio') tr = soundDropTrack(doc, tr.id, p.start, addedClipDuration(a, doc.settings.frameRate));
  const fits = !!tr && !tr.locked && tr.kind === (picture ? 'video' : 'audio');
  const au = picture && a.audio ? soundTargetIfFree(doc, p.audioTarget, p.start, addedClipDuration(a, doc.settings.frameRate)) : null;
  return { assetId, start: p.start, ...(fits ? { trackId: tr!.id } : {}), ...(au ? { audioTrackId: au } : {}) };
}

/**
 * Where a file dropped on the timeline at `start` begins (journey audit 2026-12-02). The first clip of an empty film starts at 0
 * (the empty lane says «drag the first clip here»; a drop a few pixels in must not open the film on black). On a picture track,
 * which never holds two clips at once, a drop whose range is taken moves to the nearest free place on that same track: the end of
 * a clip, or just before one; otherwise it was refused outright. A sound track may hold overlapping clips (crossfades), so a drop
 * there, beside the tracks, on a locked track or with no free place nearby stays where it was dropped.
 */
export function dropStart(doc: ProjectDocument, assetId: string, start: T.RationalTime, trackId: string | null): T.RationalTime {
  const a = doc.assets[assetId];
  if (!a || a.kind === 'lut') return start;
  const tracks = doc.sequences[doc.mainSequenceId]?.tracks ?? [];
  if (tracks.every((t) => t.clips.length === 0)) return T.ZERO;
  const tr = trackId ? tracks.find((t) => t.id === trackId) : undefined;
  if (!tr || tr.locked || tr.kind !== 'video' || !hasPicture(a)) return start;
  const duration = addedClipDuration(a, doc.settings.frameRate);
  if (trackFreeAt(tr, start, T.add(start, duration))) return start;
  const candidates = tr.clips.flatMap((c) => [clipEnd(c as Clip), T.sub(c.start, duration)]).filter((s) => !T.isNegative(s) && trackFreeAt(tr, s, T.add(s, duration)));
  const dist = (s: T.RationalTime) => { const d = T.sub(s, start); return T.isNegative(d) ? T.sub(T.ZERO, d) : d; };
  return candidates.sort((x, y) => T.cmp(dist(x), dist(y)) || T.cmp(x, y))[0] ?? start;
}

/**
 * The longest overlap a dropped sound may have with a clip on the sound track it was dropped on and still stay there, as the start
 * of a crossfade: the longest transition the editor offers (150 frames, set_transition), at the project's frame rate.
 */
export const CROSSFADE_DROP_FRAMES = 150;
/**
 * The sound track a sound-only file dropped on `trackId` at [start, start + duration) goes to (journey audit 2026-12-02, round 2).
 * It stays on that track when it is free there, or when it only overlaps the edge of the clips there by at most
 * CROSSFADE_DROP_FRAMES (a crossfade: it starts inside the end of one, or ends inside the start of one, never covers one). Otherwise
 * (music dropped over the dialogue) it goes to the nearest free unlocked sound track, by track order; with none, undefined: the
 * drop names no track and add_clip places it on a free one or a new one. Stacked over the dialogue, the dialogue's clip was hidden
 * on the lane and ripple delete was refused.
 */
export function soundDropTrack(doc: ProjectDocument, trackId: string, start: T.RationalTime, duration: T.RationalTime): Track | undefined {
  const tracks = doc.sequences[doc.mainSequenceId]?.tracks ?? [];
  const here = tracks.findIndex((t) => t.id === trackId);
  const tr = tracks[here];
  if (!tr) return undefined;
  const end = T.add(start, duration);
  if (trackFreeAt(tr, start, end)) return tr;
  const max = T.frameTime(CROSSFADE_DROP_FRAMES, doc.settings.frameRate);
  const edgeOnly = tr.clips.every((c) => {
    const cEnd = clipEnd(c as Clip);
    if (!(T.lt(c.start, end) && T.lt(start, cEnd))) return true; // not overlapped
    const intoEnd = T.lt(c.start, start) && T.lt(cEnd, end) && T.lte(T.sub(cEnd, start), max); // starts inside its end, goes on past it
    const intoStart = T.lt(start, c.start) && T.lt(end, cEnd) && T.lte(T.sub(end, c.start), max); // ends inside its start
    return intoEnd || intoStart;
  });
  if (edgeOnly) return tr;
  const free = tracks.map((t, i) => ({ t, i })).filter(({ t }) => t.kind === 'audio' && !t.locked && t.id !== trackId && trackFreeAt(t, start, end));
  free.sort((x, y) => Math.abs(x.i - here) - Math.abs(y.i - here) || x.i - y.i);
  return free[0]?.t;
}

/**
 * The format a project made without a format choice takes from the first video placed on its empty timeline (journey audit
 * 2026-12-02, round 2): set_project_format with the video's upright size (even, as encoders need) and its frame rate, committed in
 * the same transaction as the clip, so one undo restores both. null when the project's format was chosen (no settings.formatPending:
 * every project made before the flag existed too), when anything is on the timeline, or for sound and still pictures.
 */
export function adoptFormatOps(doc: ProjectDocument, assetId: string): { op: 'set_project_format'; args: { width: number; height: number; frameRate: T.Rate } } | null {
  if (!doc.settings.formatPending) return null;
  const v = doc.assets[assetId]?.video;
  if (!v || doc.assets[assetId]!.kind !== 'video') return null;
  if (Object.values(doc.sequences).some((q) => q.tracks.some((t) => t.clips.length > 0))) return null;
  const side = Math.abs(v.rotation ?? 0) % 180 === 90;
  const even = (x: number) => Math.min(8192, Math.max(16, Math.floor(x / 2) * 2));
  return { op: 'set_project_format', args: { width: even(side ? v.height : v.width), height: even(side ? v.width : v.height), frameRate: { num: v.frameRate.num, den: v.frameRate.den } } };
}
