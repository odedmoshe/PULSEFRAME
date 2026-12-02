/**
 * «מאחורי הדמות» (wave 8 behind; behind-plan.md §4 as corrected by behind-verify.md C2–C4): THE ONE pure integer coverage module.
 * No canvas, no DOM, no I/O: imported by the compositor (compositor2d.ts knockOut) and by Node tests, so Node and Chromium give the
 * SAME BYTES for the same input (pinned by a SHA-256 digest of `data`; the pixel bound after the canvas's own destination-out is ±1,
 * checked separately: C4).
 *
 * LEAD CONTRACT (pre-pass): the types and the signature are final; the body is W2's (behind-w2.md), built (BEHIND_COVERAGE_BUILT).
 * The compositor (compositor2d.ts knockOut) calls it for every title or drawing that markBehind (behind.ts, W1) marks.
 *
 * The algorithm (only + − × ÷, Math.round, Math.floor, and the core's Math.cos/Math.sin table feed values that are then quantised):
 *  1. For each picture of `pictures`: its outline (ResolvedSubject.polygon, layer units) is placed in frame px with the picture's
 *     CONTENT box `content` (compositor2d.ts regionBox: it follows a stabilised picture's content) exactly as look.ts places a layer:
 *     translate(cx, cy) · rotate(rotation°) · scale(scale) applied to (lx·w, ly·h). Vertices are quantised to 1/256 px.
 *  2. BBox: the placed outline padded by 2r + 2 (r = round(feather·height)), intersected with the frame GROWN by that pad,
 *     [−pad, W+pad)×[−pad, H+pad); the result is cut to [0,W)×[0,H) after step 7 (W2: so a shape running off the frame keeps a
 *     hard edge at the frame's border instead of fading in there; inside the frame the bytes are those of an unbounded plane).
 *     The returned box is then trimmed to the non-zero bytes (w = h = 0 when there are none: the compositor's fast path).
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
export const BEHIND_COVERAGE_BUILT = true;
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
  const W = Math.max(0, Math.floor(input.width)), H = Math.max(0, Math.floor(input.height));
  let acc: Plane | null = null;
  for (const p of input.pictures) {
    if (!p.subject.active || p.subject.polygon.length < 3) continue;
    const m = pictureCoverage(p, W, H);
    if (!m) continue;
    acc = acc ? unionPlanes(acc, m) : m;
  }
  return acc ? trim(acc) : EMPTY;
}
const EMPTY: Coverage = { x: 0, y: 0, w: 0, h: 0, data: new Uint8Array(0) };

/** A rectangle of bytes in frame px. */
interface Plane { x: number; y: number; w: number; h: number; data: Uint8Array }
/** Frame px quantised to 1/256 (step 1). */
const Q = 256;
const q = (v: number): number => Math.round(v * Q);
/** The corners of a placed box (its own rectangle), in frame px: what boxOf's rectangle is on the frame. */
function boxCorners(b: LayerBox): [number, number][] {
  const a = (b.rotation * Math.PI) / 180, c = Math.cos(a) * b.scale, s = Math.sin(a) * b.scale, hw = b.w / 2, hh = b.h / 2;
  return ([[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]] as [number, number][]).map(([px, py]) => [b.cx + c * px - s * py, b.cy + s * px + c * py]);
}
/** a·b/255 rounded to nearest, in integers (the opacity and occlusion steps). */
const mul255 = (a: number, b: number): number => Math.floor((a * b + 127) / 255);

/**
 * One picture's coverage (steps 1–7) over its padded bbox, cut to the frame. The bbox is first cut to the frame GROWN by the pad
 * (2r + 2), the feather is run there, and only then is the result cut to [0,W)×[0,H): a shape that runs off the frame edge keeps a
 * hard edge there (the ramp of an in-frame pixel reads at most 2r px around it, all inside the grown area), instead of fading in
 * at the frame's border. null when it touches no pixel of the frame.
 */
