/**
 * «מאחורי הדמות» in the evaluator (wave 8 behind; behind-plan.md §3.4 with behind-verify.md C5, C6, C7, C13): where a picture's
 * subject is on a frame, and which titles and drawings are behind which pictures there. Pure; no canvas.
 *
 * LEAD CONTRACT (pre-pass): the signatures are final; the bodies and their wiring into evaluate.ts are W1's (behind-w1.md). Until
 * they are built evaluate never calls them (BEHIND_GRAPH_BUILT false): no layer gets `subject` or `behind`, and every title is drawn
 * in front exactly as before.
 *
 * resolveSubject — the clip's subject at THIS picture's source frame `sourceFrame` (barePicture's idx; 0 for a still), like
 * resolveRegions (follow.ts): fixed → subjectPlacement as stored; tracked → the track's sample at sourceFrame (trackSampleAt with
 * smooth 0), active false and polygon [] where `lossFlags(track, assetFps, false)` flags the frame or it is outside the track (C5:
 * the title is shown in front there, never a held shape; weak is NOT lost). polygon = subjectPolygon(shape, placement). v =
 * SUBJECT_RULE. barePicture adds it as `subject` to video and image layers; withPictureOf already carries it (C7, built).
 *
 * markBehind — after resolveFollows AND after the filter that leaves out effect clips whose target shows nothing (evaluate.ts;
 * the graph's indices are final only then), before holdOverlays; captions are a lane in track order now and never go behind):
 * for every TextLayer / DrawnLayer i whose clip has `behind`, under = the graph indices j < i of video/image layers with
 * `subject.active` and no `transition` (neither 'in' nor 'out', C6); set layer.behind = { under } only when under is non-empty (a frame with nothing under the title stays byte-identical
 * to the title without behind). The rules this gives, each with a todo test in behind.test.ts:
 *  - a picture deleted, moved away, on a hidden track (not in the graph), or ABOVE the title (a higher track: j > i) is not under it;
 *  - a title on a track below the picture is already behind the whole picture: nothing to do;
 *  - a picture in a transition (either side) is not under it during the transition: shown in front there (preflight behind_in_transition);
 *  - a lost or outside tracked subject is not under it (preflight subject_track_loss);
 *  - a time effect's taps carry their own subject (harmless; the knock-out uses the layer's own `subject`).
 * describeMoment (evaluate.ts) adds `subject: { source: 'shape', state, active }` on pictures and `behind: { under: clipIds }` on
 * overlays — never points (C15).
 */
import { lossFlags, subjectPlacement, subjectPolygon, SUBJECT_RULE, TRACK_STATES, trackSampleAt, type Asset, type MediaClip, type MotionTrack, type ProjectDocument, type ResolvedSubject, type Sequence } from '@pulseframe/core';
import type { RenderGraph } from './evaluate.ts';

/** True once W1 has built resolveSubject and markBehind and wired them into evaluate.ts. */
export const BEHIND_GRAPH_BUILT = true;

const motionTrackOf = (doc: ProjectDocument, id: string): MotionTrack | undefined => (Object.hasOwn(doc.motionTracks ?? {}, id) ? doc.motionTracks[id] : undefined);

/**
 * The clip's subject at the picture of source frame `sourceFrame` (see the file comment). A document validation would refuse never
 * makes this throw (the fuzz evaluates every accepted document): a track named on a still is ignored (the shape stays as drawn,
 * C7), and a track that is missing or belongs to another file gives an inactive subject (state 'unknown': shown in front).
 */
export function resolveSubject(doc: ProjectDocument, clip: MediaClip, asset: Asset, sourceFrame: number): ResolvedSubject {
  const s = clip.subject!;
  const base = { v: SUBJECT_RULE, shape: s.shape, feather: s.feather, sourceFrame } as const;
  const video = asset.kind === 'image' ? undefined : asset.video;
  if (s.motionTrackId === null || !video) return { ...base, polygon: subjectPolygon(s.shape, subjectPlacement(s, null, null)), state: 'fixed', active: true };
  const t = motionTrackOf(doc, s.motionTrackId);
  if (!t || t.assetId !== asset.id) return { ...base, polygon: [], state: 'unknown', active: false };
  const sample = trackSampleAt(t, sourceFrame, 0);
  const state: ResolvedSubject['state'] = sample.outside ? 'outside' : TRACK_STATES[sample.st] ?? 'unknown';
  // C5: the asset's own video rate; weak is NOT lost; outside the track is inactive
  const lost = sample.outside || lossFlags(t, video.frameRate.num / video.frameRate.den, false)[sourceFrame - t.from] === 1;
  if (lost) return { ...base, polygon: [], state, active: false };
  return { ...base, polygon: subjectPolygon(s.shape, subjectPlacement(s, t, sample)), state, active: true };
}

/** Sets `behind` on the overlays of `graph` (mutates it); see the file comment. */
export function markBehind(doc: ProjectDocument, seq: Sequence, graph: RenderGraph): void {
  const flagged = new Set<string>();
  for (const track of seq.tracks) for (const c of track.clips) if ((c.type === 'text' || c.type === 'drawn') && c.behind) flagged.add(c.id);
  if (!flagged.size) return;
  void doc;
  const layers = graph.layers;
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]!;
    if ((l.kind !== 'text' && l.kind !== 'drawn') || !flagged.has(l.clipId)) continue;
    const under: number[] = [];
    for (let j = 0; j < i; j++) {
      const p = layers[j]!;
      if ((p.kind === 'video' || p.kind === 'image') && p.subject?.active && !p.transition) under.push(j);
    }
    if (under.length) l.behind = { under };
  }
}
