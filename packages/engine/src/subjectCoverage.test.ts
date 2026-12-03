/**
 * «מאחורי הדמות» — the pixels: subjectCoverage and the compositor's knock-out (W2 owns this file; behind-w2.md). Each test is named
 * after a check of the plan as corrected by the verifier. The compositor checks (C3, "most likely" 3) run the real drawGraph on
 * recording stand-in canvases (TEST STAND-IN, no pixels; more of them in knockOut.test.ts); markBehind (W1) is replaced by marking
 * the graph BY HAND (LABELLED STAND-IN) in the shape evaluate.ts BehindMark states.
 */
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, subjectPolygon, type OpCall, type ProjectDocument, type ResolvedSubject } from '@pulseframe/core';
import { coverageDigestBytes, coverageSampleInputs, subjectCoverage, type Coverage, type CoveragePicture } from './subjectCoverage.ts';
import type { LayerBox } from './look.ts';
import { evaluate, type RenderGraph } from './evaluate.ts';
import { drawGraph, type Ctx2D, type FrameProvider } from './compositor2d.ts';

const subj = (polygon: [number, number][], feather = 0, active = true): ResolvedSubject => ({ v: 1, shape: 'polygon', polygon, feather, state: 'fixed', active, sourceFrame: 0 });
const frameBox = (W: number, H: number): LayerBox => ({ cx: W / 2, cy: H / 2, w: W, h: H, rotation: 0, scale: 1 });
const pic = (s: ResolvedSubject, content: LayerBox, o: Partial<Omit<CoveragePicture, 'subject' | 'content'>> = {}): CoveragePicture => ({ subject: s, content, rect: o.rect ?? content, opacity: o.opacity ?? 1, between: o.between ?? [] });
/** The coverage byte at frame pixel (x, y) (0 outside its box). */
const at = (c: Coverage, x: number, y: number) => (x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h ? c.data[(y - c.y) * c.w + (x - c.x)]! : 0);
const sum = (c: Coverage) => c.data.reduce((a, b) => a + b, 0);
const mul255 = (a: number, b: number) => Math.floor((a * b + 127) / 255);

