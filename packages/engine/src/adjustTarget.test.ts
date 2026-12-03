/**
 * An effect clip limited to one track or one clip (core AdjustmentTargetSchema, AdjustLayer.only): the evaluator copies the
 * target and leaves the layer out when nothing of the frame matches; the compositor runs the pass on the matching layers' own
 * buffers (scopedPass) and nothing else changes. Old documents (no target, through migrateProject) evaluate identically.
 *
 * The pixel checks run the real drawGraph in Node on a small SOFTWARE CANVAS written for this test (TEST STAND-IN: premultiplied
 * float RGBA, axis-aligned fillRect and drawImage, Porter-Duff source-over / destination-in / destination-out / copy, and the CSS
 * filters invert() and grayscale()). It shows which pixels the pass reaches, not how a browser rounds them (proof:adjust measures
 * real stills through the server).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, migrateProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { describeMoment, evaluate, type AdjustLayer, type RenderGraph } from './evaluate.ts';
import { drawGraph, type Ctx2D, type FrameProvider } from './compositor2d.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `tgt${n++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'9'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance };
const W = 96, H = 54;

/**
 * Three picture lanes stacked V1 < V2 < V3 (0–90), each a still at a third of the frame: A on the left (V1), B in the middle at
 * half size (V2), C right of the middle (V3, it covers the right part of B); an effects lane above them.
 */
function lanes() {
  let r = tx(createProject({ id: 'prj_tgt', name: 'Tgt', width: W, height: H }), [{ op: 'import_asset', args: { asset: still } }], true);
  const stillId = r.results[0]!.output!.assetId as string;
  const ids: Record<'A' | 'B' | 'C', { clipId: string; trackId: string }> = {} as never;
  const place: Record<'A' | 'B' | 'C', { x: number; scale: number }> = { A: { x: -1 / 3, scale: 1 / 3 }, B: { x: 0, scale: 1 / 2 }, C: { x: 0.2, scale: 1 / 3 } };
  for (const k of ['A', 'B', 'C'] as const) {
    let trackId: string | undefined;
    if (k !== 'A') { r = tx(r.doc, [{ op: 'add_track', args: { kind: 'video' } }]); trackId = r.results[0]!.output!.trackId as string; }
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: stillId, start: f(0), duration: f(90), ...(trackId ? { trackId } : {}) } }]);
    const clipId = r.results[0]!.output!.clipId as string;
    r = tx(r.doc, [{ op: 'set_clip_transform', args: { clipId, transform: place[k] } }]);
    ids[k] = { clipId, trackId: trackId ?? r.doc.sequences[r.doc.mainSequenceId]!.tracks.find((t) => t.clips.some((c) => c.id === clipId))!.id };
  }
  return { doc: r.doc, ids };
}
function addFx(doc: ProjectDocument, args: Record<string, unknown>) {
  const r = tx(doc, [{ op: 'add_adjustment', args: { span: 'edit', effects: [{ type: 'color.invert' }], ...args } }]);
  return { doc: r.doc, adjId: r.results[0]!.output!.clipId as string };
}
const adjustOf = (g: RenderGraph) => g.layers.find((l): l is AdjustLayer => l.kind === 'adjust');

