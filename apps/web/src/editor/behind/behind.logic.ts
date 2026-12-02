/**
 * The pure arithmetic of «מאחורי הדמות» in the editor (wave 8 behind W3): no DOM, no editor state, no React. The pieces the three
 * blocks, the drawing mode and the outline share, so one test file (behind.logic.test.ts) can pin them:
 *  - screen ↔ layer units. A subject shape lives in the picture's own source space, in MaskSchema layer units (a fraction of the
 *    placed picture's width x and height y, centred on it): lx = u − ½, ly = v − ½ for the source point (u, v) a frame pixel shows.
 *    The conversion goes through the same placement the compositor uses (core geometry `placed`, so a rotated, scaled or stabilised
 *    picture is read as it is drawn), at the source frame the picture SHOWS now (layer.sourceFrameIndex, never the playhead time).
 *  - a shape that follows a motion track is stored at k = 1: the drawn point is divided by the region track's k on that frame, after
 *    the sample's own offset (u−½, v−½) is taken off (core subject.ts subjectPlacement is the inverse).
 *  - which pictures lie under a title at the playhead, and the state line the Place block shows (C16, C5, C6, C2, C1).
 *  - the op list Enter commits: ONE [set_clip_subject, set_clip_behind] (the second only with titles to put behind).
 * Nothing here calls a detector, and nothing is measured on a picture: every number is arithmetic on what the owner drew.
 */
import * as T from '@pulseframe/time';
import {
  contentTransform, findClip, lossFlags, MAX_SUBJECT_FEATHER, MAX_SUBJECT_POINTS, MIN_SUBJECT_POINTS, MIN_SUBJECT_SIZE, placed, SIZE_UNIT, sourceFrameIndexAt,
  subjectQuantise, TRACK_UNIT, trackSampleAt,
  type MediaClip, type MotionTrack, type OpCall, type ProjectDocument, type SubjectInput, type TrackSample,
} from '@pulseframe/core';
import type { ImageLayer, Layer, LayerLook, RenderGraph, TextLayer, VideoLayer } from '@pulseframe/engine';
import { frameToLayerSource, layerSourceToFrame, type FrameBox, type LayerPlacement } from '../tracking.math.ts';

export type LayerPt = [number, number];
export const POLYGON_MAX = MAX_SUBJECT_POINTS;
export const POLYGON_MIN = MIN_SUBJECT_POINTS;
/** The frame height the feather control speaks in (a fraction of the OUTPUT frame height is stored: core subject.ts). */
export const FEATHER_REF_HEIGHT = 1080;

// ---------------------------------------------------------------- the shown picture
/** A picture as drawn now: the frame, its placement (the stabilised content box when it is stabilised) and the source frame it shows. */
export interface Target { frame: FrameBox; layer: LayerPlacement; sourceFrame: number }

/** The picture of a video or image layer as the compositor places its content; null for any other layer. */
export function targetOf(at: { layer: VideoLayer | ImageLayer | TextLayer; graph: RenderGraph } | null): Target | null {
  if (!at || (at.layer.kind !== 'video' && at.layer.kind !== 'image')) return null;
  const l = at.layer;
  const steady = l.kind === 'video' ? l.steady : undefined;
  // a stabilised picture sits inside its own placement, moved by that frame's correction (core contentTransform): the shape is drawn on what shows
  const transform = steady ? { ...l.transform, ...contentTransform(l.transform, steady, steady.zoom, at.graph.width, at.graph.height, at.graph.fit, l.sourceWidth, l.sourceHeight) } : l.transform;
  return { frame: { W: at.graph.width, H: at.graph.height, fit: at.graph.fit }, layer: { srcW: l.sourceWidth, srcH: l.sourceHeight, transform }, sourceFrame: l.kind === 'video' ? l.sourceFrameIndex : 0 };
}
/** The content box (engine LayerBox) of a target: what engine placedOutline places a resolved subject with. */
export function contentBoxOf(t: Target): { cx: number; cy: number; w: number; h: number; rotation: number; scale: number } {
  return placed(t.frame.W, t.frame.H, t.frame.fit, t.layer.srcW, t.layer.srcH, t.layer.transform);
}