describe('W2 — the pixels (subjectCoverage.ts, compositor2d.ts knockOut)', () => {
  it('check 1: a rect subject on integer bounds, feather 0, gives exactly 255 inside and 0 outside, the 255 count equal to its area', () => {
    // a 200×100 frame, the picture fills it; the rect is [50,150)×[25,75) in frame px
    const c = subjectCoverage({ width: 200, height: 100, pictures: [pic(subj(subjectPolygon('rect', { x: 0, y: 0, width: 0.5, height: 0.5 })), frameBox(200, 100))] });
    expect(c).toMatchObject({ x: 50, y: 25, w: 100, h: 50 });
    expect(c.data.every((m) => m === 255)).toBe(true);
    expect(c.data.length).toBe(100 * 50);
    // and on a rotated (90°), moved, half-size picture: a rect on integer bounds again (40×20 → 20×40 on its side)
    const turned = subjectCoverage({ width: 200, height: 100, pictures: [pic(subj(subjectPolygon('rect', { x: 0, y: 0, width: 0.4, height: 0.4 })), { cx: 60, cy: 50, w: 200, h: 100, rotation: 90, scale: 0.5 })] });
    expect(turned).toMatchObject({ x: 50, y: 30, w: 20, h: 40 }); // 80×40 px at scale 0.5 is 40×20; on its side 20×40 about (60, 50)
    expect(turned.data.every((m) => m === 255)).toBe(true);
  });

  it('check 2: the ellipse\'s area is within 0.2% of πab (its 72-gon 0.13% below); a triangle\'s within 0.5%', () => {
    const W = 400, H = 400;
    const e = subjectCoverage({ width: W, height: H, pictures: [pic(subj(subjectPolygon('ellipse', { x: 0.013, y: -0.021, width: 0.5, height: 0.6 })), frameBox(W, H))] });
    const area = sum(e) / 255, exact = Math.PI * 100 * 120;
    expect(Math.abs(area - exact) / exact).toBeLessThan(0.002);
    // the inscribed 72-gon's own area: (n/2)·sin(2π/n)·ab, 0.13% below
    const gon = (72 / 2) * Math.sin((2 * Math.PI) / 72) * 100 * 120;
    expect(Math.abs(area - gon) / gon).toBeLessThan(0.0005);
    const tri: [number, number][] = [[-0.3, -0.2], [0.27, -0.11], [0.05, 0.33]];
    const t = subjectCoverage({ width: W, height: H, pictures: [pic(subj(tri), frameBox(W, H))] });
    const [[ax, ay], [bx, by], [cx, cy]] = tri.map(([x, y]) => [x * W, y * H]) as [[number, number], [number, number], [number, number]];
    const triArea = Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
    expect(Math.abs(sum(t) / 255 - triArea) / triArea).toBeLessThan(0.005);
  });

  it('check 4: feather r gives a symmetric ramp of 4r+1 px, its 50% crossing within 0.5 px of the edge', () => {
    for (const r of [1, 2, 3, 5]) {
      const H = 100; // feather = r/H, the rect's left edge at x = 50
      const c = subjectCoverage({ width: 200, height: H, pictures: [pic(subj(subjectPolygon('rect', { x: 0, y: 0, width: 0.5, height: 0.5 }), r / H), frameBox(200, H))] });
      const row = Array.from({ length: 100 }, (_, x) => at(c, x, 50));
      // from the last 0 to the first 255 there are 4r+1 steps: 4r pixels strictly between, from 50 − 2r to 50 + 2r − 1
      const ramp = row.map((v, x) => [v, x] as const).filter(([v]) => v > 0 && v < 255).map(([, x]) => x);
      expect(ramp).toEqual(Array.from({ length: 4 * r }, (_, k) => 50 - 2 * r + k));
      expect(row[50 - 2 * r - 1]).toBe(0);
      expect(row[50 + 2 * r]).toBe(255);
      // symmetric about the edge (to the level: integer rounding)
      for (let d = 0; d < 2 * r; d++) expect(Math.abs(row[49 - d]! + row[50 + d]! - 255)).toBeLessThanOrEqual(1);
      // the 50% crossing, linearly between pixel centres
      const k = row.findIndex((v) => v >= 127.5);
      const cross = k - 1 + 0.5 + (127.5 - row[k - 1]!) / (row[k]! - row[k - 1]!);
      expect(Math.abs(cross - 50)).toBeLessThanOrEqual(0.5);
    }
  });

  it('check 5: union, opacity and C2 occlusion match their integer formulas for every byte pair of a 16×16 grid', () => {
    // a 4×4 frame filled by the picture; a vertical edge at 1 + f/256 px gives pixel 1 exactly (f·255 + 128) >> 8
    const W = 4, H = 4, box = frameBox(W, H);
    const fOf = (a: number) => { for (let f = 0; f <= 256; f++) if (((f * 255 + 128) >> 8) === a) return f; throw new Error(String(a)); };
    const edge = (a: number): [number, number][] => { const x = (1 + fOf(a) / 256) / W - 0.5; return [[-0.5, -0.5], [x, -0.5], [x, 0.5], [-0.5, 0.5]]; };
    const edgeRect = (a: number): LayerBox => { const w = 1 + fOf(a) / 256; return { cx: w / 2, cy: 2, w, h: 4, rotation: 0, scale: 1 }; };
    const one = (pictures: CoveragePicture[]) => at(subjectCoverage({ width: W, height: H, pictures }), 1, 1);
    const grid = Array.from({ length: 16 }, (_, k) => k * 17);
    for (const a of grid) expect(one([pic(subj(edge(a)), box)])).toBe(a);
    for (const a of grid) for (const b of grid) {
      expect(one([pic(subj(edge(a)), box), pic(subj(edge(b)), box)])).toBe(255 - mul255(255 - a, 255 - b)); // union
      expect(one([pic(subj(edge(a)), box, { opacity: b / 255 })])).toBe(mul255(a, b)); // opacity byte
      // occlusion: a picture between with its own rectangle covering pixel 1 by b, opaque and at opacity 0.6 (153)
      expect(one([pic(subj(edge(a)), box, { between: [{ rect: edgeRect(b), opacity: 1 }] })])).toBe(mul255(a, 255 - b));
      expect(one([pic(subj(edge(a)), box, { between: [{ rect: edgeRect(b), opacity: 0.6 }] })])).toBe(mul255(a, 255 - mul255(b, 153)));
    }
  });

  it('C2: B-roll on V2 over A-roll on V1 with the subject on V1: an opaque V2 rectangle covering the subject leaves NO hole in the title', () => {
    const W = 640, H = 360, s = subj(subjectPolygon('ellipse', { x: 0, y: 0, width: 0.3, height: 0.6 }), 0.004);
    // the B-roll fills the frame: nothing at all
    expect(subjectCoverage({ width: W, height: H, pictures: [pic(s, frameBox(W, H), { between: [{ rect: frameBox(W, H), opacity: 1 }] })] })).toMatchObject({ w: 0, h: 0 });
    // a B-roll picture-in-picture covering only the subject's area also leaves nothing
    expect(subjectCoverage({ width: W, height: H, pictures: [pic(s, frameBox(W, H), { between: [{ rect: { cx: 320, cy: 180, w: 640, h: 360, rotation: 0, scale: 0.7 }, opacity: 1 }] })] }).w).toBe(0);
    // a half-transparent B-roll halves it (rounded): the subject shows through where the B-roll does
    const half = subjectCoverage({ width: W, height: H, pictures: [pic(s, frameBox(W, H), { between: [{ rect: frameBox(W, H), opacity: 0.5 }] })] });
    expect(Math.max(...half.data)).toBe(mul255(255, 255 - 128));
  });

  it('C1: the coverage is clipped to the picture\'s own rectangle (boxOf), not beyond it', () => {
    const W = 200, H = 100;
    // the picture at half size in the middle (100×50 at (50,25)); the shape runs past its right edge
    const content: LayerBox = { cx: 100, cy: 50, w: 200, h: 100, rotation: 0, scale: 0.5 };
    const c = subjectCoverage({ width: W, height: H, pictures: [pic(subj(subjectPolygon('rect', { x: 0.4, y: 0, width: 0.6, height: 0.4 })), content)] });
    expect(c.x + c.w).toBe(150);
    expect(c.data.every((m) => m === 255)).toBe(true);
  });

  it('a shape running off the frame on a picture larger than the frame keeps a hard edge at the frame border (the feather reads past it); nothing outside is returned', () => {
    const W = 200, H = 100, s = subj(subjectPolygon('rect', { x: -0.5, y: 0, width: 0.6, height: 0.4 }), 3 / H);
    // the picture at scale 1.2 runs 20 px past the left border: the shape (cut to the picture) continues past the frame
    const c = subjectCoverage({ width: W, height: H, pictures: [pic(s, { ...frameBox(W, H), scale: 1.2 })] });
    expect(c.x).toBe(0);
    expect(at(c, 0, 50)).toBe(255);
    // on a picture that ends AT the border, the picture's own edge is the shape's edge there, and it is feathered like any edge
    // (clip, step 4, comes before feather, step 7): the letters within 2r px of that border are partly in front
    const flush = subjectCoverage({ width: W, height: H, pictures: [pic(s, frameBox(W, H))] });
    expect(at(flush, 0, 50)).toBeGreaterThan(0);
    expect(at(flush, 0, 50)).toBeLessThan(255);
    expect(at(flush, 2 * 3, 50)).toBe(255);
    const off = subjectCoverage({ width: W, height: H, pictures: [pic(subj([[-3, -0.1], [-2, -0.1], [-2, 0.1]]), frameBox(W, H))] });
    expect(off).toMatchObject({ w: 0, h: 0 });
  });

  it('C3: the knock-out draws slot 19 at the frame size by sub-rectangle with destination-out; no other scratch size is created', async () => {
    const ev = await drawMarked({});
    const put = ev.filter((e) => e.op === 'putImageData');
    expect(put).toHaveLength(1);
    const ko = ev.filter((e) => e.op === 'drawImage' && e.gco === 'destination-out');
    expect(ko).toEqual([expect.objectContaining({ src: put[0]!.on, size: '640x360', args: [240, 90, 160, 180, 240, 90, 160, 180] })]);
    expect(slotOf(put[0]!.on)).toBe(19);
    expect([...new Set(created)]).toEqual(['640x360']);
  });

  it('"most likely" 3: a faded behind title whose coverage bbox does not meet its area draws byte-identical to the same title not behind', async () => {
    // The stand-in has no pixels, so "byte-identical" is shown by its parts: (a) outside the coverage box the title is drawn onto
    // the frame with exactly the calls and state of the fast path (globalAlpha 0.5, source-over), only clipped to each of the four
    // integer rectangles around the box in turn; (b) inside the box the buffer holds the title placed the same way, and where the title
    // has no ink there the buffer is transparent, so its source-over composite leaves those frame bytes as they are.
    // (c) a subject that is fully hidden (C2) or lost gives no box at all: the fast path itself, call for call.
    const plain = await drawMarked({ title: 0.5, mark: false });
    const behind = await drawMarked({ title: 0.5 });
    const strip = (e: Ev) => ({ op: e.op, text: e.text, alpha: e.alpha, gco: e.gco });
    // once per rectangle around the box, each its own one-rectangle clip (integration 2026-12-02: one four-rectangle clip moved the
    // antialiased edge of a rounded title box by a level in Chromium, proof:behind B11)
    expect(behind.filter((e) => e.on === 'main' && e.op === 'fillText').map(strip)).toEqual([0, 1, 2, 3].flatMap(() => plain.filter((e) => e.op === 'fillText').map(strip)));
    expect(behind.filter((e) => e.on !== 'main' && e.op === 'fillText').map(strip)).toEqual(plain.filter((e) => e.op === 'fillText').map(strip));
    const back = behind.filter((e) => e.on === 'main' && e.op === 'drawImage' && e.src?.startsWith('scratch#'));
    expect(back).toEqual([expect.objectContaining({ gco: 'source-over', alpha: 1, args: [240, 90, 160, 180, 240, 90, 160, 180] })]);
    const lost = await drawMarked({ title: 0.5, active: false });
    expect(lost.map(({ on, ...e }) => ({ ...e, on: on === 'main' ? on : 's' }))).toEqual(plain.map(({ on, ...e }) => ({ ...e, on: on === 'main' ? on : 's' })));
  });

  it('check 6 (Node half): the SHA-256 of the coverage bytes of 10 seeded inputs (shapes, rotations, scales, feathers, occluders) is pinned; the proof compares Chromium to it', () => {
    const inputs = coverageSampleInputs();
    expect(inputs).toHaveLength(10);
    // the mix the inputs cover (so the digest is of more than empty planes)
    const pics = inputs.flatMap((i) => i.pictures);
    expect(pics.some((p) => p.subject.feather > 0)).toBe(true);
    expect(pics.some((p) => p.content.rotation !== 0)).toBe(true);
    expect(pics.some((p) => p.content.scale !== 1)).toBe(true);
    expect(pics.some((p) => p.between.length > 0)).toBe(true);
    expect(pics.some((p) => p.opacity < 1)).toBe(true);
    const covs = inputs.map(subjectCoverage);
    expect(covs.filter((c) => c.w > 0).length).toBeGreaterThanOrEqual(8);
    const digest = createHash('sha256').update(coverageDigestBytes(covs)).digest('hex');
    expect(digest).toBe(PINNED_DIGEST);
    // deterministic within the process too
    expect(createHash('sha256').update(coverageDigestBytes(coverageSampleInputs().map(subjectCoverage))).digest('hex')).toBe(digest);
  });
});
const PINNED_DIGEST = '723b1b42a2280464c3b4addede8d49dee9e716be9af3c990b594d40e1c15800e';

