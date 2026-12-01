/**
 * The painter of «ציור חי» drawings (wave 8 ink; inkPainter.ts): the rule table, the scratch slots, and the painter's pixels.
 *
 * The pixel checks run the real evaluate + drawGraph (or the painter directly) in Node on a PIXEL STAND-IN canvas (TEST DOUBLE,
 * below; a copy of drawn.test.ts's, extended): exact straight-alpha arithmetic in floating point for source-over, destination-in,
 * lighter and source-in (fillRect only); a pixel is covered when its CENTRE lies inside the shape, no antialiasing. Paths: a stroke
 * covers the pixels within half the line width of its polyline (the round-capped, round-joined shape; any other cap or join throws),
 * a fill covers only full-circle arcs. drawImage takes the 1-, 3- and 9-argument forms; `filter: blur(r px)` on drawImage is a
 * separable Gaussian of standard deviation r on premultiplied colour. It shows which pixels the painter's calls cover and how they
 * mix, not what Chromium's 8-bit, antialiased canvas makes of them (proof:ink I4–I5 measure that on real stills).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, INK_UNIT, inkStrokeProgress, packInkPoints, type DrawnClip, type InkPayload, type InkStroke, type InkStrokeIn, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { evaluate } from './evaluate.ts';
import { drawGraph, type Ctx2D, type FrameProvider } from './compositor2d.ts';
import { drawnPainter, noPainterId, type DrawnPaintEnv } from './drawnPainters.ts';
import { HIGHLIGHTER_ALPHA, INK_BRUSH_RULES, INK_GLOW_NOTE, INK_PAINTER_BUILT, INK_SCRATCH_SLOTS, inkStrokePixels, mixToWhite, NEON, paintInk, paintInkStroke } from './inkPainter.ts';
import { glow, TEXT_FX_SLOTS } from './textEffects.ts';
import { scratch } from './look.ts';
import { CANVAS_TRANSITION_SLOT } from './canvasTransitions.ts';
import { TAP_PLACE_SLOT } from './taps.ts';
import { ADJUST_PASS_SLOT } from './evaluate.ts';
import { REGION_COPY_SLOT, REGION_MASK_SLOT } from './look.ts';

// every scratch slot asked for (by the painter, glow() and the compositor), and the buffer it got: the slot checks read this log
const rec = vi.hoisted(() => ({ log: [] as number[], bufs: new Map<number, { canvas: unknown }>() }));
vi.mock('./look.ts', async (importOriginal) => {
  const mod = await importOriginal<typeof import('./look.ts')>();
  return { ...mod, scratch: (slot: number, w: number, h: number) => { const b = mod.scratch(slot, w, h); rec.log.push(slot); rec.bufs.set(slot, b); return b; } };
});

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const line: InkStrokeIn = { brush: 'neon', color: '#FFCC00', width: 80, at: 0, x: [0, 500, 1000], y: [0, 0, 0], t: [0, 100, 200] };

// ---------- PIXEL STAND-IN (labelled test double; drawn.test.ts's, extended for paths, arcs, lighter, source-in, blur and drawImage boxes) ----------
type M = [number, number, number, number, number, number];
const mul = (m: M, a: number, b: number, c: number, d: number, e: number, f: number): M => [m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d, m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5]];
const parseColour = (s: unknown): [number, number, number] => {
  const h = String(s);
  if (/^#[0-9a-f]{3}$/i.test(h)) return [0, 1, 2].map((i) => parseInt(h[i + 1]! + h[i + 1]!, 16) / 255) as [number, number, number];
  if (!/^#[0-9a-f]{6}$/i.test(h)) throw new Error(`stand-in: colour ${h} not modelled`);
  return [0, 2, 4].map((i) => parseInt(h.slice(1 + i, 3 + i), 16) / 255) as [number, number, number];
};
type Sub = { kind: 'poly'; pts: [number, number][] } | { kind: 'arc'; cx: number; cy: number; r: number };
const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
  const u = L === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L));
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
};
class PixelCanvas {
  readonly px: Float64Array;
  readonly ctx: Ctx2D;
  /** Device line widths of every stroke() call, in order. */
  readonly strokes: { width: number; style: string }[] = [];
  constructor(public width: number, public height: number, opts: { filter?: boolean } = {}) {
    this.px = new Float64Array(width * height * 4);
    const canvas = this, hasFilter = opts.filter !== false;
    const st: Record<string, unknown> & { m: M; globalAlpha: number; globalCompositeOperation: string } = {
      m: [1, 0, 0, 1, 0, 0], globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
      imageSmoothingEnabled: true, imageSmoothingQuality: 'low', ...(hasFilter ? { filter: 'none' } : {}),
    };
    const stack: (typeof st)[] = [];
    let path: Sub[] = [];
    const dev = (x: number, y: number): [number, number] => { const [a, b, c, d, e, f] = st.m; return [a * x + c * y + e, b * x + d * y + f]; };
    const scaleOf = () => Math.hypot(st.m[0], st.m[1]);
    const blend = (i: number, r: number, g: number, b: number, a: number) => {
      const d = canvas.px, op = st.globalCompositeOperation;
      if (op === 'destination-in') { d[i + 3] = d[i + 3]! * a; return; }
      if (op === 'lighter') {
        const da = d[i + 3]!, oa = Math.min(1, a + da);
        if (oa === 0) { d.fill(0, i, i + 4); return; }
        d[i] = Math.min(1, r * a + d[i]! * da) / oa; d[i + 1] = Math.min(1, g * a + d[i + 1]! * da) / oa; d[i + 2] = Math.min(1, b * a + d[i + 2]! * da) / oa; d[i + 3] = oa;
        return;
      }
      if (op !== 'source-over') throw new Error(`stand-in: composite ${op} not modelled here`);
      const da = d[i + 3]!, oa = a + da * (1 - a);
      if (oa === 0) { d.fill(0, i, i + 4); return; }
      d[i] = (r * a + d[i]! * da * (1 - a)) / oa; d[i + 1] = (g * a + d[i + 1]! * da * (1 - a)) / oa; d[i + 2] = (b * a + d[i + 2]! * da * (1 - a)) / oa; d[i + 3] = oa;
    };
    /** Covers the device pixels whose centre passes `inside`, within the device box. */
    const cover = (inside: (X: number, Y: number) => boolean, x0: number, y0: number, x1: number, y1: number, style: unknown) => {
      const [r, g, b] = parseColour(style);
      for (let py = Math.max(0, Math.floor(y0)); py <= Math.min(canvas.height - 1, Math.ceil(y1)); py++)
        for (let qx = Math.max(0, Math.floor(x0)); qx <= Math.min(canvas.width - 1, Math.ceil(x1)); qx++)
          if (inside(qx + 0.5, py + 0.5)) blend((py * canvas.width + qx) * 4, r, g, b, st.globalAlpha);
    };
    const api: Record<string, unknown> = {
      canvas,
      save: () => stack.push({ ...st, m: [...st.m] as M }), restore: () => { const s = stack.pop(); if (s) { for (const k of Object.keys(st)) if (!(k in s)) delete st[k]; Object.assign(st, s); } },
      setTransform: (a: number | { a: number; b: number; c: number; d: number; e: number; f: number }, b?: number, c?: number, d?: number, e?: number, f?: number) => { st.m = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b!, c!, d!, e!, f!]; },
      getTransform: () => { const [a, b, c, d, e, f] = st.m; return { a, b, c, d, e, f }; },
      translate: (x: number, y: number) => { st.m = mul(st.m, 1, 0, 0, 1, x, y); },
      scale: (x: number, y: number) => { st.m = mul(st.m, x, 0, 0, y, 0, 0); },
      rotate: (r: number) => { const c = Math.cos(r), s = Math.sin(r); st.m = mul(st.m, c, s, -s, c, 0, 0); },
      clearRect: (x?: number, y?: number, w?: number, h?: number) => {
        if (x === undefined) { canvas.px.fill(0); return; }
        const [a, b, c, d] = st.m;
        if (a !== 1 || b !== 0 || c !== 0 || d !== 1) throw new Error('stand-in: clearRect under a transform not modelled');
        const [X, Y] = dev(x, y!);
        for (let py = Math.max(0, Math.round(Y)); py < Math.min(canvas.height, Math.round(Y + h!)); py++) canvas.px.fill(0, (py * canvas.width + Math.max(0, Math.round(X))) * 4, (py * canvas.width + Math.min(canvas.width, Math.round(X + w!))) * 4);
      },
      fillRect: (x: number, y: number, w: number, h: number) => {
        const [a, b, c, d, e, f] = st.m, det = a * d - b * c;
        const [r, g, bl] = parseColour(st.fillStyle);
        for (let py = 0; py < canvas.height; py++) for (let qx = 0; qx < canvas.width; qx++) {
          const X = qx + 0.5 - e, Y = py + 0.5 - f, u = (d * X - c * Y) / det, v = (-b * X + a * Y) / det;
          if (!(u >= Math.min(x, x + w) && u < Math.max(x, x + w) && v >= Math.min(y, y + h) && v < Math.max(y, y + h))) continue;
          const i = (py * canvas.width + qx) * 4;
          if (st.globalCompositeOperation === 'source-in') { canvas.px[i] = r; canvas.px[i + 1] = g; canvas.px[i + 2] = bl; canvas.px[i + 3] = canvas.px[i + 3]! * st.globalAlpha; continue; } // inside the rect only
          blend(i, r, g, bl, st.globalAlpha);
        }
      },
      beginPath: () => { path = []; },
      moveTo: (x: number, y: number) => { path.push({ kind: 'poly', pts: [dev(x, y)] }); },
      lineTo: (x: number, y: number) => { const s = path[path.length - 1]; if (!s || s.kind !== 'poly') throw new Error('stand-in: lineTo without moveTo'); s.pts.push(dev(x, y)); },
      arc: (x: number, y: number, r: number, a0: number, a1: number) => {
        if (a0 !== 0 || Math.abs(a1 - 2 * Math.PI) > 1e-12) throw new Error('stand-in: only full circles are modelled');
        const [cx, cy] = dev(x, y);
        path.push({ kind: 'arc', cx, cy, r: r * scaleOf() });
      },
      stroke: () => {
        if (st.lineCap !== 'round' || st.lineJoin !== 'round') throw new Error(`stand-in: lineCap ${String(st.lineCap)} / lineJoin ${String(st.lineJoin)} not modelled (only round)`);
        const w = Number(st.lineWidth) * scaleOf(), h = w / 2;
        canvas.strokes.push({ width: w, style: String(st.strokeStyle) });
        for (const s of path) {
          if (s.kind !== 'poly') throw new Error('stand-in: stroking an arc is not modelled');
          if (s.pts.length < 2) throw new Error('stand-in: a zero-length subpath is not modelled (browsers differ)');
          const xs = s.pts.map((p) => p[0]), ys = s.pts.map((p) => p[1]);
          cover((X, Y) => { for (let j = 1; j < s.pts.length; j++) if (segDist(X, Y, s.pts[j - 1]![0], s.pts[j - 1]![1], s.pts[j]![0], s.pts[j]![1]) <= h) return true; return false; }, Math.min(...xs) - h, Math.min(...ys) - h, Math.max(...xs) + h, Math.max(...ys) + h, st.strokeStyle);
        }
      },
      fill: () => {
        for (const s of path) {
          if (s.kind !== 'arc') throw new Error('stand-in: filling a polygon is not modelled');
          cover((X, Y) => Math.hypot(X - s.cx, Y - s.cy) <= s.r, s.cx - s.r, s.cy - s.r, s.cx + s.r, s.cy + s.r, st.fillStyle);
        }
      },
      drawImage: (src: PixelCanvas, ...n: number[]) => {
        if (!(src instanceof PixelCanvas)) throw new Error('stand-in: only stand-in canvases are drawn');
        let sx = 0, sy = 0, sw = src.width, sh = src.height, dx = 0, dy = 0;
        if (n.length === 2) [dx, dy] = n as [number, number];
        else if (n.length === 8) {
          [sx, sy, sw, sh, dx, dy] = n as [number, number, number, number, number, number];
          if (n[6] !== sw || n[7] !== sh) throw new Error('stand-in: scaled drawImage not modelled');
          const [a, b, c, d, e, f] = st.m;
          if (a !== 1 || b !== 0 || c !== 0 || d !== 1 || e !== 0 || f !== 0) throw new Error('stand-in: drawImage of a box under a transform not modelled');
        } else if (n.length !== 0) throw new Error(`stand-in: drawImage with ${n.length} numbers not modelled`);
        const blur = /^blur\(([\d.]+)px\)$/.exec(String(st.filter ?? 'none'));
        const sigma = blur ? Number(blur[1]) : 0, pad = sigma > 0 ? Math.ceil(3 * sigma) : 0;
        // the source box, premultiplied, padded by the blur's reach
        const bw = sw + 2 * pad, bh = sh + 2 * pad;
        let P = new Float64Array(bw * bh * 4);
        for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
          const X = sx + x, Y = sy + y;
          if (X < 0 || Y < 0 || X >= src.width || Y >= src.height) continue;
          const i = (Y * src.width + X) * 4, o = ((y + pad) * bw + x + pad) * 4, a = src.px[i + 3]!;
          P[o] = src.px[i]! * a; P[o + 1] = src.px[i + 1]! * a; P[o + 2] = src.px[i + 2]! * a; P[o + 3] = a;
        }
        if (sigma > 0) {
          const k: number[] = [];
          for (let j = -pad; j <= pad; j++) k.push(Math.exp(-(j * j) / (2 * sigma * sigma)));
          const sum = k.reduce((s, v) => s + v, 0);
          for (const [ox, oy] of [[1, 0], [0, 1]] as const) {
            const Q = new Float64Array(P.length);
            for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) for (let c = 0; c < 4; c++) {
              let v = 0;
              for (let j = -pad; j <= pad; j++) { const X = x + j * ox, Y = y + j * oy; if (X >= 0 && Y >= 0 && X < bw && Y < bh) v += P[(Y * bw + X) * 4 + c]! * k[j + pad]!; }
              Q[(y * bw + x) * 4 + c] = v / sum;
            }
            P = Q;
          }
        }
        for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
          const X = dx + x - pad, Y = dy + y - pad;
          if (X < 0 || Y < 0 || X >= canvas.width || Y >= canvas.height) continue;
          const o = (y * bw + x) * 4, a = P[o + 3]!;
          if (a === 0 && st.globalCompositeOperation !== 'destination-in') continue;
          blend((Y * canvas.width + X) * 4, a ? P[o]! / a : 0, a ? P[o + 1]! / a : 0, a ? P[o + 2]! / a : 0, a * st.globalAlpha);
        }
      },
    };
    this.ctx = new Proxy(api, {
      get: (t, k: string) => (k in t ? t[k] : k in st ? st[k] : () => {}),
      set: (_t, k: string, v) => { if (k === 'filter' && !hasFilter) return true; st[k] = v; return true; },
      has: (t, k: string) => k in t || k in st,
    }) as unknown as Ctx2D;
  }
  getContext() { return this.ctx; }
  at(x: number, y: number) { const i = (y * this.width + x) * 4; return [...this.px.slice(i, i + 4)].map((v) => Math.round(v * 1e6) / 1e6); }
}
beforeAll(() => { vi.stubGlobal('OffscreenCanvas', PixelCanvas); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => { rec.log.length = 0; rec.bufs.clear(); });

// ---------- helpers ----------
let seed = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `ik${seed++}_`, actor: 'test' });
function inkDoc(strokes: InkStrokeIn[], o: { w?: number; h?: number; play?: 'drawn' | 'all'; duration?: number } = {}) {
  const r = tx(createProject({ id: 'prj_ink', name: 'I', width: o.w ?? 320, height: o.h ?? 180, frameRate: R }), [{ op: 'add_ink', args: { start: f(0), strokes, ...(o.play ? { play: o.play } : {}), ...(o.duration ? { duration: f(o.duration) } : {}) } }]);
  return { doc: r.doc, clipId: r.results[0]!.output!.clipId as string };
}
const noPictures: FrameProvider = async () => null;
async function picture(doc: ProjectDocument, frame: number) {
  const s = doc.settings;
  const c = new PixelCanvas(s.width, s.height);
  const res = await drawGraph(c.ctx, evaluate(doc, f(frame)), noPictures);
  return Object.assign(c, { res });
}
/** A stroke as stored (packed), for calling the painter directly. */
const stored = (brush: InkStroke['brush'], color: string, width: number, at: number, x: number[], y: number[], t: number[]): InkStroke => ({ brush, color, width, at, n: x.length, pts: packInkPoints({ x, y, t }) });
const payloadOf = (strokes: InkStroke[], play: 'drawn' | 'all' = 'all'): InkPayload => ({ kind: 'ink', v: 1, play, speed: '1', strokes }) as InkPayload;
/** The painter called the way the compositor calls it: the context at the anchor (here the frame centre). */
function paintDirect(c: PixelCanvas, p: InkPayload, clipTime: T.RationalTime = T.ZERO, notes: [string, string][] = []) {
  c.ctx.save();
  c.ctx.translate(c.width / 2, c.height / 2);
  const env: DrawnPaintEnv = { width: c.width, height: c.height, clipTime, localFrame: T.frameIndexAt(clipTime, R), fps: R, note: (id, why) => notes.push([id, why]) };
  paintInk(c.ctx, p, env);
  c.ctx.restore();
  return notes;
}
const black = (c: PixelCanvas) => { c.ctx.fillStyle = '#000000'; c.ctx.fillRect(0, 0, c.width, c.height); return c; };
const rgb = (hex: string) => parseColour(hex);