function pictureCoverage(p: CoveragePicture, W: number, H: number): Plane | null {
  const r = Math.max(0, Math.round(p.subject.feather * H));
  const pad = 2 * r + 2;
  const shape = placedOutline(p.subject, p.content).map(([x, y]) => [q(x), q(y)] as [number, number]);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of shape) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (!Number.isFinite(minX + minY + maxX + maxY)) return null;
  const x0 = Math.max(-pad, Math.floor(minX / Q) - pad), y0 = Math.max(-pad, Math.floor(minY / Q) - pad);
  const x1 = Math.min(W + pad, Math.ceil(maxX / Q) + pad), y1 = Math.min(H + pad, Math.ceil(maxY / Q) + pad);
  if (x1 <= x0 || y1 <= y0) return null;
  // the frame itself must be met (with the pad grown area cut, a shape wholly outside can still leave a strip of zeros)
  if (Math.ceil(maxX / Q) + 2 * r <= 0 || Math.floor(minX / Q) - 2 * r >= W || Math.ceil(maxY / Q) + 2 * r <= 0 || Math.floor(minY / Q) - 2 * r >= H) return null;
  const box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  const m = rasterise(shape, box);
  // step 4: clip to the picture's own rectangle (boxOf), by min
  const own = rasterise(boxCorners(p.rect).map(([x, y]) => [q(x), q(y)] as [number, number]), box);
  for (let k = 0; k < m.length; k++) if (own[k]! < m[k]!) m[k] = own[k]!;
  // step 5: the picture's opacity byte
  const o = opacityByte(p.opacity);
  if (o !== 255) for (let k = 0; k < m.length; k++) m[k] = mul255(m[k]!, o);
  // step 6: every picture between hides the subject by its own rectangle times its opacity (C2)
  for (const b of p.between) {
    const ob = opacityByte(b.opacity);
    if (ob === 0) continue;
    const rect = rasterise(boxCorners(b.rect).map(([x, y]) => [q(x), q(y)] as [number, number]), box);
    for (let k = 0; k < m.length; k++) { const qk = ob === 255 ? rect[k]! : mul255(rect[k]!, ob); if (qk) m[k] = mul255(m[k]!, 255 - qk); }
  }
  // step 7: feather
  if (r > 0) feather(m, box.w, box.h, r);
  return cut({ ...box, data: m }, W, H);
}
const opacityByte = (o: number): number => (o >= 1 ? 255 : o > 0 ? Math.round(o * 255) : 0);

/**
 * Step 3: even-odd scanline of a polygon (vertices in 1/256 px) over `box`, 4 sub-rows per pixel row at y + 1/8, 3/8, 5/8, 7/8
 * (in 1/256 units: y·256 + 32, 96, 160, 224, all integers). A crossing's x is x₀ + (Y − y₀)(x₁ − x₀)/(y₁ − y₀) rounded to 1/256
 * (IEEE + − × ÷ and Math.round only); an edge holds the half-open range y₀ ≤ Y < y₁. Each span adds its exact overlap with every
 * pixel in 1/256 units (a full pixel is 4·256 = 1024), and byte = (acc·255 + 512) >> 10.
 */
function rasterise(poly: readonly [number, number][], box: { x: number; y: number; w: number; h: number }): Uint8Array {
  const { x: bx, y: by, w, h } = box;
  const acc = new Uint16Array(w * h);
  const n = poly.length;
  const xs: number[] = [];
  const left = bx * Q, right = (bx + w) * Q;
  for (let row = 0; row < h; row++) {
    const base = row * w;
    for (let sub = 0; sub < 4; sub++) {
      const Y = (by + row) * Q + 32 + 64 * sub;
      xs.length = 0;
      for (let k = 0; k < n; k++) {
        const [ax, ay] = poly[k]!, [cx, cy] = poly[(k + 1) % n]!;
        if (ay === cy) continue;
        if ((ay <= Y && Y < cy) || (cy <= Y && Y < ay)) xs.push(ax + Math.round(((Y - ay) * (cx - ax)) / (cy - ay)));
      }
      if (xs.length < 2) continue;
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(left, xs[k]!), b = Math.min(right, xs[k + 1]!);
        if (b <= a) continue;
        const pa = Math.floor(a / Q), pb = Math.floor(b / Q);
        if (pa === pb) { acc[base + pa - bx]! += b - a; continue; }
        acc[base + pa - bx]! += (pa + 1) * Q - a;
        for (let px = pa + 1; px < pb; px++) acc[base + px - bx]! += Q;
        if (pb < bx + w) acc[base + pb - bx]! += b - pb * Q;
      }
    }
  }
  const out = new Uint8Array(w * h);
  for (let k = 0; k < out.length; k++) out[k] = (acc[k]! * 255 + 512) >> 10;
  return out;
}

