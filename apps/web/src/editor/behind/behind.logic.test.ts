/** The pure arithmetic of «מאחורי הדמות» in the editor: screen ↔ layer units, following, the op list of Enter, the pictures under a title. */
import { describe, expect, it } from 'vitest';
import { placed, SIZE_UNIT, TRACK_UNIT, type MotionTrack, type SubjectInput } from '@pulseframe/core';
import { placedOutline, type RenderGraph } from '@pulseframe/engine';
import {
  boxOfPolygon, contentBoxOf, drawnToSubject, enterOps, featherFromPx, featherToPx, followFrame, frameBoxToLayer, framePointToLayer, fromStored, layerPointToFrame,
  moveCursor, picturesBelow, rebaseSubject, reachesPastMask, toStored, underView, type Target,
} from './behind.logic.ts';

const T0: Target = { frame: { W: 640, H: 360, fit: 'contain' }, layer: { srcW: 640, srcH: 360, transform: { x: 0, y: 0, scale: 1, rotation: 0 } }, sourceFrame: 7 };
const rotated: Target = { ...T0, layer: { ...T0.layer, transform: { x: 0.1, y: -0.05, scale: 0.8, rotation: 30 } } };
const near = (a: number, b: number, e = 1e-5) => expect(Math.abs(a - b)).toBeLessThan(e);

describe('screen to layer units', () => {
  it('the frame centre is (0, 0) and a corner (±0.5, ±0.5) on an unplaced picture', () => {
    expect(framePointToLayer(T0, 320, 180)).toEqual([0, 0]);
    expect(framePointToLayer(T0, 0, 0)).toEqual([-0.5, -0.5]);
    expect(framePointToLayer(T0, 640, 360)).toEqual([0.5, 0.5]);
  });
  it('is the inverse of layerPointToFrame on a moved, scaled and turned picture', () => {
    for (const [px, py] of [[100, 50], [320, 180], [500, 300]] as const) {
      const l = framePointToLayer(rotated, px, py);
      const back = layerPointToFrame(rotated, l[0], l[1]);
      near(back.px, px, 1e-3); near(back.py, py, 1e-3);
    }
  });
  it('agrees with engine placedOutline: a stored point drawn through the content box lands on the frame pixel it was drawn at', () => {
    const l = framePointToLayer(rotated, 410, 120);
    const [x, y] = placedOutline({ v: 1, shape: 'polygon', polygon: [l], feather: 0, state: 'fixed', active: true, sourceFrame: 7 }, contentBoxOf(rotated))[0]!;
    near(x, 410, 1e-3); near(y, 120, 1e-3);
  });
  it('a drawn box is its two corners in the picture\'s own axes', () => {
    expect(frameBoxToLayer(T0, { px: 320, py: 180, w: 320, h: 180 })).toEqual({ x: 0, y: 0, width: 0.5, height: 0.5 });
    const b = frameBoxToLayer(T0, { px: 480, py: 90, w: 64, h: 36 });
    near(b.x, 0.25); near(b.y, -0.25); near(b.width, 0.1); near(b.height, 0.1);
  });
  it('is clamped to the stored range', () => {
    const far = framePointToLayer({ ...T0, layer: { ...T0.layer, transform: { ...T0.layer.transform, scale: 0.1 } } }, 0, 0);
    expect(far.every((v) => v >= -1 && v <= 1)).toBe(true);
  });
});