describe('the ink painter contract', () => {
  it('INK_PAINTER_BUILT is true and drawnPainter("ink") is paintInk; a frame with a drawing is drawn with nothing reported', async () => {
    expect(INK_PAINTER_BUILT).toBe(true);
    expect(drawnPainter('ink')).toBe(paintInk);
    expect(noPainterId('ink')).toBe('drawn.ink');
    const doc = applyTransaction(createProject({ id: 'prj_inkp', name: 'P', width: 64, height: 36, frameRate: R }), [{ op: 'add_ink', args: { start: f(0), strokes: [line] } }], { idSeed: 'ip_', actor: 'test' }).doc;
    const g = evaluate(doc, f(3));
    const layer = g.layers.find((l) => l.kind === 'drawn');
    expect(layer && layer.kind === 'drawn' && layer.drawn.kind).toBe('ink');
    const p = await picture(doc, 3);
    expect(p.res).toMatchObject({ missing: [], unavailableEffects: [] });
  });
  it('the brush table and the scratch slots: highlighter source-over at an alpha, neon through the title glow, only slots 10–12', () => {
    expect(INK_BRUSH_RULES).toEqual({ marker: { via: 'direct', alpha: 1 }, highlighter: { via: 'silhouette', alpha: HIGHLIGHTER_ALPHA }, neon: { via: 'glow', alpha: 1 } });
    expect([...INK_SCRATCH_SLOTS]).toEqual([TEXT_FX_SLOTS.silhouette, TEXT_FX_SLOTS.work, TEXT_FX_SLOTS.work2]);
    for (const taken of [0, 1, 2, TAP_PLACE_SLOT, CANVAS_TRANSITION_SLOT, ADJUST_PASS_SLOT, REGION_COPY_SLOT, REGION_MASK_SLOT]) expect(INK_SCRATCH_SLOTS as readonly number[]).not.toContain(taken);
  });
  it('mixToWhite: each channel moved toward 255 by k and rounded; upper case; refuses a non-#RRGGBB colour', () => {
    expect(mixToWhite('#FFCC00', 0.7)).toBe('#FFF0B3'); // 204 + 51·0.7 = 239.7 → F0; 0 + 255·0.7 = 178.5 → B3 (round half up)
    expect(mixToWhite('#123456', 0)).toBe('#123456');
    expect(mixToWhite('#abcdef', 1)).toBe('#FFFFFF');
    expect(() => mixToWhite('#FFF', 0.5)).toThrow(RangeError);
    expect(() => mixToWhite('#FFFFFF', 1.5)).toThrow(RangeError);
  });
});

