import { describe, expect, it } from 'vitest';
import { seekPlan, type SeekGeometry } from './seek.ts';

// the geometry measured in the editor at 1440x900 for a 3 s film: fitted to 294 px/s, ruler from x 168, heads 156 px wide
const g: SeekGeometry = { pps: 294, rulerLeft: 168, viewLeft: 12, viewWidth: 1344, scrollLeft: 0, maxScroll: 1244, head: 156 };

describe('seekPlan', () => {
  it('clicks at the x the ruler draws the frame at, from the read scale (not 90 px/s)', () => {
    expect(seekPlan(g, 0)).toEqual({ x: 168, scrollLeft: 0 });
    expect(seekPlan(g, 35).x).toBeCloseTo(168 + (35 / 30) * 294);
    expect(seekPlan(g, 15, { num: 30000, den: 1001 }).x).toBeCloseTo(168 + ((15 * 1001) / 30000) * 294);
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
});
