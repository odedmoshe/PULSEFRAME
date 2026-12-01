/**
 * The painter of «ציור חי» drawings (wave 8 ink; core inkContract.ts; the carrier's painter contract is drawnPainters.ts). Lead
 * pre-pass: the exact drawing rule of each brush, as constants and signatures; W2 built the bodies and set INK_PAINTER_BUILT,
 * which registers the painter for the kind `ink` when this module is imported (engine index.ts). A build without it reports
 * `drawn.ink` (the carrier's rule), so a preview says so and a still or an export refuses.
 *
 * THE RULE (one stroke; preview, still and export run it through the one compositor, ADR-0005):
 * - Units: a point (x, y) is at (x / INK_UNIT · H, y / INK_UNIT · H) pixels from the anchor, H = env.height (the context is already at
 *   the anchor, rotated and scaled, one unit one output pixel). The width w px = stroke.width / INK_UNIT · H.
 * - Geometry: a polyline (lineTo, no curves) through the first `points` points of inkStrokeProgress(at, t, inkDrawnMs(payload,
 *   env.clipTime, env.fps)), then `frac` of the next segment (linear). lineCap = lineJoin = 'round'. A stroke of one reached point is
 *   a dot of diameter w (a zero-length round-capped line, drawn as an arc fill so every browser draws it). points === 0: nothing.
 *   Simplification left every point within 0.65 px of the raw stroke at 1080 lines (INK_SIMPLIFY_EPS), so no curve is fitted.
 * - Opaque: the painter never reads or sets the clip's opacity; the compositor fades the whole drawing through its buffer once
 *   (carrier, ink-verify C7), so crossings of two strokes never darken under a fade.
 * - marker «טוש»: the stroke in its colour at alpha 1, straight onto the layer.
 * - highlighter «מדגש»: the stroke drawn OPAQUE into the silhouette slot (TEXT_FX_SLOTS.silhouette), then that slot composited onto
 *   the layer once with source-over at HIGHLIGHTER_ALPHA. Decided against 'multiply': it vanishes on dark footage, and the Node pixel
 *   stand-in (drawn.test.ts) models source-over and destination-in only, so source-over at an alpha is the rule both it and Chromium
 *   compute (Chromium to 8-bit rounding). A stroke crossing itself is not darker; two highlighter strokes crossing are (as on paper).
 * - neon «ניאון»: the stroke at width w in opaque white into the silhouette slot, then textEffects `glow(ctx, S, box, {color, radiusFrac,
 *   intensity: NEON.intensity}, NEON.glowRadius · w)` (three blurs added with 'lighter'; it writes TEXT_FX_SLOTS.work and work2), then
 *   a core line of NEON.coreWidth · w in mixToWhite(colour, NEON.coreToWhite) at alpha 1. Without ctx.filter: no glow, the core and the
 *   stroke only, and env.note('drawn.ink.glow', …) — the title precedent (textEffects 'text.glow').
 * - Scratch: only TEXT_FX_SLOTS 10–12 (the title looks' own slots; a title and a drawing are never painted at the same time). No new
 *   slot (ink-verify C7's second half: slot 17/18 of the plan are not needed). Never 0–2 (layer buffer, effects), 8 (taps), 13–16.
 *   The silhouette slot is cleared over the stroke's device box before and after use.
 * - Order: strokes in stored order, each finished before the next. No clock, no randomness (no wiggle, no chalk in version 1).
 */
import type * as T from '@pulseframe/time';
import { INK_UNIT, inkDrawnMs, inkStrokeProgress, unpackInkPoints, type InkBrush, type InkPayload, type InkStroke } from '@pulseframe/core';
import type { Ctx2D } from './compositor2d.ts';
import { drawnPainter, registerDrawnPainter, type DrawnPaintEnv, type DrawnPainter } from './drawnPainters.ts';
import { deviceBox, glow, TEXT_FX_SLOTS } from './textEffects.ts';
import { scratch } from './look.ts';

/** True: paintInk is built and registered for the kind `ink`. */
export const INK_PAINTER_BUILT = true;

export const HIGHLIGHTER_ALPHA = 0.45;
export const NEON = { glowRadius: 1.5, coreWidth: 0.45, coreToWhite: 0.7, intensity: 1 } as const;
/** The scratch slots the painter may use (and no other). */
export const INK_SCRATCH_SLOTS = [TEXT_FX_SLOTS.silhouette, TEXT_FX_SLOTS.work, TEXT_FX_SLOTS.work2] as const;
export const INK_GLOW_NOTE = 'drawn.ink.glow';

/** How the painter composites one brush (the table the tests read). */
export const INK_BRUSH_RULES: Readonly<Record<InkBrush, { via: 'direct' | 'silhouette' | 'glow'; alpha: number }>> = {
  marker: { via: 'direct', alpha: 1 },
  highlighter: { via: 'silhouette', alpha: HIGHLIGHTER_ALPHA },
  neon: { via: 'glow', alpha: 1 },
};