describe('builders (W2): geometry and the play rule', () => {
  it('round caps and joins: a 3-point marker polyline covers exactly the pixels of the round-capped, round-joined model (stand-in)', async () => {
    const W = 320, H = 180, width = 300, x = [-5000, 0, 4000], y = [-2000, 2500, -1500];
    const { doc } = inkDoc([{ brush: 'marker', color: '#FF0000', width, at: 0, x, y, t: [0, 10, 20] }], { play: 'all' });
    const p = await picture(doc, 0);
    expect(p.res).toMatchObject({ missing: [], unavailableEffects: [] });
    // the model, from the op's own arrays (frame centre, frame-height units), independent of the anchor the op chose
    const k = H / INK_UNIT, X = x.map((v) => W / 2 + v * k), Y = y.map((v) => H / 2 + v * k), half = (width * k) / 2;
    const inRound = (qx: number, qy: number) => [0, 1].some((j) => segDist(qx, qy, X[j]!, Y[j]!, X[j + 1]!, Y[j + 1]!) <= half);
    /** butt caps: only the part of each segment between its end lines (no cap, a bevel-less join) */
    const inButt = (qx: number, qy: number) => [0, 1].some((j) => { const dx = X[j + 1]! - X[j]!, dy = Y[j + 1]! - Y[j]!, L = Math.hypot(dx, dy), u = ((qx - X[j]!) * dx + (qy - Y[j]!) * dy) / L; return u >= 0 && u <= L && segDist(qx, qy, X[j]!, Y[j]!, X[j + 1]!, Y[j + 1]!) <= half; });
    let lit = 0, wrong = 0, capOnly = 0;
    for (let qy = 0; qy < H; qy++) for (let qx = 0; qx < W; qx++) {
      const want = inRound(qx + 0.5, qy + 0.5), got = p.at(qx, qy);
      if (want) lit++;
      if (want && !inButt(qx + 0.5, qy + 0.5)) capOnly++;
      if (JSON.stringify(got) !== JSON.stringify(want ? [1, 0, 0, 1] : [0, 0, 0, 1])) wrong++;
    }
    expect({ wrong, litAtLeast: lit > 500, capPixels: capOnly > 10 }).toEqual({ wrong: 0, litAtLeast: true, capPixels: true });
    expect(p.strokes).toEqual([{ width: width * k, style: '#FF0000' }]);
  });
  it('widths in frame-height units: the same drawing at 320×180 and 640×360 has line widths in the ratio 2 (calls exact; pixels ±1 px of centre sampling)', async () => {
    const s: InkStrokeIn = { brush: 'marker', color: '#FFFFFF', width: 200, at: 0, x: [-6000, 6000], y: [0, 0], t: [0, 100] };
    const small = await picture(inkDoc([s], { play: 'all' }).doc, 0), big = await picture(inkDoc([s], { w: 640, h: 360, play: 'all' }).doc, 0);
    expect(big.strokes[0]!.width).toBeCloseTo(2 * small.strokes[0]!.width, 12);
    expect(small.strokes[0]!.width).toBeCloseTo(3.6, 12);
    const thick = (c: PixelCanvas) => { let n = 0; for (let y = 0; y < c.height; y++) if (c.at(c.width / 2, y)[0] === 1) n++; return n; };
    const a = thick(small), b = thick(big);
    expect(Math.abs(a - 3.6)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 7.2)).toBeLessThanOrEqual(1);
    expect(Math.abs(b - 2 * a)).toBeLessThanOrEqual(1);
  });
  it('one reached point is a dot of diameter w; points === 0 draws nothing; the partial segment ends at frac of the next segment', () => {
    const H = 180, k = H / INK_UNIT;
    // a one-point stroke: an arc fill of radius w/2, no stroke call (a zero-length line is drawn differently by browsers)
    const dot = black(new PixelCanvas(320, H));
    paintDirect(dot, payloadOf([stored('marker', '#00FF00', 400, 0, [1000], [-500], [0])]));
    expect(dot.strokes).toEqual([]);
    const cx = 160 + 1000 * k, cy = 90 - 500 * k, r = (400 * k) / 2;
    let wrong = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < 320; x++) if ((dot.at(x, y)[1] === 1) !== (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= r)) wrong++;
    expect(wrong).toBe(0);
    // a stroke whose first point is not reached yet: the canvas is untouched
    const none = black(new PixelCanvas(320, H)), before = Float64Array.from(none.px);
    paintDirect(none, payloadOf([stored('neon', '#FF00FF', 100, 500, [0, 3000], [0, 0], [0, 100])], 'drawn'), f(3)); // D = 133 ms < 500
    expect(none.px).toEqual(before);
    expect(rec.log).toEqual([]);
    // the partial segment: D = 50 ms of a 0 → 100 ms segment from x 0 to 4000 ends at x 2000
    const s = stored('marker', '#FFFFFF', 100, 0, [0, 4000, 4000], [0, 0, 3000], [0, 100, 200]);
    expect(inkStrokePixels(s, 50, H)).toEqual({ xs: [0, 2000 * k], ys: [0, 0], widthPx: 100 * k });
    expect(inkStrokePixels(s, 150, H)).toEqual({ xs: [0, 4000 * k, 4000 * k], ys: [0, 0, 1500 * k], widthPx: 100 * k });
    expect(inkStrokePixels(s, Infinity, H).xs).toHaveLength(3);
    expect(inkStrokePixels(s, -1, H).xs).toEqual([]);
    // one reached point with a partial segment toward the next is a line, not a dot
    const p = black(new PixelCanvas(320, H));
    paintDirect(p, payloadOf([s], 'drawn'), T.rt(1, 60)); // D = floor((1/60 + 1/30)·1000) = 50
    expect(p.strokes).toHaveLength(1);
  });
  it('the play rule: at local frames 0, 1, 5 and on a sub-frame tap time the farthest lit pixel along a straight line is inkStrokeProgress\'s position (±1 px)', async () => {
    const x = [-8000, -6400, -4800, -3200, -1600, 0, 1600, 3200, 4800, 6400, 8000], t = [0, 50, 120, 200, 260, 400, 450, 600, 700, 820, 1000];
    const width = 100, H = 180, k = H / INK_UNIT, half = (width * k) / 2;
    const { doc } = inkDoc([{ brush: 'marker', color: '#FFFFFF', width, at: 0, x, y: x.map(() => 0), t }]);
    const tip = (drawnMs: number) => { const { points, frac } = inkStrokeProgress(0, t, drawnMs); const u = points >= x.length ? x[x.length - 1]! : x[points - 1]! + frac * (x[points]! - x[points - 1]!); return 160 + u * k + half; };
    const farthest = (c: PixelCanvas) => { let m = -1; for (let qx = 0; qx < c.width; qx++) if (c.at(qx, 90)[0] === 1) m = qx; return m + 1; }; // right edge of the last lit pixel
    const rows: { at: string; drawnMs: number; want: number; got: number }[] = [];
    for (const frame of [0, 1, 5, 20]) {
      const drawnMs = Math.floor(((frame + 1) * 1000) / 30);
      rows.push({ at: `frame ${frame}`, drawnMs, want: tip(drawnMs), got: farthest(await picture(doc, frame)) });
    }
    // a tap at 5½ frames (echo, shutter): the painter is asked for an exact sub-frame time
    const payload = (doc.sequences[doc.mainSequenceId]!.tracks.flatMap((tr) => tr.clips).find((c) => c.type === 'drawn') as DrawnClip).drawn as InkPayload;
    const tap = black(new PixelCanvas(320, H));
    paintDirect(tap, payload, T.rt(11, 60));
    rows.push({ at: 'tap 11/60 s', drawnMs: 216, want: tip(216), got: farthest(tap) });
    for (const r of rows) expect(Math.abs(r.got - r.want), JSON.stringify(r)).toBeLessThanOrEqual(1);
    expect(new Set(rows.map((r) => r.got)).size).toBe(rows.length); // every time shows a different reach
  });
});