// ---------- the compositor on recording stand-ins (TEST STAND-IN, as in clipOpacity.test.ts) ----------
interface Ev { on: string; op: string; alpha?: unknown; gco?: unknown; src?: string; text?: string; args?: number[]; size?: string }
const log: Ev[] = [];
const created: string[] = [];
const slots = new Map<string, number>();
let canvasNo = 0;
function recorder(name: string, canvas: object): Ctx2D {
  const state: Record<string, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', direction: 'ltr' };
  const stack: Record<string, unknown>[] = [];
  const nameOf = (x: unknown) => (x && typeof x === 'object' && 'label' in x ? String((x as { label: string }).label) : 'other');
  const api: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...state }), restore: () => Object.assign(state, stack.pop()),
    drawImage: (src: unknown, ...args: number[]) => log.push({ on: name, op: 'drawImage', src: nameOf(src), alpha: state.globalAlpha, gco: state.globalCompositeOperation, args, ...(src && typeof src === 'object' && 'width' in src ? { size: `${(src as unknown as { width: number }).width}x${(src as unknown as { height: number }).height}` } : {}) }),
    fillText: (text: string) => log.push({ on: name, op: 'fillText', text, alpha: state.globalAlpha, gco: state.globalCompositeOperation }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { width: number; height: number }, x: number, y: number) => log.push({ on: name, op: 'putImageData', args: [x, y, img.width, img.height] }),
    strokeText: () => {},
    measureText: (text: string) => ({ width: text.length * 10 }),
    getTransform: () => ({ a: 1, b: 0 }),
  };
  return new Proxy(api, { get: (t, k: string) => (k in t ? t[k] : k in state ? state[k] : () => {}), set: (_t, k: string, v) => { state[k] = v; return true; } }) as unknown as Ctx2D;
}
class StubCanvas {
  readonly label = `scratch#${++canvasNo}`;
  private readonly ctx = recorder(this.label, this);
  constructor(public width: number, public height: number) { created.push(`${width}x${height}`); }
  getContext() { return this.ctx; }
}
beforeAll(() => { vi.stubGlobal('OffscreenCanvas', StubCanvas); });
afterAll(() => { vi.unstubAllGlobals(); });
/** Which pool slot a stub canvas is: found from the scratch pool by asking for the slot again (scratch returns the same buffer). */
function slotOf(label: string): number | undefined { return slots.get(label); }

