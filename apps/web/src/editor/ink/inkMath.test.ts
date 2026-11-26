/** The arithmetic of the drawing mode (inkMath.ts): rounding once, times that never go back, the pen-up step, the session's add_ink. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, INK_GAP_CAP_MS, INK_UNIT, INK_WIDTHS, isDrawnClip, isInkPayload, MAX_RAW_STROKE_POINTS, MAX_STROKE_POINTS, unpackInkPoints, type DrawnClip, type InkStrokeIn } from '@pulseframe/core';
import { addInkCall, finishStroke, sessionEnd, StrokeCapture, toUnits, widthOf } from './inkMath.ts';

const style = { brush: 'marker', color: '#ffcc00', width: 80 } as const;
const rect = { left: 100, top: 50, width: 1600, height: 900 };

describe('toUnits', () => {
  it('measures from the frame centre in 1/10 000 of the frame HEIGHT, x right, y down, rounded once', () => {
    expect(toUnits(900, 500, rect)).toEqual({ x: 0, y: 0 });
    expect(toUnits(900 + 900, 500 + 450, rect)).toEqual({ x: INK_UNIT, y: 5000 });
    expect(toUnits(900 - 450, 500 - 90, rect)).toEqual({ x: -5000, y: -1000 });
    expect(toUnits(900 + 1, 500, rect).x).toBe(Math.round((1 / 900) * INK_UNIT));
  });
  it('keeps a point within the contract bound', () => { expect(toUnits(1e9, -1e9, rect)).toEqual({ x: 32_767, y: -32_767 }); });
});

describe('StrokeCapture', () => {
  it('times are from this stroke\'s first timeStamp, rounded, never going back', () => {
    const c = new StrokeCapture();
    c.add(0, 0, 1000.4); c.add(1, 1, 1016.7); c.add(2, 2, 1010); // a stamp that went back is held at the last t
    expect(c.points.t).toEqual([0, 16, 16]);
    expect(c.firstStamp).toBe(1000.4);
  });
  it('a gap over 65 535 ms is clamped, not refused later', () => {
    const c = new StrokeCapture(); c.add(0, 0, 0); c.add(1, 1, 200_000);
    expect(c.points.t).toEqual([0, 65_535]);
  });
  it('stops taking points at the raw cap', () => {
    const c = new StrokeCapture();
    for (let i = 0; i < MAX_RAW_STROKE_POINTS; i++) expect(c.add(i, 0, i)).toBe(true);
    expect(c.add(0, 0, 9999)).toBe(false);
    expect(c.count).toBe(MAX_RAW_STROKE_POINTS);
  });
});

describe('finishStroke', () => {
  const pts = (n: number) => ({ x: Array.from({ length: n }, (_, i) => i), y: Array.from({ length: n }, (_, i) => (i * 7) % 13), t: Array.from({ length: n }, (_, i) => i * 4) });
  it('the first stroke starts at 0; the next after the previous one\'s last point plus the pause, the pause capped', () => {
    const a = finishStroke(pts(5), style, null, 100)!.strokes[0]!;
    expect(a.at).toBe(0);
    const end = sessionEnd([a], 100 + 16);
    const b = finishStroke(pts(3), style, end, 100 + 16 + 120)!.strokes[0]!;
    expect(b.at).toBe(a.at + 16 + 120);
    const c = finishStroke(pts(3), style, sessionEnd([a, b], 5000), 5000 + 90_000)!.strokes[0]!;
    expect(c.at).toBe(b.at + b.t[b.t.length - 1]! + INK_GAP_CAP_MS);
  });
  it('upper-cases the colour; t starts at 0 and never goes back', () => {
    const s = finishStroke(pts(6), style, null, 0)!.strokes[0]!;
    expect(s.color).toBe('#FFCC00');
    expect(s.t[0]).toBe(0);
    for (let i = 1; i < s.t.length; i++) expect(s.t[i]!).toBeGreaterThanOrEqual(s.t[i - 1]!);
  });
  it('splits a stroke over MAX_STROKE_POINTS into pieces that share their joining point and keep the clock', () => {
    const n = MAX_STROKE_POINTS * 2 + 50;
    const r = finishStroke(pts(n), style, null, 0)!;
    expect(r.split).toBe(true);
    for (const s of r.strokes) { expect(s.x.length).toBeLessThanOrEqual(MAX_STROKE_POINTS); expect(s.t[0]).toBe(0); }
    const [a, b] = r.strokes as [InkStrokeIn, InkStrokeIn];
    expect(b.x[0]).toBe(a.x[a.x.length - 1]);
    expect(b.at).toBe(a.at + a.t[a.t.length - 1]!);
  });
  it('an empty stroke is nothing', () => { expect(finishStroke({ x: [], y: [], t: [] }, style, null, 0)).toBeNull(); });
});

describe('the session as add_ink', () => {
  const R = { num: 30, den: 1 };
  const doc = () => createProject({ id: 'prj_inkui', name: 'I', width: 1920, height: 1080, frameRate: R });
  const session: InkStrokeIn[] = [0, 1, 2].map((k) => finishStroke({ x: [k * 100, k * 100 + 300], y: [0, 200], t: [0, 50] }, style, k ? sessionEnd([] as InkStrokeIn[], 0) : null, 0)!.strokes[0]!);
  const ink = (d: ReturnType<typeof doc>, play: 'all' | 'drawn') => {
    const r = applyTransaction(d, [addInkCall(session, T.frameTime(3, R), play)], { idSeed: 'ink_', actor: 'ink-preview' });
    return r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c): c is DrawnClip => isDrawnClip(c) && isInkPayload(c.drawn));
  };
  it('the ghost (play all) holds every session stroke; the commit (play drawn) is the same strokes', () => {
    const g = ink(doc(), 'all'), k = ink(doc(), 'drawn');
    expect(g).toHaveLength(1); expect(k).toHaveLength(1);
    const gp = g[0]!.drawn, kp = k[0]!.drawn;
    expect(isInkPayload(gp) && gp.play).toBe('all');
    expect(isInkPayload(kp) && kp.play).toBe('drawn');
    if (isInkPayload(gp) && isInkPayload(kp)) {
      expect(gp.strokes).toHaveLength(3);
      expect(gp.strokes.map((s) => s.pts)).toEqual(kp.strokes.map((s) => s.pts));
      expect(unpackInkPoints(gp.strokes[2]!.pts).x).toHaveLength(2);
    }
  });
  it('the width steps are core\'s', () => { expect([0, 1, 2].map((s) => widthOf('neon', s as 0 | 1 | 2))).toEqual([...INK_WIDTHS.neon]); });
});