/** Step 7: box filter of width 2r+1 along rows, then columns, twice (H, V, H, V); out = floor((Σ + r)/(2r+1)); zeros outside. */
function feather(m: Uint8Array, w: number, h: number, r: number): void {
  const line = new Uint8Array(Math.max(w, h));
  const pass = (count: number, len: number, at: (i: number, k: number) => number) => {
    const d = 2 * r + 1;
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < len; k++) line[k] = m[at(i, k)]!;
      let sum = 0;
      for (let k = 0; k < r && k < len; k++) sum += line[k]!;
      for (let k = 0; k < len; k++) {
        const add = k + r, drop = k - r - 1;
        if (add < len) sum += line[add]!;
        if (drop >= 0) sum -= line[drop]!;
        m[at(i, k)] = Math.floor((sum + r) / d);
      }
    }
  };
  for (let t = 0; t < 2; t++) {
    pass(h, w, (y, x) => y * w + x);
    pass(w, h, (x, y) => y * w + x);
  }
}

/** Cut a plane to [0,W)×[0,H). */
function cut(p: Plane, W: number, H: number): Plane | null {
  const x0 = Math.max(0, p.x), y0 = Math.max(0, p.y), x1 = Math.min(W, p.x + p.w), y1 = Math.min(H, p.y + p.h);
  if (x1 <= x0 || y1 <= y0) return null;
  if (x0 === p.x && y0 === p.y && x1 === p.x + p.w && y1 === p.y + p.h) return p;
  const w = x1 - x0, h = y1 - y0, data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) data.set(p.data.subarray((y0 - p.y + y) * p.w + (x0 - p.x), (y0 - p.y + y) * p.w + (x0 - p.x) + w), y * w);
  return { x: x0, y: y0, w, h, data };
}
/** Step 8: m = 255 − floor(((255−a)(255−b) + 127)/255) over the union of the two boxes (0 outside each). */
function unionPlanes(a: Plane, b: Plane): Plane {
  const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y), x1 = Math.max(a.x + a.w, b.x + b.w), y1 = Math.max(a.y + a.h, b.y + b.h);
  const w = x1 - x0, h = y1 - y0, data = new Uint8Array(w * h);
  const at = (p: Plane, x: number, y: number) => (x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h ? p.data[(y - p.y) * p.w + (x - p.x)]! : 0);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[(y - y0) * w + (x - x0)] = 255 - mul255(255 - at(a, x, y), 255 - at(b, x, y));
  return { x: x0, y: y0, w, h, data };
}
/** The smallest box holding every non-zero byte (w = h = 0 when there is none): the compositor's fast path reads it. */
function trim(p: Plane): Coverage {
  let x0 = p.w, y0 = p.h, x1 = -1, y1 = -1;
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) if (p.data[y * p.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return EMPTY;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  if (w === p.w && h === p.h) return p;
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) data.set(p.data.subarray((y0 + y) * p.w + x0, (y0 + y) * p.w + x0 + w), y * w);
  return { x: p.x + x0, y: p.y + y0, w, h, data };
}
/**
 * The outline of one subject placed in frame px (step 1, before quantisation), as look.ts inLayerSpace places a layer: what the
 * editor's dashed outline draws (SubjectOutline.tsx) and what step 1 quantises. LEAD-BUILT (pure geometry; subjectCoverage.test.ts).
 */