const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
let seq = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `sc${seq++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const videoAsset = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'7'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, provenance };
/** A video with a title over it; the title faded to `title`; marked by hand (LABELLED STAND-IN for markBehind) unless mark false. */
async function drawMarked(o: { title?: number; mark?: boolean; active?: boolean }): Promise<Ev[]> {
  let r = tx(createProject({ id: 'prj_sc', name: 'Sc', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: videoAsset } }], true);
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId: r.results[0]!.output!.assetId as string, start: f(0), duration: f(90), withLinkedAudio: false } }]);
  r = tx(r.doc, [{ op: 'add_text', args: { text: 'Title', start: f(0), duration: f(90) } }]);
  if (o.title !== undefined) r = tx(r.doc, [{ op: 'set_clip_transform', args: { clipId: r.results[0]!.output!.clipId as string, transform: { opacity: o.title } } }]);
  const g: RenderGraph = evaluate(r.doc, f(10));
  if (o.mark !== false) {
    const active = o.active !== false;
    (g.layers[0] as { subject?: ResolvedSubject }).subject = subj(active ? subjectPolygon('rect', { x: 0, y: 0, width: 0.25, height: 0.5 }) : [], 0, active);
    (g.layers[1] as { behind?: { under: number[] } }).behind = { under: [0] };
  }
  log.length = 0;
  const frames: FrameProvider = async (l) => ({ draw: (ctx) => ctx.drawImage({ label: `picture:${l.kind}` } as unknown as CanvasImageSource, 0, 0) });
  await drawGraph(recorder('main', { label: 'main-canvas', width: 640, height: 360 }), g, frames);
  const ev = [...log];
  // name the knock-out slot: look.ts scratch returns the same buffer for the same slot and size
  const { scratch, BEHIND_KNOCKOUT_SLOT } = await import('./look.ts');
  slots.set((scratch(BEHIND_KNOCKOUT_SLOT, 640, 360).canvas as unknown as { label: string }).label, BEHIND_KNOCKOUT_SLOT);
  return ev;
}