describe('builders (W2): the brushes', () => {
  it('highlighter: one self-crossing stroke on black is uniformly HIGHLIGHTER_ALPHA × colour (no darker crossing); two crossing strokes are darker where they cross', async () => {
    // an X drawn as one stroke: down-right, up, down-left (it crosses itself at the centre)
    const one = await picture(inkDoc([{ brush: 'highlighter', color: '#FFFF00', width: 400, at: 0, x: [-3000, 3000, 3000, -3000], y: [-3000, 3000, -3000, 3000], t: [0, 10, 20, 30] }], { play: 'all' }).doc, 0);
    const a = HIGHLIGHTER_ALPHA, values = new Set<string>();
    for (let y = 0; y < 180; y++) for (let x = 0; x < 320; x++) { const v = one.at(x, y); if (v[0]! > 0) values.add(JSON.stringify(v)); }
    expect([...values]).toEqual([JSON.stringify([a, a, 0, 1].map((v) => Math.round(v * 1e6) / 1e6))]);
    expect(one.at(160, 90)).toEqual([a, a, 0, 1]);
    // two strokes crossing: the crossing has ink twice, 1 − (1 − α)² of the colour
    const two = await picture(inkDoc([
      { brush: 'highlighter', color: '#FFFF00', width: 400, at: 0, x: [-3000, 3000], y: [0, 0], t: [0, 10] },
      { brush: 'highlighter', color: '#FFFF00', width: 400, at: 20, x: [0, 0], y: [-3000, 3000], t: [0, 10] },
    ], { play: 'all' }).doc, 0);
    const twice = 1 - (1 - a) ** 2;
    expect(two.at(160, 90)[0]).toBeCloseTo(twice, 6);
    expect(two.at(130, 90)[0]).toBeCloseTo(a, 6);
    // and the silhouette slot is left clear over the stroke
    const S = rec.bufs.get(TEXT_FX_SLOTS.silhouette)!.canvas as PixelCanvas;
    expect(S.px.some((v) => v !== 0)).toBe(false);
  });
  it('neon: glow() is called with the stroke silhouette in slot 10 and writes only slots 11 and 12; a title with a glow painted after it is byte-identical to one painted alone', () => {
    const W = 320, H = 180, k = H / INK_UNIT, color = '#00AAFF';
    const neon = payloadOf([stored('neon', color, 300, 0, [-4000, 4000], [0, 0], [0, 100])]);
    const c = black(new PixelCanvas(W, H));
    rec.log.length = 0;
    paintDirect(c, neon);
    expect(rec.log[0]).toBe(TEXT_FX_SLOTS.silhouette);
    expect([...new Set(rec.log)].sort((p, q) => p - q)).toEqual([TEXT_FX_SLOTS.silhouette, TEXT_FX_SLOTS.work, TEXT_FX_SLOTS.work2]);
    // glow got the stroke's silhouette: its first work buffer holds the stroke's shape in the colour; the silhouette is cleared after
    const work = rec.bufs.get(TEXT_FX_SLOTS.work)!.canvas as PixelCanvas, S = rec.bufs.get(TEXT_FX_SLOTS.silhouette)!.canvas as PixelCanvas;
    expect(work.at(160, 90)).toEqual([...rgb(color), 1].map((v) => Math.round(v * 1e6) / 1e6));
    expect(work.at(160, 90 + Math.ceil(300 * k))[3]).toBe(0); // transparent outside the stroke (source-in keeps alpha 0)
    expect(S.px.some((v) => v !== 0)).toBe(false);
    // the picture: the core in mixToWhite(colour, 0.7) on the line; the glow lights pixels beyond the stroke's own half width
    expect(c.at(160, 90)).toEqual([...rgb(mixToWhite(color, NEON.coreToWhite)), 1].map((v) => Math.round(v * 1e6) / 1e6));
    const beyond = c.at(160, 90 + Math.ceil(150 * k) + 1);
    expect(beyond[2]).toBeGreaterThan(0);
    expect(c.at(160, 10)).toEqual([0, 0, 0, 1]);
    // the context state is as it was (the painter restores everything it sets)
    const state = (x: Ctx2D) => ({ a: x.globalAlpha, op: x.globalCompositeOperation, filter: x.filter, lw: x.lineWidth, cap: x.lineCap, join: x.lineJoin, fill: x.fillStyle, stroke: x.strokeStyle, m: x.getTransform() });
    const fresh = new PixelCanvas(W, H), before = state(fresh.ctx);
    paintDirect(fresh, neon);
    expect(state(fresh.ctx)).toEqual(before);
    // the title glow procedure (textEffects glow, as paintTitle calls it with a silhouette in slot 10) after a neon drawing, against alone
    const titleGlow = (x: PixelCanvas) => {
      const T10 = scratch(TEXT_FX_SLOTS.silhouette, W, H);
      T10.ctx.fillStyle = '#FFFFFF'; T10.ctx.fillRect(120, 70, 80, 30);
      glow(x.ctx, T10, { x: 100, y: 50, w: 120, h: 70 }, { color: '#FF3366', radiusFrac: 0.3, intensity: 0.8 }, 6);
    };
    const after = black(new PixelCanvas(W, H));
    paintDirect(after, neon);
    black(after);
    titleGlow(after);
    const alone = black(new PixelCanvas(W, H));
    titleGlow(alone);
    expect(after.px).toEqual(alone.px);
  });
  it('neon without ctx.filter: core and stroke only, and drawn.ink.glow is noted', () => {
    const H = 180, color = '#FF8800';
    const c = black(new PixelCanvas(320, H, { filter: false }));
    expect('filter' in c.ctx).toBe(false);
    const notes = paintDirect(c, payloadOf([stored('neon', color, 400, 0, [-4000, 4000], [0, 0], [0, 100])]));
    expect(notes.map((n) => n[0])).toEqual([INK_GLOW_NOTE]);
    expect(notes[0]![1]).toMatch(/no filter/);
    expect(rec.log).toEqual([]); // no scratch slot: no silhouette, no glow
    const round = (v: number[]) => v.map((x) => Math.round(x * 1e6) / 1e6);
    // w = 7.2 px, core 3.24 px: row 90 (0.5 px from the line) is core, row 92 (2.5 px) is the stroke colour, row 94 (4.5 px) is black
    expect(c.at(160, 90)).toEqual(round([...rgb(mixToWhite(color, NEON.coreToWhite)), 1]));
    expect(c.at(160, 92)).toEqual(round([...rgb(color), 1]));
    expect(c.at(160, 94)).toEqual([0, 0, 0, 1]);
    expect(c.strokes.map((s) => s.width)).toEqual([7.2, NEON.coreWidth * 7.2].map((v) => expect.closeTo(v, 12)) as unknown as number[]);
  });
});