describe('following a track (divided by the region track\'s k)', () => {
  const region = (s: number, x = 6000, y = 4000): MotionTrack => ({ id: 'm', name: 'm', assetId: 'a', kind: 'region', from: 5, x: [...Array(60).fill(x)], y: [...Array(60).fill(y)], s: Array(60).fill(s), q: Array(60).fill(900), st: Array(60).fill(1), box: { w: 1000, h: 1000 } } as unknown as MotionTrack);
  it('k is s/SIZE_UNIT for a region and 1 for a point; the offset is the sample minus the centre', () => {
    const f = followFrame(region(2000), 7, 30)!;
    near(f.k, 2); near(f.ox, 6000 / TRACK_UNIT - 0.5); near(f.oy, 4000 / TRACK_UNIT - 0.5); expect(f.lost).toBe(false);
    expect(followFrame({ ...region(2000), kind: 'point' } as MotionTrack, 7, 30)!.k).toBe(1);
    expect(SIZE_UNIT).toBe(1000);
  });
  it('toStored and fromStored are inverse, and fromStored is core subjectPlacement', () => {
    const f = followFrame(region(2000), 7, 30)!;
    const stored = toStored([0.3, -0.1], f);
    const back = fromStored(stored, f);
    near(back[0], 0.3); near(back[1], -0.1);
    near(stored[0], (0.3 - f.ox) / 2, 1e-5);
  });
  it('a frame outside the track, or a missing track, is lost / null', () => {
    expect(followFrame(region(1000), 100, 30)!.lost).toBe(true);
    expect(followFrame(undefined, 7, 30)).toBeNull();
  });
  it('a lost marked span is lost, and weak is not (C5)', () => {
    const t = region(1000);
    (t.st as unknown as number[]).fill(3, 3, 6);
    expect(followFrame(t, 5 + 4, 30)!.lost).toBe(true);
    const w = region(1000);
    (w.st as unknown as number[]).fill(2);
    expect(followFrame(w, 7, 30)!.lost).toBe(false);
  });
  it('rebasing keeps the shape where it is on the shown frame, and the size by the k ratio', () => {
    const f = followFrame(region(2000), 7, 30)!;
    const s = { shape: 'ellipse' as const, x: 0.1, y: 0.2, width: 0.2, height: 0.4, feather: 0 };
    const to = rebaseSubject(s, null, f, 'm') as Extract<SubjectInput, { shape: 'ellipse' }>;
    const shown = fromStored([to.x!, to.y!], f);
    near(shown[0], 0.1, 1e-5); near(shown[1], 0.2, 1e-5); near(to.width!, 0.1, 1e-5);
    expect(to.motionTrackId).toBe('m');
    const back = rebaseSubject({ ...s, x: to.x!, y: to.y!, width: to.width!, height: to.height! }, f, null, null) as typeof to;
    near(back.x!, 0.1); near(back.width!, 0.2); expect(back.motionTrackId).toBeNull();
  });
});

