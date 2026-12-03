/** The scope additions' numbers (grade-verify C9) and, as todo rows, W3's parade, zebra and throttle. */
import { describe, expect, it } from 'vitest';
import { paradeOf, scopeThrottle, zebraCounts, skinLineDeg, SKIN_LINE_DEG, VEC_TARGETS, vecPolar, ZEBRA_CLIPPED_LUMA, ZEBRA_CRUSHED_LUMA } from './scopeMarks.ts';

describe('scope marks', () => {
  it('the skin-tone line is the I axis at 130.5° on these BT.709 Cb/Cr axes, and the targets sit at the computed angles', () => {
    expect(Math.abs(skinLineDeg() - SKIN_LINE_DEG)).toBeLessThan(0.05);
    const want: Record<string, [number, number]> = { R: [102.9, 0.768], Yl: [174.8, 0.752], G: [-130.3, 0.892], Cy: [-77.1, 0.768], B: [-5.2, 0.752], Mg: [49.7, 0.892] };
    for (const t of VEC_TARGETS) {
      const p = vecPolar(t.rgb[0], t.rgb[1], t.rgb[2]);
      expect(Math.abs(p.deg - want[t.letter]![0]), t.letter).toBeLessThan(0.06);
      expect(Math.abs(p.radius - want[t.letter]![1]), t.letter).toBeLessThan(0.001);
    }
  });
  it('zebra uses the scopes\' own thresholds', () => { expect([ZEBRA_CLIPPED_LUMA, ZEBRA_CRUSHED_LUMA]).toEqual([251, 4]); });
  it('paradeOf: on a left-red / right-blue picture the red panel\'s left columns count only 255, green only 0, blue\'s right columns only 255 (G14)', () => {
    const w = 8, h = 4, d = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (x < w / 2) d[i] = 255; else d[i + 2] = 255; d[i + 3] = 255; }
    const p = paradeOf(d, w, h), at = (c: number, x: number, v: number) => p[(c * w + x) * 256 + v]!;
    for (let x = 0; x < w; x++) {
      expect(at(1, x, 0)).toBe(h);
      if (x < w / 2) { expect(at(0, x, 255)).toBe(h); expect(at(2, x, 0)).toBe(h); } else { expect(at(0, x, 0)).toBe(h); expect(at(2, x, 255)).toBe(h); }
    }
    expect(p.reduce((a, b) => a + b, 0)).toBe(3 * w * h);
  });
  it('zebraCounts: 255 and 252 counted clipped, 0 and 4 crushed, 250 and 6 neither (G15)', () => {
    const vals = [255, 252, 250, 0, 4, 6], d = new Uint8ClampedArray(vals.length * 4);
    vals.forEach((v, k) => { d.set([v, v, v, 255], k * 4); });
    expect(zebraCounts(d, vals.length, 1)).toEqual({ clipped: 2, crushed: 2 });
  });
  it('scopeThrottle: while draft, 60 frame changes give 10 analyses; unchanged frames do not count; full quality always analyses (C8, G17)', () => {
    const t = scopeThrottle();
    let yes = 0;
    for (let f = 0; f < 60; f++) { if (t.next(String(f), 'draft')) yes++; if (t.next(String(f), 'draft')) yes += 100; /* same frame again: a repeated batch */ }
    expect(yes).toBe(10);
    expect(t.count).toBe(10);
    expect(t.next('59', 'full')).toBe(true); expect(t.next('59', 'full')).toBe(true);
    expect(t.count).toBe(12);
    expect(t.next('60', 'draft')).toBe(true); // playing starts again: the first change is analysed
    expect(scopeThrottle(3).next('1', 'draft')).toBe(true);
  });
});