// ---------------------------------------------------------------- screen ↔ layer units
const clampU = (v: number): number => Math.min(1, Math.max(-1, v));
/** A frame pixel → layer units of the shown picture (u − ½, v − ½), clamped to the stored range ±1 and rounded to the stored quantum. */
export function framePointToLayer(t: Target, px: number, py: number): LayerPt {
  const s = frameToLayerSource(t.frame, t.layer, px, py);
  return [subjectQuantise(clampU(s.u - 0.5)), subjectQuantise(clampU(s.v - 0.5))];
}
/** The inverse: layer units → frame pixels (what the picker draws a stored point at). */
export function layerPointToFrame(t: Target, lx: number, ly: number): { px: number; py: number } {
  return layerSourceToFrame(t.frame, t.layer, lx + 0.5, ly + 0.5);
}
/** A box drawn along the frame's axes (centre, size) → the box in layer units: the two opposite corners are mapped, so a turned picture gives the box between them in its own axes. */
export function frameBoxToLayer(t: Target, box: { px: number; py: number; w: number; h: number }): { x: number; y: number; width: number; height: number } {
  const a = framePointToLayer(t, box.px - box.w / 2, box.py - box.h / 2), b = framePointToLayer(t, box.px + box.w / 2, box.py + box.h / 2);
  return {
    x: subjectQuantise(clampU((a[0] + b[0]) / 2)), y: subjectQuantise(clampU((a[1] + b[1]) / 2)),
    width: subjectQuantise(Math.min(2, Math.max(MIN_SUBJECT_SIZE, Math.abs(b[0] - a[0])))), height: subjectQuantise(Math.min(2, Math.max(MIN_SUBJECT_SIZE, Math.abs(b[1] - a[1])))),
  };
}

// ---------------------------------------------------------------- following a motion track
/** What a tracked shape is placed with at one source frame: the sample's own offset, and k (the region track's size factor; 1 for a point). */
export interface FollowFrame { ox: number; oy: number; k: number; lost: boolean }
/** Where the track is at `sourceFrame` (asset fps for the loss filter, weak is NOT lost: core subject.ts C5). null: the track is not there. */
export function followFrame(track: MotionTrack | undefined, sourceFrame: number, fps: number, sample?: TrackSample): FollowFrame | null {
  if (!track) return null;
  const s = sample ?? trackSampleAt(track, sourceFrame, 0);
  const k = track.kind === 'region' ? s.s / SIZE_UNIT : 1;
  const lost = s.outside || lossFlags(track, fps, false)[sourceFrame - track.from] === 1;
  return { ox: s.x / TRACK_UNIT - 0.5, oy: s.y / TRACK_UNIT - 0.5, k, lost };
}
/** A point drawn on the shown frame → the stored point of a shape that follows the track: take off the offset, divide by k. */
export const toStored = (p: LayerPt, f: FollowFrame | null): LayerPt => (f && f.k > 0 ? [subjectQuantise(clampU((p[0] - f.ox) / f.k)), subjectQuantise(clampU((p[1] - f.oy) / f.k))] : p);
/** A stored point of a following shape → where it is on the shown frame (core subjectPlacement). */
export const fromStored = (p: LayerPt, f: FollowFrame | null): LayerPt => (f ? [f.ox + f.k * p[0], f.oy + f.k * p[1]] : p);

// ---------------------------------------------------------------- feather
/** Pixels of a 1080 frame → the stored fraction of the output frame height (≤ 0.01), rounded to the stored quantum. */
export const featherFromPx = (px: number): number => subjectQuantise(Math.min(MAX_SUBJECT_FEATHER, Math.max(0, px / FEATHER_REF_HEIGHT)));
/** The stored fraction → pixels of a 1080 frame, to one decimal (10.8 at the limit). */
export const featherToPx = (fraction: number): number => Math.round(fraction * FEATHER_REF_HEIGHT * 10) / 10;

// ---------------------------------------------------------------- what Enter commits
export type DrawnShape =
  | { shape: 'ellipse' | 'rect'; box: { px: number; py: number; w: number; h: number } }
  | { shape: 'polygon'; points: { px: number; py: number }[] };
export type DrawResult = { ok: true; subject: SubjectInput } | { ok: false; why: 'tooFew' | 'outside' | 'lost' | 'trackGone' | 'noPicture' };

