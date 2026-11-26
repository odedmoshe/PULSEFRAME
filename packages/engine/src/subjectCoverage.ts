/**
 * «מאחורי הדמות» (wave 8 behind; behind-plan.md §4 as corrected by behind-verify.md C2–C4): THE ONE pure integer coverage module.
 * No canvas, no DOM, no I/O: imported by the compositor (compositor2d.ts knockOut) and by Node tests, so Node and Chromium give the
 * SAME BYTES for the same input (pinned by a SHA-256 digest of `data`; the pixel bound after the canvas's own destination-out is ±1,
 * checked separately: C4).
 *
 * LEAD CONTRACT (pre-pass): the types and the signature are final; the body is W2's (behind-w2.md). Until it is built it throws
 * BehindNotBuilt, and the compositor does not call it (BEHIND_COVERAGE_BUILT false): a behind title is then drawn in front.
 *
 * The algorithm (only + − × ÷, Math.round, Math.floor, and the core's Math.cos/Math.sin table feed values that are then quantised):
 *  1. For each picture of `pictures`: its outline (ResolvedSubject.polygon, layer units) is placed in frame px with the picture's
 *     CONTENT box `content` (compositor2d.ts regionBox: it follows a stabilised picture's content) exactly as look.ts places a layer:
 *     translate(cx, cy) · rotate(rotation°) · scale(scale) applied to (lx·w, ly·h). Vertices are quantised to 1/256 px.
 *  2. BBox: the placed outline padded by 2r + 2 (r = round(feather·height)), intersected with [0,W)×[0,H). Work only inside it.
 *  3. Even-odd scanline at 4 sub-rows per pixel row (y + 1/8, 3/8, 5/8, 7/8), exact span overlap per pixel in 1/256 units; a full
 *     pixel is 1024 units; byte = (acc·255 + 512) >> 10.
 *  4. Clip to the picture's OWN rectangle `rect` (compositor2d.ts boxOf), rasterised the same way, by min (not to layer.mask: C1,
 *     the preflight row subject_masked says so).
 *  5. Opacity: m = floor((m·o + 127) / 255) with o = round(opacity·255) (C1, lead L5: the error bound is stated in the ADR).
 *  6. Occlusion (C2): for every picture k in `between` (graph order between this subject picture and the overlay), with q_k the
 *     rasterised own rectangle of k times its opacity byte: m = floor((m·(255 − q_k) + 127) / 255).
 *  7. Feather: two passes of a box filter of width 2r+1 in each axis (H, V, H, V), out = floor((Σ + r)/(2r+1)); zeros outside.
 *  8. Union over pictures: m = 255 − floor(((255−m₁)(255−m₂) + 127)/255).
 * Choke is CUT (decisions: a smaller shape does the same). Cost is unmeasured (C3: playback composites at short side ≤ 540).
 */
import type { ResolvedSubject } from '@pulseframe/core';
import type { LayerBox } from './look.ts';

/** True once W2 has built subjectCoverage (the compositor's knock-out is switched on with it). */
export const BEHIND_COVERAGE_BUILT = false;
export class BehindNotBuilt extends Error {
  readonly code = 'behind_not_built';
  constructor(what: string) { super(`${what}: «מאחורי הדמות» is not built in this build yet`); this.name = 'BehindNotBuilt'; }
}

/** A picture whose subject knocks out the overlay, with what lies between it and the overlay. */
export interface CoveragePicture {
  /** Active only (markBehind never lists an inactive one). */
  subject: ResolvedSubject;
  /** Where the picture's content is drawn (regionBox), frame px. */
  content: LayerBox;
  /** The picture's own placed rectangle (boxOf), frame px. */
  rect: LayerBox;
  /** The picture's opacity at this frame, 0..1. */
  opacity: number;
  /** Every picture layer between this one and the overlay in graph order: its own rectangle and opacity (C2). */
  between: { rect: LayerBox; opacity: number }[];
}
/** The graph's own size (the playing size in draft), never the canvas's. */
export interface CoverageInput { width: number; height: number; pictures: CoveragePicture[] }
/** 8-bit coverage over [x, x+w) × [y, y+h) of the frame, row-major, w·h bytes; 255 = fully behind the subject. w = h = 0: nothing. */
export interface Coverage { x: number; y: number; w: number; h: number; data: Uint8Array }

/** The union coverage of the subjects under one overlay (see the steps above). Pure and deterministic. */
export function subjectCoverage(input: CoverageInput): Coverage {
  void input;
  throw new BehindNotBuilt('subjectCoverage');
}
/**
 * The outline of one subject placed in frame px (step 1, before quantisation), as look.ts inLayerSpace places a layer: what the
 * editor's dashed outline draws (SubjectOutline.tsx) and what step 1 quantises. LEAD-BUILT (pure geometry; subjectCoverage.test.ts).
 */
export function placedOutline(subject: ResolvedSubject, content: LayerBox): [number, number][] {
  const a = (content.rotation * Math.PI) / 180, c = Math.cos(a) * content.scale, s = Math.sin(a) * content.scale;
  return subject.polygon.map(([lx, ly]) => { const px = lx * content.w, py = ly * content.h; return [content.cx + c * px - s * py, content.cy + s * px + c * py]; });
}