describe('builders (W2): fades, cuts and order', () => {
  it('fade: at opacity 0.5 two crossing marker strokes are as light at the crossing as elsewhere (the carrier\'s buffer path)', async () => {
    let { doc, clipId } = inkDoc([
      { brush: 'marker', color: '#FFFFFF', width: 300, at: 0, x: [-3000, 3000], y: [0, 0], t: [0, 10] },
      { brush: 'marker', color: '#FFFFFF', width: 300, at: 20, x: [0, 0], y: [-3000, 3000], t: [0, 10] },
    ], { play: 'all' });
    doc = tx(doc, [{ op: 'set_clip_transform', args: { clipId, transform: { opacity: 0.5 } } }]).doc;
    const p = await picture(doc, 0);
    expect(p.res).toMatchObject({ missing: [], unavailableEffects: [] });
    expect(p.at(130, 90)).toEqual([0.5, 0.5, 0.5, 1]);
    expect(p.at(160, 90)).toEqual(p.at(130, 90)); // with each stroke at globalAlpha 0.5 the crossing would be 0.75
  });
  const mixed: InkStrokeIn[] = [
    { brush: 'marker', color: '#FF0000', width: 200, at: 0, x: [-6000, -2000, 0], y: [-2000, 1000, -500], t: [0, 300, 500] },
    { brush: 'highlighter', color: '#FFFF00', width: 400, at: 650, x: [-5000, 5000], y: [1500, 1500], t: [0, 400] },
    { brush: 'neon', color: '#33FF99', width: 160, at: 1200, x: [2000, 4000, 6000, 3000], y: [-2500, 0, -2500, 2000], t: [0, 150, 300, 700] },
  ];
  it('split at frame 20 and trim-start by 7 frames render byte-equal to the unsplit clip at the same timeline frames (stand-in)', async () => {
    const { doc, clipId } = inkDoc(mixed, { w: 160, h: 90 });
    const split = tx(doc, [{ op: 'split_clip', args: { clipId, at: f(20) } }]).doc;
    const trimmed = tx(doc, [{ op: 'trim_clip', args: { clipId, edge: 'start', to: f(7) } }]).doc;
    for (const frame of [7, 8, 19, 20, 21, 30, 45, 60, 75]) {
      const before = await picture(doc, frame);
      expect(before.res.unavailableEffects).toEqual([]);
      expect((await picture(split, frame)).px, `split, frame ${frame}`).toEqual(before.px);
      expect((await picture(trimmed, frame)).px, `trimmed, frame ${frame}`).toEqual(before.px);
    }
    // the frames differ from each other (the drawing draws on), so equal pictures say something
    expect((await picture(doc, 20)).px).not.toEqual((await picture(doc, 45)).px);
  });
  it('60 frames rendered in shuffled order equal the same frames in sequence (no state carried between frames)', async () => {
    const { doc } = inkDoc(mixed, { w: 160, h: 90 });
    const inOrder: Float64Array[] = [];
    for (let k = 0; k < 60; k++) inOrder.push((await picture(doc, k)).px);
    const order = Array.from({ length: 60 }, (_, i) => i);
    let s = 12345;
    for (let i = order.length - 1; i > 0; i--) { s = (s * 1103515245 + 12345) % 2 ** 31; const j = s % (i + 1); [order[i], order[j]] = [order[j]!, order[i]!]; }
    for (const k of order) expect((await picture(doc, k)).px, `frame ${k}`).toEqual(inOrder[k]);
    expect(new Set(inOrder.map((p) => p.join())).size).toBeGreaterThan(20);
  });
});