describe('what Enter commits', () => {
  const poly = [[100, 80], [300, 60], [320, 300], [120, 320]].map(([px, py]) => ({ px: px!, py: py! }));
  it('a polygon goes as points only (C12), centred on the picture, with the kept feather and track', () => {
    const r = drawnToSubject(T0, { shape: 'polygon', points: poly }, { motionTrackId: null, feather: 0.002 }, null);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.subject).sort()).toEqual(['feather', 'motionTrackId', 'points', 'shape', 'source']);
    expect(r.subject.points).toHaveLength(4);
    near(r.subject.points![0]![0], 100 / 640 - 0.5, 1e-6);
  });
  it('fewer than 3 points is tooFew; more than 32 are cut to 32', () => {
    expect(drawnToSubject(T0, { shape: 'polygon', points: poly.slice(0, 2) }, { motionTrackId: null, feather: 0 }, null)).toEqual({ ok: false, why: 'tooFew' });
    const many = Array.from({ length: 40 }, (_, i) => ({ px: 100 + i * 5, py: 100 + (i % 2) * 50 }));
    const r = drawnToSubject(T0, { shape: 'polygon', points: many }, { motionTrackId: null, feather: 0 }, null);
    expect(r.ok && r.subject.points!.length).toBe(32);
  });
  it('an ellipse is centre and size (no points); a centre off the picture is refused', () => {
    const r = drawnToSubject(T0, { shape: 'ellipse', box: { px: 320, py: 180, w: 160, h: 90 } }, { motionTrackId: null, feather: 0 }, null);
    expect(r).toEqual({ ok: true, subject: { source: 'shape', shape: 'ellipse', motionTrackId: null, feather: 0, x: 0, y: 0, width: 0.25, height: 0.25 } });
    expect(drawnToSubject(T0, { shape: 'rect', box: { px: 900, py: 180, w: 50, h: 50 } }, { motionTrackId: null, feather: 0 }, null)).toEqual({ ok: false, why: 'outside' });
  });
  it('a tracked redraw divides by k, and refuses a lost frame or a missing track', () => {
    const f = { ox: 0.1, oy: 0, k: 2, lost: false };
    const r = drawnToSubject(T0, { shape: 'rect', box: { px: 320, py: 180, w: 320, h: 180 } }, { motionTrackId: 'm', feather: 0 }, f);
    expect(r.ok && r.subject.width).toBe(0.25);
    expect(r.ok && r.subject.x).toBe(-0.05);
    expect(drawnToSubject(T0, { shape: 'rect', box: { px: 320, py: 180, w: 20, h: 20 } }, { motionTrackId: 'm', feather: 0 }, { ...f, lost: true })).toEqual({ ok: false, why: 'lost' });
    expect(drawnToSubject(T0, { shape: 'rect', box: { px: 320, py: 180, w: 20, h: 20 } }, { motionTrackId: 'm', feather: 0 }, null)).toEqual({ ok: false, why: 'trackGone' });
    expect(drawnToSubject(null, { shape: 'polygon', points: poly }, { motionTrackId: null, feather: 0 }, null)).toEqual({ ok: false, why: 'noPicture' });
  });
  it('Enter is ONE list: set_clip_subject, then set_clip_behind only with titles', () => {
    const subject: SubjectInput = { source: 'shape', shape: 'ellipse', x: 0, y: 0, width: 0.2, height: 0.2, motionTrackId: null, feather: 0 };
    expect(enterOps('p', subject, ['t']).map((o) => o.op)).toEqual(['set_clip_subject', 'set_clip_behind']);
    expect(enterOps('p', subject, ['t'])[1]!.args).toEqual({ clipIds: ['t'], behind: true });
    expect(enterOps('p', subject, []).map((o) => o.op)).toEqual(['set_clip_subject']);
  });
});

describe('keyboard cursor and feather', () => {
  it('arrows move one pixel, Shift ten, and stay in the frame', () => {
    expect(moveCursor({ px: 10, py: 10 }, 'ArrowRight', false, { W: 640, H: 360 })).toEqual({ px: 11, py: 10 });
    expect(moveCursor({ px: 10, py: 10 }, 'ArrowDown', true, { W: 640, H: 360 })).toEqual({ px: 10, py: 20 });
    expect(moveCursor({ px: 2, py: 0 }, 'ArrowLeft', true, { W: 640, H: 360 })).toEqual({ px: 0, py: 0 });
    expect(moveCursor({ px: 5, py: 5 }, 'a', false, { W: 640, H: 360 })).toEqual({ px: 5, py: 5 });
  });
  it('feather px of a 1080 frame ↔ the stored fraction, at most 0.01', () => {
    expect(featherFromPx(0)).toBe(0); expect(featherFromPx(5.4)).toBe(0.005); expect(featherFromPx(99)).toBe(0.01);
    expect(featherToPx(0.01)).toBe(10.8); expect(featherToPx(featherFromPx(4))).toBe(4);
  });
});