/**
 * The subject the owner drew, as set_clip_subject takes it: an ellipse or a rectangle as centre and size, a polygon as its POINTS ONLY
 * (the op works out its box: verifier C12). `follow` is the track the shape keeps (a redraw keeps it), `feather` the edge it keeps.
 * A frame where the tracked point is lost (or the track is gone) refuses: nothing would be stored at k = 1 there.
 */
export function drawnToSubject(t: Target | null, drawn: DrawnShape, keep: { motionTrackId: string | null; feather: number }, follow: FollowFrame | null): DrawResult {
  if (!t) return { ok: false, why: 'noPicture' };
  if (keep.motionTrackId !== null) {
    if (!follow) return { ok: false, why: 'trackGone' };
    if (follow.lost) return { ok: false, why: 'lost' };
  }
  const base = { source: 'shape' as const, motionTrackId: keep.motionTrackId, feather: keep.feather };
  if (drawn.shape === 'polygon') {
    if (drawn.points.length < POLYGON_MIN) return { ok: false, why: 'tooFew' };
    const pts = drawn.points.slice(0, POLYGON_MAX).map((p) => toStored(framePointToLayer(t, p.px, p.py), follow));
    return { ok: true, subject: { ...base, shape: 'polygon', points: pts } };
  }
  const c = frameBoxToLayer(t, drawn.box);
  const centre = toStored([c.x, c.y], follow);
  const k = follow && follow.k > 0 ? follow.k : 1;
  const clampSize = (v: number) => subjectQuantise(Math.min(2, Math.max(MIN_SUBJECT_SIZE, v / k)));
  // the centre must lie on the picture the shape is drawn on: outside it there is nothing to mark
  if (Math.abs(c.x) > 0.5 || Math.abs(c.y) > 0.5) return { ok: false, why: 'outside' };
  return { ok: true, subject: { ...base, shape: drawn.shape, x: centre[0], y: centre[1], width: clampSize(c.width), height: clampSize(c.height) } };
}

/** Enter: ONE transaction. set_clip_subject on the picture, then set_clip_behind for the titles (none: «ציירו מחדש» from the Mask tab). */
export function enterOps(pictureClipId: string, subject: SubjectInput, titleClipIds: readonly string[]): OpCall[] {
  const ops: OpCall[] = [{ op: 'set_clip_subject', args: { clipId: pictureClipId, subject } }];
  if (titleClipIds.length) ops.push({ op: 'set_clip_behind', args: { clipIds: [...titleClipIds], behind: true } });
  return ops;
}

// ---------------------------------------------------------------- the keyboard cursor
/** Arrow keys move the cursor one frame pixel, Shift ten; the cursor stays inside the frame. */
export function moveCursor(c: { px: number; py: number }, key: string, shift: boolean, frame: { W: number; H: number }): { px: number; py: number } {
  const d: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const a = d[key];
  if (!a) return c;
  const step = shift ? 10 : 1;
  return { px: Math.min(frame.W, Math.max(0, c.px + a[0] * step)), py: Math.min(frame.H, Math.max(0, c.py + a[1] * step)) };
}

// ---------------------------------------------------------------- the pictures under a title at the playhead
export type PictureLayer = VideoLayer | ImageLayer;
const isPicture = (l: Layer): l is PictureLayer => l.kind === 'video' || l.kind === 'image';
export interface UnderPicture { index: number; layer: PictureLayer; hasSubject: boolean }

/** The picture layers below the title's layer in the graph (index < the title's), topmost first. [] when the title is not drawn now. */
export function picturesBelow(graph: RenderGraph, titleClipId: string): UnderPicture[] {
  const i = graph.layers.findIndex((l) => 'clipId' in l && l.clipId === titleClipId && (l.kind === 'text' || l.kind === 'drawn'));
  if (i < 0) return [];
  const out: UnderPicture[] = [];
  for (let j = i - 1; j >= 0; j--) {
    const l = graph.layers[j]!;
    if (isPicture(l)) out.push({ index: j, layer: l, hasSubject: false });
  }
  return out;
}

