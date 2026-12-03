/**
 * «מאחורי הדמות» — the compositor's knock-out (compositor2d.ts knockOut / drawBehindPlain; behind-verify.md C2, C3, C4, "most likely
 * to go wrong" 3). The real drawGraph runs in Node on stand-in canvases that only RECORD the calls (TEST STAND-IN, as in
 * clipOpacity.test.ts: no pixels; OffscreenCanvas is stubbed for the scratch buffers). They show which slot, size, composite
 * operation and sub-rectangle the knock-out uses, not what a browser makes of it (the pixel bound is the proof's, C4).
 *
 * markBehind (behind.ts) is W1's and may not be built in this tree: the graphs here are evaluated and then given `subject` on the
 * picture and `behind` on the title BY HAND (LABELLED STAND-IN for markBehind), exactly in the shape evaluate.ts BehindMark states.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, subjectPolygon, type OpCall, type ProjectDocument, type ResolvedSubject } from '@pulseframe/core';
import { evaluate, type RenderGraph } from './evaluate.ts';
import { behindCoverage, drawGraph, type Ctx2D, type FrameProvider } from './compositor2d.ts';
import { BEHIND_KNOCKOUT_SLOT } from './look.ts';
import { BEHIND_COVERAGE_BUILT } from './subjectCoverage.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `ko${n++}_`, actor: 'test', allowInternal });
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'5'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, provenance };
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'6'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance };

/** A video (A-roll) on V1, optionally a still (B-roll) on V2 with a scale and x, and a title on top (opacity, scale, x). */
function scene(o: { size?: [number, number]; broll?: { scale: number; x?: number; opacity?: number }; title?: { opacity?: number; scale?: number; x?: number; y?: number }; titleBlur?: boolean } = {}) {
  const [W, H] = o.size ?? [640, 360];
  let r = tx(createProject({ id: 'prj_ko', name: 'Ko', width: W, height: H }), [{ op: 'import_asset', args: { asset: video } }, { op: 'import_asset', args: { asset: still } }], true);
  const videoId = r.results[0]!.output!.assetId as string, stillId = r.results[1]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId: videoId, start: f(0), duration: f(90), withLinkedAudio: false } }]);
  if (o.broll) {
    r = tx(r.doc, [{ op: 'add_track', args: { kind: 'video' } }]);
    const trackId = r.results[0]!.output!.trackId as string;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: stillId, trackId, start: f(0), duration: f(90) } }]);
    const clipId = r.results[0]!.output!.clipId as string;
    r = tx(r.doc, [{ op: 'set_clip_transform', args: { clipId, transform: { scale: o.broll.scale, ...(o.broll.x !== undefined ? { x: o.broll.x } : {}), ...(o.broll.opacity !== undefined ? { opacity: o.broll.opacity } : {}) } } }]);
  }
  r = tx(r.doc, [{ op: 'add_text', args: { text: 'Title', start: f(0), duration: f(90) } }]);
  const titleId = r.results[0]!.output!.clipId as string;
  const t = o.title ?? {};
  if (t.opacity !== undefined || t.scale !== undefined || t.x !== undefined || t.y !== undefined) r = tx(r.doc, [{ op: 'set_clip_transform', args: { clipId: titleId, transform: { ...(t.opacity !== undefined ? { opacity: t.opacity } : {}), ...(t.scale !== undefined ? { scale: t.scale } : {}), ...(t.x !== undefined ? { x: t.x } : {}), ...(t.y !== undefined ? { y: t.y } : {}) } } }]);
  if (o.titleBlur) r = tx(r.doc, [{ op: 'add_effect', args: { clipId: titleId, type: 'blur.gaussian' } }]);
  return r.doc;
}
/** A rectangle subject in layer units (centre x, y; size w, h). */
const rectSubject = (x: number, y: number, w: number, h: number, feather = 0): ResolvedSubject => ({ v: 1, shape: 'rect', polygon: subjectPolygon('rect', { x, y, width: w, height: h }), feather, state: 'fixed', active: true, sourceFrame: 0 });
/** LABELLED STAND-IN for markBehind (W1): the A-roll (first video layer) gets `subject`, the title gets behind.under = [its index]. */
function markByHand(g: RenderGraph, s: ResolvedSubject | null, under?: number[]): RenderGraph {
  const vi = g.layers.findIndex((l) => l.kind === 'video'), ti = g.layers.findIndex((l) => l.kind === 'text');
  if (s) (g.layers[vi] as { subject?: ResolvedSubject }).subject = s;
  if (under) (g.layers[ti] as { behind?: { under: number[] } }).behind = { under };
  return g;
}