// ---------- a software canvas (TEST STAND-IN) ----------
type M = [number, number, number, number, number, number];
const WHOLE = new Set(['copy', 'source-in', 'destination-in', 'source-out', 'destination-atop']);
function colour(css: string): [number, number, number, number] {
  const h = css.replace('#', '');
  const x = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  if (!/^[0-9a-f]{6}$/i.test(x)) throw new Error(`stand-in canvas: colour ${css}`);
  return [parseInt(x.slice(0, 2), 16) / 255, parseInt(x.slice(2, 4), 16) / 255, parseInt(x.slice(4, 6), 16) / 255, 1];
}
class PixCanvas {
  readonly data: Float64Array;
  readonly ctx: PixCtx;
  constructor(public width: number, public height: number) { this.data = new Float64Array(width * height * 4); this.ctx = new PixCtx(this); }
  getContext() { return this.ctx; }
}
class PixCtx {
  m: M = [1, 0, 0, 1, 0, 0];
  globalAlpha = 1; globalCompositeOperation = 'source-over'; filter = 'none'; fillStyle: string = '#000000';
  imageSmoothingEnabled = true; imageSmoothingQuality = 'high'; direction = 'ltr';
  private stack: object[] = [];
  constructor(readonly canvas: PixCanvas) {}
  save() { this.stack.push({ m: [...this.m], globalAlpha: this.globalAlpha, globalCompositeOperation: this.globalCompositeOperation, filter: this.filter, fillStyle: this.fillStyle }); }
  restore() { const s = this.stack.pop(); if (s) Object.assign(this, s); }
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number) { this.m = [a, b, c, d, e, f]; }
  translate(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.m = [a, b, c, d, e + a * x + c * y, f + b * x + d * y]; }
  scale(x: number, y: number) { const [a, b, c, d, e, f] = this.m; this.m = [a * x, b * x, c * y, d * y, e, f]; }
  rotate(r: number) { if (r !== 0) throw new Error('stand-in canvas: rotation'); }
  /** The device rectangle of a user-space rectangle (axis-aligned transforms only). */
  private rect(x: number, y: number, w: number, h: number) {
    const [a, b, c, d, e, f] = this.m;
    if (b || c) throw new Error('stand-in canvas: skew');
    const x0 = a * x + e, y0 = d * y + f, x1 = a * (x + w) + e, y1 = d * (y + h) + f;
    return { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) };
  }
  /** Composite a source sampled by `src(px, py)` (premultiplied, or null outside it) onto every pixel. */
  private paint(src: (px: number, py: number) => [number, number, number, number] | null, inside: (px: number, py: number) => boolean) {
    const { width, height, data } = this.canvas, op = this.globalCompositeOperation, ga = this.globalAlpha;
    for (let py = 0; py < height; py++) for (let px = 0; px < width; px++) {
      const hit = inside(px + 0.5, py + 0.5);
      if (!hit && !WHOLE.has(op)) continue;
      const s0 = hit ? src(px, py) : null;
      const s = s0 ? s0.map((v) => v * ga) : [0, 0, 0, 0];
      const i = (py * width + px) * 4, d = [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
      const as = s[3]!, ad = d[3]!;
      let out: number[];
      if (op === 'source-over') out = s.map((v, k) => v + d[k]! * (1 - as));
      else if (op === 'destination-in') out = d.map((v) => v * as);
      else if (op === 'destination-out') out = d.map((v) => v * (1 - as));
      else if (op === 'copy') out = s;
      else if (op === 'source-in') out = s.map((v) => v * ad);
      else throw new Error(`stand-in canvas: ${op}`);
      for (let k = 0; k < 4; k++) data[i + k] = Math.min(1, Math.max(0, out[k]!));
    }
  }
  fillRect(x: number, y: number, w: number, h: number) {
    const r = this.rect(x, y, w, h), c = colour(this.fillStyle);
    this.paint(() => c, (px, py) => px >= r.x0 && px < r.x1 && py >= r.y0 && py < r.y1);
  }
  clearRect(x: number, y: number, w: number, h: number) {
    const r = this.rect(x, y, w, h), { width, data } = this.canvas;
    for (let py = Math.max(0, Math.ceil(r.y0 - 0.5)); py < Math.min(this.canvas.height, Math.ceil(r.y1 - 0.5)); py++)
      for (let px = Math.max(0, Math.ceil(r.x0 - 0.5)); px < Math.min(width, Math.ceil(r.x1 - 0.5)); px++) data.fill(0, (py * width + px) * 4, (py * width + px) * 4 + 4);
  }
  drawImage(img: unknown, ...a: number[]) {
    if (!(img instanceof PixCanvas)) throw new Error('stand-in canvas: drawImage of something else');
    if (a.length !== 2) throw new Error('stand-in canvas: drawImage with a size');
    const r = this.rect(a[0]!, a[1]!, img.width, img.height), sx = (img.width / (r.x1 - r.x0)), sy = img.height / (r.y1 - r.y0);
    const filters = this.filter === 'none' ? [] : this.filter.trim().split(/\s+/);
    const src = (px: number, py: number): [number, number, number, number] => {
      const ix = Math.floor((px + 0.5 - r.x0) * sx), iy = Math.floor((py + 0.5 - r.y0) * sy), i = (iy * img.width + ix) * 4, d = img.data;
      let [cr, cg, cb, ca] = [d[i]!, d[i + 1]!, d[i + 2]!, d[i + 3]!];
      if (ca > 0 && filters.length) {
        [cr, cg, cb] = [cr / ca, cg / ca, cb / ca];
        for (const fl of filters) {
          const m = /^(invert|grayscale)\(([\d.]+)\)$/.exec(fl);
          if (!m) throw new Error(`stand-in canvas: filter ${fl}`);
          const k = Number(m[2]);
          if (m[1] === 'invert') [cr, cg, cb] = [cr, cg, cb].map((v) => v + (1 - 2 * v) * k) as [number, number, number];
          else { const y = 0.2126 * cr + 0.7152 * cg + 0.0722 * cb; [cr, cg, cb] = [cr, cg, cb].map((v) => v + (y - v) * k) as [number, number, number]; }
        }
        [cr, cg, cb] = [cr * ca, cg * ca, cb * ca];
      }
      return [cr, cg, cb, ca];
    };
    this.paint(src, (px, py) => px >= r.x0 && px < r.x1 && py >= r.y0 && py < r.y1);
  }
}
beforeAll(() => { vi.stubGlobal('OffscreenCanvas', PixCanvas); });
afterAll(() => { vi.unstubAllGlobals(); });