export type BehindState = 'no-subject' | 'transition' | 'covered' | 'track-lost' | 'masked';
export interface UnderView {
  /** The pictures under the title here that carry a subject (the doc's), topmost first. */
  withSubject: UnderPicture[];
  /** The topmost picture under the title here (where «סמנו את הדמות» draws), null when none. */
  topmost: UnderPicture | null;
  /** The state lines that apply, in the order they are said. */
  states: BehindState[];
  /** The subject pictures that really hide letters on this frame (an active subject, no transition): the engine's own answer when it gives one. */
  active: UnderPicture[];
}

/** A picture is "see-through, masked or blended" (C2's non-rectangle cases: preflight behind_covered). */
export function coversPartly(l: PictureLayer | Layer): boolean {
  if (!isPicture(l)) return false;
  const look = l as LayerLook;
  return l.transform.opacity < 1 || !!look.mask || (!!look.blend && look.blend !== 'normal');
}

/** The mask's box in layer units of a picture, and a subject polygon's box: a rough comparison, labelled so where it is shown (C1). */
export function boxOfPolygon(poly: readonly (readonly [number, number])[]): { x0: number; y0: number; x1: number; y1: number } | null {
  if (!poly.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1 };
}
export function maskBox(layer: PictureLayer): { x0: number; y0: number; x1: number; y1: number } | null {
  const m = (layer as LayerLook).mask;
  return m ? { x0: m.x - m.width / 2, y0: m.y - m.height / 2, x1: m.x + m.width / 2, y1: m.y + m.height / 2 } : null;
}
/** True when the shape's box reaches past the mask's box by more than `slack` of the picture (an estimate by boxes, not the coverage itself). */
export function reachesPastMask(layer: PictureLayer, slack = 0.005): boolean {
  const s = layer.subject, m = maskBox(layer);
  if (!s || !s.active || !m) return false;
  const b = boxOfPolygon(s.polygon);
  return !!b && (b.x0 < m.x0 - slack || b.y0 < m.y0 - slack || b.x1 > m.x1 + slack || b.y1 > m.y1 + slack);
}

/**
 * What the Place block says about a title or drawing at the playhead, from the graph evaluate gave (the one evaluator) and the document
 * (which pictures carry a subject). `behind` is whether the clip has the field: the lines about a frame shown in front say so only
 * then; «no subject» is said either way (it is what «סמנו את הדמות» answers).
 */
export function underView(doc: ProjectDocument, graph: RenderGraph | null, titleClipId: string, behind: boolean): UnderView {
  const below = graph ? picturesBelow(graph, titleClipId) : [];
  const withSubject = below.map((u): UnderPicture => { const f = findClip(doc, u.layer.clipId); return { ...u, hasSubject: !!f && f.clip.type === 'media' && !!f.clip.subject }; }).filter((u) => u.hasSubject);
  const topmost = below[0] ?? null;
  const states: BehindState[] = [];
  const active = withSubject.filter((u) => !!u.layer.subject?.active && !u.layer.transition);
  if (withSubject.length === 0) { if (topmost) states.push('no-subject'); return { withSubject, topmost, states, active }; }
  if (behind) {
    if (active.length === 0) {
      if (withSubject.some((u) => u.layer.transition)) states.push('transition');
      if (withSubject.some((u) => u.layer.subject && !u.layer.subject.active && !u.layer.transition)) states.push('track-lost');
    } else {
      // a see-through, masked or blended picture between a subject picture and the title: the letters are cut under it too (C2 handles the opaque ones)
      if (active.some((u) => below.some((o) => o.index > u.index && coversPartly(o.layer)))) states.push('covered');
      if (active.some((u) => reachesPastMask(u.layer))) states.push('masked');
    }
  }
  return { withSubject, topmost, states, active };
}

/** The clips a title or drawing passes behind at this frame: the engine's `behind.under` when the evaluator gives it, else the active subject pictures. Clip ids, topmost first. */
export function behindClipIds(graph: RenderGraph | null, view: UnderView, titleClipId: string): string[] {
  const t = graph?.layers.find((l) => 'clipId' in l && l.clipId === titleClipId && (l.kind === 'text' || l.kind === 'drawn')) as ((TextLayer | { kind: 'drawn'; behind?: { under: number[] } }) | undefined);
  const under = t && 'behind' in t ? t.behind?.under : undefined;
  if (graph && under?.length) return [...under].sort((a, b) => b - a).map((j) => graph.layers[j]).filter((l): l is PictureLayer => !!l && isPicture(l)).map((l) => l.clipId);
  return view.active.map((u) => u.layer.clipId);
}