// ---------- recording stand-ins (TEST STAND-IN) ----------
interface Ev { on: string; op: string; alpha?: unknown; gco?: unknown; src?: string; text?: string; args?: number[]; clipped?: boolean; size?: string }
const log: Ev[] = [];
const created: string[] = [];
let canvasNo = 0;
function recorder(name: string, canvas: object): Ctx2D {
  const state: Record<string, unknown> = { globalAlpha: 1, globalCompositeOperation: 'source-over', filter: 'none', direction: 'ltr', clipped: false };
  const stack: Record<string, unknown>[] = [];
  const nameOf = (x: unknown) => (x && typeof x === 'object' && 'label' in x ? String((x as { label: string }).label) : 'other');
  const api: Record<string, unknown> = {
    canvas,
    save: () => stack.push({ ...state }), restore: () => Object.assign(state, stack.pop()),
    clip: () => { state.clipped = true; log.push({ on: name, op: 'clip' }); },
    rect: (...args: number[]) => log.push({ on: name, op: 'rect', args }),
    drawImage: (src: unknown, ...args: number[]) => log.push({ on: name, op: 'drawImage', src: nameOf(src), alpha: state.globalAlpha, gco: state.globalCompositeOperation, args, clipped: state.clipped as boolean, ...(src && typeof src === 'object' && 'width' in src ? { size: `${(src as unknown as { width: number }).width}x${(src as unknown as { height: number }).height}` } : {}) }),
    fillText: (text: string) => log.push({ on: name, op: 'fillText', text, alpha: state.globalAlpha, gco: state.globalCompositeOperation, clipped: state.clipped as boolean }),
    fillRect: (...args: number[]) => log.push({ on: name, op: 'fillRect', alpha: state.globalAlpha, gco: state.globalCompositeOperation, args }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (img: { width: number; height: number; data: Uint8ClampedArray }, x: number, y: number) => log.push({ on: name, op: 'putImageData', args: [x, y, img.width, img.height], src: `alpha:${Array.from(img.data.filter((_, k) => k % 4 === 3)).reduce((a, b) => a + b, 0)}|rgb:${Array.from(img.data.filter((_, k) => k % 4 !== 3)).reduce((a, b) => a + b, 0)}` }),
    getImageData: () => { log.push({ on: name, op: 'getImageData' }); return { data: new Uint8ClampedArray(0) }; },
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

async function draw(g: RenderGraph, canvasSize: [number, number] = [g.width, g.height]) {
  log.length = 0;
  const frames: FrameProvider = async (l) => ({ draw: (ctx) => ctx.drawImage({ label: `picture:${l.kind}` } as unknown as CanvasImageSource, 0, 0) });
  const main = recorder('main', { label: 'main-canvas', width: canvasSize[0], height: canvasSize[1] });
  const result = await drawGraph(main, g, frames);
  expect(result.missing).toEqual([]);
  return [...log];
}
const graph = (doc: ProjectDocument) => evaluate(doc, f(10));
/** The slot of the knock-out plane: the scratch canvas the putImageData went to. */
const knockOuts = (ev: Ev[]) => ev.filter((e) => e.op === 'drawImage' && e.gco === 'destination-out');

describe('the knock-out in drawGraph (C3, C4)', () => {
  it('the coverage module is built and switched on', () => { expect(BEHIND_COVERAGE_BUILT).toBe(true); });

  it('a plain behind title: the plane is put at the coverage box into a FRAME-SIZED slot, drawn by sub-rectangle with destination-out onto the title buffer', async () => {
    const g = markByHand(graph(scene()), rectSubject(0, 0, 0.25, 0.5), [0]);
    const cov = behindCoverage(g, 1)!;
    expect(cov).toMatchObject({ x: 240, y: 90, w: 160, h: 180 }); // 0.25·640 × 0.5·360, centred
    const ev = await draw(g);
    const put = ev.filter((e) => e.op === 'putImageData');
    expect(put).toHaveLength(1);
    expect(put[0]!.args).toEqual([240, 90, 160, 180]);
    expect(put[0]!.src).toBe(`alpha:${160 * 180 * 255}|rgb:0`); // (0,0,0,m): RGB 0, m exactly the coverage
    const slot = put[0]!.on;
    const ko = knockOuts(ev);
    expect(ko).toHaveLength(1);
    expect(ko[0]).toMatchObject({ src: slot, size: '640x360', alpha: 1, args: [240, 90, 160, 180, 240, 90, 160, 180] });
    // onto the buffer the title was drawn into, which is then composited (by the same sub-rectangle) onto the frame
    const titleIntoBuffer = ev.filter((e) => e.op === 'fillText' && e.on !== 'main');
    expect(titleIntoBuffer).toHaveLength(1);
    expect(ko[0]!.on).toBe(titleIntoBuffer[0]!.on);
    const back = ev.filter((e) => e.on === 'main' && e.op === 'drawImage' && e.src === ko[0]!.on);
    expect(back).toEqual([expect.objectContaining({ gco: 'source-over', alpha: 1, args: [240, 90, 160, 180, 240, 90, 160, 180] })]);
    expect(ev.indexOf(titleIntoBuffer[0]!)).toBeLessThan(ev.indexOf(ko[0]!));
    expect(ev.indexOf(ko[0]!)).toBeLessThan(ev.indexOf(back[0]!));
    // never a read-back of any buffer (C4)
    expect(ev.filter((e) => e.op === 'getImageData')).toEqual([]);
  });

  it('outside the coverage box the title is drawn straight onto the frame, once per rectangle around the box, each its own one-rectangle clip', async () => {
    // integration 2026-12-02: one clip of a four-rectangle path changed the antialiased edge of a rounded title box by one level in
    // headless Chromium (20 of 921600 bytes on a 640×360 test, 0 with four one-rectangle clips), so a subject far from the title
    // was not byte-identical to behind off (proof:behind B11). Each rectangle is now its own clip.
    const g = markByHand(graph(scene({ title: { opacity: 0.6 } })), rectSubject(0, 0, 0.25, 0.5), [0]);
    const ev = await draw(g);
    const direct = ev.filter((e) => e.op === 'fillText' && e.on === 'main');
    expect(direct).toEqual(Array.from({ length: 4 }, () => expect.objectContaining({ alpha: 0.6, gco: 'source-over', clipped: true })));
    const main = ev.filter((e) => e.on === 'main' && (e.op === 'rect' || e.op === 'clip')).map((e) => e.op);
    expect(main).toEqual(['rect', 'clip', 'rect', 'clip', 'rect', 'clip', 'rect', 'clip']);
    const rects = ev.filter((e) => e.on === 'main' && e.op === 'rect').map((e) => e.args);
    expect(rects).toEqual([[0, 0, 640, 90], [0, 270, 640, 90], [0, 90, 240, 180], [400, 90, 240, 180]]);
    // the four rectangles tile the frame minus the box exactly
    expect(rects.reduce((a, r) => a + r![2]! * r![3]!, 0)).toBe(640 * 360 - 160 * 180);
  });

  it('the slot is the GRAPH\'s size, not the canvas\'s (a 320×180 playing size drawn on a 640×360 canvas)', async () => {
    const g = markByHand(graph(scene({ size: [320, 180] })), rectSubject(0, 0, 0.25, 0.5), [0]);
    const ev = await draw(g, [640, 360]);
    const ko = knockOuts(ev);
    expect(ko).toEqual([expect.objectContaining({ size: '320x180', args: [120, 45, 80, 90, 120, 45, 80, 90] })]);
  });

  it('no scratch size other than the frame\'s is ever created by the knock-out', () => {
    // every stub canvas of this file: the frame sizes of the graphs drawn above (640×360 and 320×180), never a box size
    expect([...new Set(created)].sort()).toEqual(['320x180', '640x360']);
  });
  it('a title with another look (a blur): the knock-out is on its finished buffer after the effect, before it is composited', async () => {
    const g = markByHand(graph(scene({ titleBlur: true })), rectSubject(0, 0, 0.25, 0.5), [0]);
    const ev = await draw(g);
    const ko = knockOuts(ev);
    expect(ko).toHaveLength(1);
    expect(ko[0]!.args).toEqual([240, 90, 160, 180, 240, 90, 160, 180]);
    // the whole buffer (not a sub-rectangle) is composited onto the frame afterwards, as for any title with a look
    const back = ev.filter((e) => e.on === 'main' && e.op === 'drawImage' && e.src === ko[0]!.on);
    expect(back).toHaveLength(1);
    expect(back[0]!.args).toEqual([0, 0]);
    expect(ev.indexOf(ko[0]!)).toBeLessThan(ev.indexOf(back[0]!));
    expect(ev.filter((e) => e.op === 'fillText' && e.on === 'main')).toEqual([]);
  });

});

describe('a title not marked, or marked with nothing under it, is drawn exactly as before', () => {
  const plainEvents = async (g: RenderGraph) => (await draw(g)).map(({ on, ...e }) => ({ ...e, on: on === 'main' ? 'main' : 'scratch' }));
  it('behind absent, under empty, an inactive subject, and a subject index that is not below the title: the fast path', async () => {
    const before = await plainEvents(graph(scene({ title: { opacity: 0.5 } })));
    expect(before.filter((e) => e.op === 'fillText')).toEqual([{ on: 'main', op: 'fillText', text: 'Title', alpha: 0.5, gco: 'source-over', clipped: false }]);
    const cases = [
      markByHand(graph(scene({ title: { opacity: 0.5 } })), rectSubject(0, 0, 0.25, 0.5)), // subject but behind absent
      markByHand(graph(scene({ title: { opacity: 0.5 } })), rectSubject(0, 0, 0.25, 0.5), []), // under empty
      markByHand(graph(scene({ title: { opacity: 0.5 } })), { ...rectSubject(0, 0, 0.25, 0.5), active: false, polygon: [] }, [0]), // lost track: in front (C5)
      markByHand(graph(scene({ title: { opacity: 0.5 } })), rectSubject(0, 0, 0.25, 0.5), [1]), // its own index: not a picture below it
    ];
    for (const g of cases) expect(await plainEvents(g)).toEqual(before);
  });
  it('C2 through the compositor: an opaque B-roll over the whole subject leaves no knock-out at all (fast path)', async () => {
    const g = markByHand(graph(scene({ broll: { scale: 1 } })), rectSubject(0, 0, 0.25, 0.5), [0]);
    expect(behindCoverage(g, 2)).toBeNull();
    const ev = await draw(g);
    expect(knockOuts(ev)).toEqual([]);
    expect(ev.filter((e) => e.op === 'fillText')).toEqual([expect.objectContaining({ on: 'main', clipped: false })]);
  });
  it('C2: a B-roll picture-in-picture over part of the subject cuts the knock-out to the rest', async () => {
    // B-roll at scale 0.5 centred at x = −0.25 (left half of the frame's middle): 320×180 at (0, 90)…(320, 270)
    const g = markByHand(graph(scene({ broll: { scale: 0.5, x: -0.25 } })), rectSubject(0, 0, 0.25, 0.5), [0]);
    const cov = behindCoverage(g, 2)!;
    expect(cov).toMatchObject({ x: 320, y: 90, w: 80, h: 180 });
    expect(cov.data.every((m) => m === 255)).toBe(true);
  });
});