/** Each still is a solid colour by clip (A red, B green, C blue); the frame provider fills the placed rectangle with it. */
async function draw(doc: ProjectDocument, ids: ReturnType<typeof lanes>['ids'], F = 10): Promise<Float64Array> {
  const fill: Record<string, string> = { [ids.A.clipId]: '#c83c28', [ids.B.clipId]: '#30b050', [ids.C.clipId]: '#2850d0' };
  const frames: FrameProvider = async (l) => ({ draw: (ctx, dx, dy, dw, dh) => { ctx.fillStyle = fill[l.clipId] ?? '#ffffff'; ctx.fillRect(dx, dy, dw, dh); } });
  const main = new PixCanvas(W, H);
  const r = await drawGraph(main.ctx as unknown as Ctx2D, evaluate(doc, f(F)), frames);
  expect(r.missing).toEqual([]);
  expect(r.unavailableEffects).toEqual([]);
  return main.data;
}
/** Pixel indices (0..W·H) whose colour differs between two frames. */
const differing = (a: Float64Array, b: Float64Array) => { const out: number[] = []; for (let p = 0; p < W * H; p++) for (let k = 0; k < 4; k++) if (Math.abs(a[p * 4 + k]! - b[p * 4 + k]!) > 1e-9) { out.push(p); break; } return out; };
/** The pixels where clip B is the top picture: inside B's box, outside C's box. */
function bVisible(): number[] {
  const out: number[] = [];
  const box = (cx: number, s: number) => ({ x0: W / 2 + cx * W - (W * s) / 2, x1: W / 2 + cx * W + (W * s) / 2, y0: H / 2 - (H * s) / 2, y1: H / 2 + (H * s) / 2 });
  const b = box(0, 1 / 2), c = box(0.2, 1 / 3);
  const inside = (r: typeof b, x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  for (let p = 0; p < W * H; p++) { const x = (p % W) + 0.5, y = Math.floor(p / W) + 0.5; if (inside(b, x, y) && !inside(c, x, y)) out.push(p); }
  return out;
}

describe('an effect clip limited to one track or clip: the evaluator', () => {
  it('copies the target onto the adjust layer as `only`; without one the layer is exactly as before', () => {
    const { doc, ids } = lanes();
    const all = addFx(doc, {});
    expect(adjustOf(evaluate(all.doc, f(10)))!.only).toBeUndefined();
    const one = addFx(doc, { target: { trackId: ids.B.trackId } });
    expect(adjustOf(evaluate(one.doc, f(10)))).toMatchObject({ kind: 'adjust', clipId: one.adjId, only: { trackId: ids.B.trackId } });
    expect(describeMoment(one.doc, f(10)).layers.find((l) => l.kind === 'adjust')).toMatchObject({ only: { trackId: ids.B.trackId } });
    const clip = addFx(doc, { target: { clipId: ids.C.clipId } });
    expect(adjustOf(evaluate(clip.doc, f(10)))!.only).toEqual({ clipId: ids.C.clipId });
  });
  it('leaves the adjust layer out where the target shows nothing: a deleted clip, a clip outside the span, a hidden lane', () => {
    const { doc, ids } = lanes();
    const one = addFx(doc, { target: { clipId: ids.B.clipId } });
    const gone = tx(one.doc, [{ op: 'delete_clip', args: { clipId: ids.B.clipId } }]).doc;
    expect(adjustOf(evaluate(gone, f(10)))).toBeUndefined();
    // the clip moved after the effect clip's span: nothing in the span, the layer is back where they overlap
    const later = tx(doc, [{ op: 'trim_clip', args: { clipId: ids.B.clipId, edge: 'start', to: f(60) } }]).doc;
    const short = tx(later, [{ op: 'add_adjustment', args: { span: { start: f(0), duration: f(30) }, effects: [{ type: 'color.invert' }], target: { clipId: ids.B.clipId } } }]).doc;
    for (const F of [0, 10, 29]) expect(adjustOf(evaluate(short, f(F)))).toBeUndefined();
    const hidden = tx(addFx(doc, { target: { trackId: ids.B.trackId } }).doc, [{ op: 'update_track', args: { trackId: ids.B.trackId, hidden: true } }]).doc;
    expect(adjustOf(evaluate(hidden, f(10)))).toBeUndefined();
    // a track target dangling in an older or hand-edited document: valid, and it draws nothing
    const dangling = structuredClone(addFx(doc, { target: { trackId: ids.B.trackId } }).doc);
    for (const t of dangling.sequences[dangling.mainSequenceId]!.tracks) for (const c of t.clips) if (c.type === 'adjustment') c.target = { trackId: 'trk_gone' };
    expect(migrateProject(structuredClone(dangling))).toBeTruthy();
    expect(adjustOf(evaluate(dangling, f(10)))).toBeUndefined();
  });
  it('an older document without targets passes migrateProject unchanged and evaluates identically (no `only` key anywhere)', () => {
    const { doc } = lanes();
    const all = addFx(doc, { opacity: 0.7 }).doc;
    const old = migrateProject(JSON.parse(JSON.stringify(all)));
    expect(old).toEqual(all);
    for (const F of [0, 10, 89]) {
      const g = evaluate(old, f(F));
      expect(g).toEqual(evaluate(all, f(F)));
      expect(JSON.stringify(g)).not.toContain('"only"');
    }
  });
});

describe('an effect clip limited to one track or clip: the pixels (software canvas stand-in)', () => {
  it('three stacked lanes: «שורה אחת» on the middle lane inverts only where the middle lane shows; the lane above it, the lane below and the background are untouched', async () => {
    const { doc, ids } = lanes();
    const plain = await draw(doc, ids);
    const one = await draw(addFx(doc, { target: { trackId: ids.B.trackId } }).doc, ids);
    const changed = differing(plain, one), want = bVisible();
    expect(want.length).toBeGreaterThan(100);
    expect(changed).toEqual(want);
    // and it is the same picture as the effect put on the middle clip itself
    const onClip = await draw(tx(doc, [{ op: 'add_effect', args: { clipId: ids.B.clipId, type: 'color.invert' } }]).doc, ids);
    expect(differing(one, onClip)).toEqual([]);
    // the default «הכול מתחת» reaches the background and the other lanes too
    const all = await draw(addFx(doc, {}).doc, ids);
    expect(differing(plain, all).length).toBe(W * H);
  });
  it('«קליפ אחד» equals «שורה אחת» for the only clip of the lane; a target that does not play draws nothing', async () => {
    const { doc, ids } = lanes();
    const plain = await draw(doc, ids);
    const lane = await draw(addFx(doc, { target: { trackId: ids.B.trackId } }).doc, ids);
    const clip = await draw(addFx(doc, { target: { clipId: ids.B.clipId } }).doc, ids);
    expect(differing(lane, clip)).toEqual([]);
    const top = await draw(addFx(doc, { target: { clipId: ids.C.clipId } }).doc, ids);
    expect(differing(plain, top).length).toBeGreaterThan(100);
    expect(differing(plain, top).every((p) => !bVisible().includes(p))).toBe(true);
    const gone = tx(addFx(doc, { target: { clipId: ids.B.clipId } }).doc, [{ op: 'delete_clip', args: { clipId: ids.B.clipId } }]).doc;
    expect(differing(await draw(gone, ids), await draw(tx(doc, [{ op: 'delete_clip', args: { clipId: ids.B.clipId } }]).doc, ids))).toEqual([]);
  });
  it('opacity 0.5 on a targeted pass mixes the lane with its inverted copy, and only there', async () => {
    const { doc, ids } = lanes();
    const plain = await draw(doc, ids);
    const half = await draw(addFx(doc, { target: { trackId: ids.B.trackId }, opacity: 0.5 }).doc, ids);
    expect(differing(plain, half)).toEqual(bVisible());
    const p = bVisible()[0]! * 4;
    for (let k = 0; k < 3; k++) expect(half[p + k]).toBeCloseTo(plain[p + k]! * 0.5 + (1 - plain[p + k]!) * 0.5, 9);
  });
});