export function placedOutline(subject: ResolvedSubject, content: LayerBox): [number, number][] {
  const a = (content.rotation * Math.PI) / 180, c = Math.cos(a) * content.scale, s = Math.sin(a) * content.scale;
  return subject.polygon.map(([lx, ly]) => { const px = lx * content.w, py = ly * content.h; return [content.cx + c * px - s * py, content.cy + s * px + c * py]; });
}

// ---------------------------------------------------------------- the digest check (plan check 6 / proof B6)
/**
 * Ten seeded inputs (shapes, rotations, scales, feathers, opacities, occluders) of the digest check: subjectCoverage.test.ts pins
 * the SHA-256 of `coverageDigestBytes` of their coverages in Node; the proof recomputes them in Chromium and compares. The seed
 * generator is integer-only (mulberry32), so both runtimes build the same inputs.
 */
export function coverageSampleInputs(): CoverageInput[] {
  let t = 0x5eed_b0d1;
  const rnd = (): number => { t = (t + 0x6d2b79f5) | 0; let z = Math.imul(t ^ (t >>> 15), 1 | t); z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z; return ((z ^ (z >>> 14)) >>> 0) / 4294967296; };
  const pick = (k: number): number => Math.floor(rnd() * k);
  const W = 320, H = 180;
  const box = (): LayerBox => ({ cx: 40 + pick(240) + pick(256) / 256, cy: 20 + pick(140) + pick(256) / 256, w: 120 + pick(200), h: 80 + pick(120), rotation: [0, 0, 7.5, -30, 90][pick(5)]!, scale: [1, 1, 0.75, 1.3][pick(4)]! });
  const outline = (): [number, number][] => {
    const kind = pick(3), cx = (pick(41) - 20) / 100, cy = (pick(41) - 20) / 100, hw = 0.08 + pick(30) / 100, hh = 0.08 + pick(30) / 100;
    if (kind === 0) { const out: [number, number][] = []; for (let k = 0; k < 72; k++) { const a = (2 * Math.PI * k) / 72; out.push([cx + hw * Math.cos(a), cy + hh * Math.sin(a)]); } return out; }
    if (kind === 1) return [[cx - hw, cy - hh], [cx + hw, cy - hh], [cx + hw, cy + hh], [cx - hw, cy + hh]];
    const n = 3 + pick(30), out: [number, number][] = [];
    for (let k = 0; k < n; k++) out.push([cx + (rnd() * 2 - 1) * hw, cy + (rnd() * 2 - 1) * hh]);
    return out;
  };
  return Array.from({ length: 10 }, () => ({
    width: W, height: H,
    pictures: Array.from({ length: 1 + pick(2) }, () => {
      const content = box();
      return {
        subject: { v: 1, shape: 'polygon', polygon: outline(), feather: [0, 0, 0.004, 0.01][pick(4)]!, state: 'fixed', active: true, sourceFrame: 0 } as ResolvedSubject,
        content, rect: pick(3) ? content : box(),
        opacity: [1, 1, 0.5, 0.8][pick(4)]!,
        between: Array.from({ length: pick(3) }, () => ({ rect: box(), opacity: [1, 0.6][pick(2)]! })),
      };
    }),
  }));
}
/** The bytes the digest is taken of: per coverage x, y, w, h as 4 little-endian u32, then its w·h bytes. */
export function coverageDigestBytes(covs: readonly Coverage[]): Uint8Array {
  const out = new Uint8Array(covs.reduce((n, c) => n + 16 + c.data.length, 0));
  const v = new DataView(out.buffer);
  let at = 0;
  for (const c of covs) { [c.x, c.y, c.w, c.h].forEach((n, k) => v.setUint32(at + 4 * k, n >>> 0, true)); out.set(c.data, at + 16); at += 16 + c.data.length; }
  return out;
}