/** `#RRGGBB` mixed toward white by `k` ∈ [0, 1] per channel, rounded to integers (the neon core). */
export function mixToWhite(color: string, k: number): string {
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(color);
  if (!m) throw new RangeError(`mixToWhite: ${color} is not #RRGGBB`);
  if (!(k >= 0 && k <= 1)) throw new RangeError(`mixToWhite: ${k} is outside 0…1`);
  return '#' + m.slice(1, 4).map((h) => { const c = parseInt(h, 16); return Math.round(c + (255 - c) * k).toString(16).toUpperCase().padStart(2, '0'); }).join('');
}
/** The part of one stroke reached at drawing time `drawnMs`, as pixel points around the anchor (the polyline the rule draws). */
export function inkStrokePixels(stroke: InkStroke, drawnMs: number, height: number): { xs: number[]; ys: number[]; widthPx: number } {
  const pt = unpackInkPoints(stroke.pts);
  const { points, frac } = inkStrokeProgress(stroke.at, pt.t, drawnMs);
  const k = height / INK_UNIT, xs: number[] = [], ys: number[] = [];
  for (let j = 0; j < points; j++) { xs.push(pt.x[j]! * k); ys.push(pt.y[j]! * k); }
  if (points > 0 && frac > 0) {
    const x0 = pt.x[points - 1]!, y0 = pt.y[points - 1]!, x1 = pt.x[points]!, y1 = pt.y[points]!;
    xs.push((x0 + frac * (x1 - x0)) * k); ys.push((y0 + frac * (y1 - y0)) * k);
  }
  return { xs, ys, widthPx: stroke.width * k };
}
/** True when every point of the polyline is the same point (it is then drawn as a dot). */
const isDot = (xs: readonly number[], ys: readonly number[]) => xs.every((x, i) => x === xs[0] && ys[i] === ys[0]);
/** The polyline (round caps and joins) at width w in `style`, or the dot of diameter w (an arc fill: every browser draws it). */
function strokeShape(c: Ctx2D, xs: readonly number[], ys: readonly number[], w: number, style: string): void {
  c.beginPath();
  if (isDot(xs, ys)) {
    c.arc(xs[0]!, ys[0]!, w / 2, 0, 2 * Math.PI);
    c.fillStyle = style;
    c.fill();
    return;
  }
  c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = w; c.strokeStyle = style;
  c.moveTo(xs[0]!, ys[0]!);
  for (let j = 1; j < xs.length; j++) c.lineTo(xs[j]!, ys[j]!);
  c.stroke();
}
const GLOW_UNAVAILABLE = "this browser's canvas has no filter, so the neon glow of the drawing cannot be drawn";
/** One stroke by its brush's rule (above). */
export function paintInkStroke(ctx: Ctx2D, stroke: InkStroke, drawnMs: number, env: DrawnPaintEnv): void {
  const { xs, ys, widthPx: w } = inkStrokePixels(stroke, drawnMs, env.height);
  if (!xs.length) return;
  const via = INK_BRUSH_RULES[stroke.brush].via;
  const core = () => strokeShape(ctx, xs, ys, NEON.coreWidth * w, mixToWhite(stroke.color, NEON.coreToWhite));
  ctx.save();
  try {
    if (via === 'direct') { strokeShape(ctx, xs, ys, w, stroke.color); return; }
    if (via === 'glow' && !('filter' in ctx)) {
      env.note(INK_GLOW_NOTE, GLOW_UNAVAILABLE);
      strokeShape(ctx, xs, ys, w, stroke.color);
      core();
      return;
    }
    // the silhouette slot, in device space, inside the stroke's device box (widened by the glow's reach)
    const m = ctx.getTransform(), scale = Math.hypot(m.a, m.b);
    const glowPx = via === 'glow' ? NEON.glowRadius * w * scale : 0;
    const cw = ctx.canvas.width, ch = ctx.canvas.height;
    const box = deviceBox(xs.map((x, i) => ({ x: m.a * x + m.c * ys[i]! + m.e, y: m.b * x + m.d * ys[i]! + m.f })), (w / 2) * scale + 3 * glowPx + 2, cw, ch);
    if (!box) return; // entirely outside the canvas
    const S = scratch(TEXT_FX_SLOTS.silhouette, cw, ch); // cleared whole when fetched
    S.ctx.setTransform(m);
    if (via === 'silhouette') {
      strokeShape(S.ctx, xs, ys, w, stroke.color);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = ctx.globalAlpha * HIGHLIGHTER_ALPHA;
      ctx.drawImage(S.canvas, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
    } else {
      strokeShape(S.ctx, xs, ys, w, '#FFFFFF');
      glow(ctx, S, box, { color: stroke.color, radiusFrac: NEON.glowRadius, intensity: NEON.intensity }, glowPx);
      core();
    }
    S.ctx.setTransform(1, 0, 0, 1, 0, 0);
    S.ctx.clearRect(box.x, box.y, box.w, box.h);
  } finally { ctx.restore(); }
}
/** The registered painter: drawnMs = inkDrawnMs(payload, env.clipTime, env.fps), then every stroke in order. */
export const paintInk: DrawnPainter = (ctx, payload, env) => {
  const p = payload as InkPayload;
  const drawnMs = inkDrawnMs(p, env.clipTime as T.RationalTime, env.fps);
  for (const s of p.strokes) paintInkStroke(ctx, s, drawnMs, env);
};
if (INK_PAINTER_BUILT && !drawnPainter('ink')) registerDrawnPainter('ink', paintInk); // the guard: a module evaluated twice (dev reload) keeps the first
