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
import type { Asset, MediaClip, ProjectDocument, ResolvedSubject, Sequence } from '@pulseframe/core';
import type { RenderGraph } from './evaluate.ts';
import { BehindNotBuilt } from './subjectCoverage.ts';

/** True once W1 has built resolveSubject and markBehind and wired them into evaluate.ts. */
export const BEHIND_GRAPH_BUILT = false;

export function resolveSubject(doc: ProjectDocument, clip: MediaClip, asset: Asset, sourceFrame: number): ResolvedSubject {
  void doc; void clip; void asset; void sourceFrame;
  throw new BehindNotBuilt('resolveSubject');
}
/** Sets `behind` on the overlays of `graph` (mutates it); see the file comment. */
export function markBehind(doc: ProjectDocument, seq: Sequence, graph: RenderGraph): void {
  void doc; void seq; void graph;
  throw new BehindNotBuilt('markBehind');
}