// ---------------------------------------------------------------- the lost frames of a tracked shape
const lostMemo = new WeakMap<ProjectDocument, WeakMap<MediaClip, number>>();
/**
 * The timeline frames of a picture clip on which its tracked subject is lost or outside its track (the title is shown in front there:
 * core subject.ts C5; the same filter the evaluator reads, weak not lost). 0 for a fixed shape or none. Once per document and clip.
 */
export function subjectLostFrames(doc: ProjectDocument, clip: MediaClip): number {
  let by = lostMemo.get(doc);
  if (!by) lostMemo.set(doc, (by = new WeakMap()));
  const hit = by.get(clip);
  if (hit !== undefined) return hit;
  const n = lostFramesNow(doc, clip);
  by.set(clip, n);
  return n;
}
function lostFramesNow(doc: ProjectDocument, clip: MediaClip): number {
  const s = clip.subject;
  const asset = doc.assets[clip.assetId];
  if (!s || s.motionTrackId === null || !asset?.video) return 0;
  const track = Object.hasOwn(doc.motionTracks ?? {}, s.motionTrackId) ? doc.motionTracks[s.motionTrackId] : undefined;
  const rate = doc.settings.frameRate;
  const first = T.frameIndexAt(clip.start, rate), n = Math.max(0, T.frameIndexAt(T.add(clip.start, clip.duration), rate) - first);
  if (!track) return n;
  const fps = asset.video.frameRate.num / asset.video.frameRate.den;
  const flags = lossFlags(track, fps, false);
  const a = { ...asset, video: asset.video };
  let count = 0;
  for (let k = 0; k < n; k++) {
    const idx = sourceFrameIndexAt(a, clip, T.frameTime(first + k, rate), rate);
    const i = idx - track.from;
    if (i < 0 || i >= flags.length || flags[i] === 1) count++;
  }
  return count;
}

/** The motion tracks of THIS file (as RedactControls lists them), by name; none for a still. */
export function tracksOfFile(doc: ProjectDocument, clip: MediaClip): { id: string; name: string; kind: 'point' | 'region' }[] {
  if (!doc.assets[clip.assetId]?.video) return [];
  return Object.values(doc.motionTracks ?? {}).filter((t) => t.assetId === clip.assetId).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })).map((t) => ({ id: t.id, name: t.name, kind: t.kind }));
}

/** The shape kind a redraw opens with: the one stored, else the ellipse. */
export const shapeOfClip = (clip: MediaClip): 'ellipse' | 'rect' | 'polygon' => clip.subject?.shape ?? 'ellipse';

// ---------------------------------------------------------------- changing what a shape follows without moving it
/**
 * The same shape, kept where it is on the shown frame, when it starts or stops following a track (or follows another): each stored
 * point is taken to the shown frame with the old follow and back with the new one, and the size is rescaled by the two k. Returns the
 * SubjectInput to send (a polygon as points only, C12). `oldF` / `newF` null = fixed. A track whose frame is lost still rebases (the
 * owner chose it; the lost-frame count then says so).
 */
export function rebaseSubject(s: { shape: 'ellipse' | 'rect' | 'polygon'; x: number; y: number; width: number; height: number; points?: [number, number][]; feather: number }, oldF: FollowFrame | null, newF: FollowFrame | null, newTrackId: string | null): SubjectInput {
  const move = (p: LayerPt): LayerPt => toStored(fromStored(p, oldF), newF);
  const base = { source: 'shape' as const, motionTrackId: newTrackId, feather: s.feather };
  if (s.shape === 'polygon' && s.points) return { ...base, shape: 'polygon', points: s.points.map((p) => move([p[0], p[1]])) };
  const c = move([s.x, s.y]);
  const f = (oldF && oldF.k > 0 ? oldF.k : 1) / (newF && newF.k > 0 ? newF.k : 1);
  const size = (v: number) => subjectQuantise(Math.min(2, Math.max(MIN_SUBJECT_SIZE, v * f)));
  return { ...base, shape: s.shape, x: c[0], y: c[1], width: size(s.width), height: size(s.height) };
}
