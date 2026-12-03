import { describe, expect, it } from 'vitest';
import { clickX, frameBox, needsStepping, pressRow, rowsOf, seekPlan, type SeekGeometry } from './seek.ts';

// the geometry measured in the editor at 1440x900 for a 3 s film: fitted to 294 px/s, ruler from x 168, heads 156 px wide
const g: SeekGeometry = { pps: 294, rulerLeft: 168, viewLeft: 12, viewWidth: 1344, scrollLeft: 0, maxScroll: 1244, head: 156 };

describe('seekPlan', () => {
  it('clicks at the x the ruler draws the frame at, from the read scale (not 90 px/s)', () => {
    expect(seekPlan(g, 0)).toEqual({ x: 168, scrollLeft: 0 });
    expect(seekPlan(g, 35).x).toBeCloseTo(168 + (35 / 30) * 294, 0); // the whole pixel nearest the edge
    expect(seekPlan(g, 15, { num: 30000, den: 1001 }).x).toBeCloseTo(168 + ((15 * 1001) / 30000) * 294, 0);
  });
  it('scrolls a frame past the visible lanes into view and keeps the click on that frame', () => {
    const p = seekPlan(g, 89 * 2);
    expect(p.scrollLeft).toBeGreaterThan(0);
    const after = seekPlan({ ...g, scrollLeft: p.scrollLeft, rulerLeft: g.rulerLeft - p.scrollLeft }, 89 * 2);
    expect(after).toEqual({ x: p.x, scrollLeft: p.scrollLeft });
    expect(p.x).toBeGreaterThanOrEqual(g.viewLeft + g.head);
    expect(p.x).toBeLessThanOrEqual(g.viewLeft + g.viewWidth);
  });
  it('scrolls back when the frame is under the track heads', () => {
    const scrolled = { ...g, scrollLeft: 600, rulerLeft: 168 - 600 };
    const p = seekPlan(scrolled, 30);
    expect(p.scrollLeft).toBeLessThan(600);
    expect(p.x).toBeGreaterThanOrEqual(g.viewLeft + g.head);
  });
  it('refuses a timeline without a scale', () => expect(() => seekPlan({ ...g, pps: 0 }, 10)).toThrow(/no scale/));

  it('render-fuzz seed 3: at 78.5 px/s frame 292 is aimed at a whole pixel inside its box, not on a fractional edge', () => {
    const f = { ...g, pps: 78.5, rulerLeft: 168.4, viewWidth: 1344 };
    const p = seekPlan({ ...f, scrollLeft: 0 }, 292);
    const edge = (p.scrollLeft === 0 ? f.rulerLeft : f.rulerLeft - p.scrollLeft) + (292 / 30) * 78.5;
    const box = frameBox(edge, 78.5, { num: 30, den: 1 });
    expect(box.width).toBeCloseTo(2.617, 3);
    expect(Number.isInteger(p.x)).toBe(true);
    expect(p.x).toBeGreaterThan(box.from);
    expect(p.x).toBeLessThan(box.to);
    // truncating or rounding the pointer x (what a browser may do) keeps it in the box
    expect(Math.floor(p.x)).toBe(p.x);
  });
  it('a frame under 2 px wide is clicked at its plain edge (seekTo steps the rest with the frame keys)', () => {
    expect(clickX(500.3, 50, { num: 30, den: 1 })).toBe(500.3);
    expect(clickX(500.3, 78.5, { num: 30, den: 1 })).toBe(500);
  });

  it('render-fuzz seed 7: frame 131 from 128 at 101.84 px/s and 24000/1001 is 12.7 px from the playhead, a grab and not a jump: stepped by keys', () => {
    const r = { num: 24000, den: 1001 };
    expect(needsStepping(128, 131, 101.84469919352347, r)).toBe(true);
    expect(needsStepping(128, 128, 101.84469919352347, r)).toBe(false);
    expect(needsStepping(128, 200, 101.84469919352347, r)).toBe(false); // 306 px away: a click
  });
});

describe('pressRow (a marker on the ruler is not the ruler)', () => {
  const rb = { y: 100, height: 24 };
  it('takes the middle of the ruler when the ruler itself is under it', () => expect(pressRow(rb, [true, true, true])).toBe(112));
  it('takes the free top row when a marker label covers the middle (render-fuzz seed 7: a marker at 128 over frame 131)', () => {
    expect(rowsOf(rb)).toEqual([112, 101.5, 122.5]);
    expect(pressRow(rb, [false, true, true])).toBe(101.5);
  });
  it('gives null when every row is covered (a sheet over the timeline: the pointer-event route)', () => expect(pressRow(rb, [false, false, false])).toBeNull());
});