/** A graph stand-in made for this test (labelled): layers in order, bottom first. */
const pic = (clipId: string, extra: Record<string, unknown> = {}) => ({ kind: 'image', clipId, trackId: 'v1', assetId: 'a', sourceWidth: 640, sourceHeight: 360, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, ...extra });
const sub = (active = true, polygon: [number, number][] = [[-0.2, -0.2], [0.2, -0.2], [0.2, 0.2]]) => ({ v: 1, shape: 'polygon', polygon, feather: 0, state: 'fixed', active, sourceFrame: 0 });
const title = { kind: 'text', clipId: 't', trackId: 'v3', text: 'x', transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 } };
const graphOf = (layers: unknown[]) => ({ width: 640, height: 360, fit: 'contain', layers } as unknown as RenderGraph);
const docOf = (withSubject: string[]) => ({ sequences: { s: { tracks: [{ id: 'v1', kind: 'video', clips: ['p1', 'p2'].map((id) => ({ id, type: 'media', ...(withSubject.includes(id) ? { subject: {} } : {}) })) }] } }, mainSequenceId: 's' }) as never;

describe('the pictures under a title and the state lines', () => {
  it('lists the pictures below the title, topmost first; a picture above it is not under it', () => {
    const g = graphOf([pic('p1'), pic('p2'), title, pic('p3')]);
    expect(picturesBelow(g, 't').map((u) => u.layer.clipId)).toEqual(['p2', 'p1']);
    expect(picturesBelow(g, 'missing')).toEqual([]);
  });
  it('no subject below: the no-subject line, and the topmost picture is where «סמנו את הדמות» draws', () => {
    const v = underView(docOf([]), graphOf([pic('p1'), pic('p2'), title]), 't', true);
    expect(v.states).toEqual(['no-subject']);
    expect(v.topmost?.layer.clipId).toBe('p2');
  });
  it('an active subject: no line; in a transition: transition; lost: track-lost (only when behind is on)', () => {
    const d = docOf(['p1']);
    expect(underView(d, graphOf([pic('p1', { subject: sub() }), title]), 't', true).states).toEqual([]);
    expect(underView(d, graphOf([pic('p1', { subject: sub(), transition: { role: 'in' } }), title]), 't', true).states).toEqual(['transition']);
    expect(underView(d, graphOf([pic('p1', { subject: sub(false, []) }), title]), 't', true).states).toEqual(['track-lost']);
    expect(underView(d, graphOf([pic('p1', { subject: sub(false, []) }), title]), 't', false).states).toEqual([]);
  });
  it('a see-through, masked or blended picture between the subject and the title: covered (C2 leaves opaque ones alone)', () => {
    const d = docOf(['p1']);
    const g = (o: Record<string, unknown>) => graphOf([pic('p1', { subject: sub() }), pic('p2', o), title]);
    expect(underView(d, g({}), 't', true).states).toEqual([]);
    expect(underView(d, g({ transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 0.5 } }), 't', true).states).toEqual(['covered']);
    expect(underView(d, g({ mask: { shape: 'rect', x: 0, y: 0, width: 1, height: 1 } }), 't', true).states).toContain('covered');
    expect(underView(d, g({ blend: 'multiply' }), 't', true).states).toEqual(['covered']);
  });
  it('masked: the shape\'s box past the mask\'s box, by a labelled box comparison', () => {
    const l = pic('p1', { subject: sub(true, [[-0.4, -0.1], [0.4, -0.1], [0.4, 0.1]]), mask: { shape: 'rect', x: 0, y: 0, width: 0.5, height: 0.5 } }) as never;
    expect(reachesPastMask(l)).toBe(true);
    expect(reachesPastMask(pic('p1', { subject: sub(true, [[-0.1, -0.1], [0.1, -0.1], [0.1, 0.1]]), mask: { shape: 'rect', x: 0, y: 0, width: 0.5, height: 0.5 } }) as never)).toBe(false);
    expect(boxOfPolygon([[0, 1], [2, -1]])).toEqual({ x0: 0, y0: -1, x1: 2, y1: 1 });
  });
  it('contentBoxOf is the compositor\'s placement', () => {
    expect(contentBoxOf(rotated)).toEqual(placed(640, 360, 'contain', 640, 360, rotated.layer.transform));
  });
});
