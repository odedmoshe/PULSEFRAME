/**
 * simplifyInkStroke (inkSimplify.ts; ink-plan §4.1 with ink-verify C11): the rules one by one, a property test against a plain
 * recursive RDP written here (the brute force: exact BigInt fractions, same tie rule, recursion instead of a stack) on 200 seeded raw strokes, the
 * eps bound of every raw point against the kept polyline, and one timing sample at MAX_RAW_STROKE_POINTS (recorded, not gated).
 */
import { describe, expect, it } from 'vitest';
import { INK_SIMPLIFY_EPS, MAX_RAW_STROKE_POINTS, simplifyInkStroke, type InkPoints } from './index.ts';

/** Distance from P to the segment A–B (the reference, written independently: projection parameter clamped to [0, 1]). */
function refDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - ax, py - ay);
  const u = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}
/** Exact squared distance to the segment as a fraction [num, den] of BigInts (the reference: no rounding anywhere). */
function exactDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): [bigint, bigint] {
  const dx = BigInt(bx - ax), dy = BigInt(by - ay), ex = BigInt(px - ax), ey = BigInt(py - ay), len2 = dx * dx + dy * dy;
  const dot = ex * dx + ey * dy;
  if (len2 === 0n || dot <= 0n) return [ex * ex + ey * ey, 1n];
  if (dot >= len2) { const fx = BigInt(px - bx), fy = BigInt(py - by); return [fx * fx + fy * fy, 1n]; }
  const cross = dx * ey - dy * ex;
  return [cross * cross, len2];
}
/** Brute force: dedupe, then recursive RDP comparing exact fractions (farthest first, lowest index on a tie). */
function bruteRdp(p: InkPoints, eps: number): InkPoints {
  const idx: number[] = [];
  for (let j = 0; j < p.x.length; j++) if (!idx.length || p.x[idx[idx.length - 1]!] !== p.x[j] || p.y[idx[idx.length - 1]!] !== p.y[j]) idx.push(j);
  const kept = new Set<number>([0, idx.length - 1]);
  const e2 = BigInt(eps * eps);
  const rec = (a: number, b: number) => {
    let best = -1, bn = -1n, bd = 1n;
    for (let j = a + 1; j < b; j++) {
      const P = idx[j]!, A = idx[a]!, B = idx[b]!;
      const [n, d] = exactDist2(p.x[P]!, p.y[P]!, p.x[A]!, p.y[A]!, p.x[B]!, p.y[B]!);
      if (n * bd > bn * d) { bn = n; bd = d; best = j; }
    }
    if (best >= 0 && bn > e2 * bd) { kept.add(best); rec(a, best); rec(best, b); }
  };
  if (idx.length > 2) rec(0, idx.length - 1);
  const order = [...kept].filter((k) => k < idx.length).sort((a, b) => a - b).map((k) => idx[k]!);
  return { x: order.map((j) => p.x[j]!), y: order.map((j) => p.y[j]!), t: order.map((j) => p.t[j]!) };
}
/** Largest distance from any raw point to the kept polyline. */
function maxDeviation(raw: InkPoints, kept: InkPoints): number {
  let worst = 0;
  for (let j = 0; j < raw.x.length; j++) {
    let d = Infinity;
    if (kept.x.length === 1) d = Math.hypot(raw.x[j]! - kept.x[0]!, raw.y[j]! - kept.y[0]!);
    for (let k = 0; k + 1 < kept.x.length; k++) d = Math.min(d, refDist(raw.x[j]!, raw.y[j]!, kept.x[k]!, kept.y[k]!, kept.x[k + 1]!, kept.y[k + 1]!));
    worst = Math.max(worst, d);
  }
  return worst;
}
const lcg = (seed: number) => { let r = seed >>> 0; return () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32; };
/** A seeded raw pen stroke: a random walk with turns, runs of repeats (a resting pen), sometimes closed, sometimes doubling back. */
function rawStroke(seed: number): InkPoints {
  const rnd = lcg(seed);
  const n = 2 + Math.floor(rnd() * (seed % 10 === 0 ? 1500 : 300));
  let x = Math.round(rnd() * 20_000 - 10_000), y = Math.round(rnd() * 10_000 - 5_000), a = rnd() * 2 * Math.PI, time = 0;
  const p: InkPoints = { x: [], y: [], t: [] };
  for (let j = 0; j < n; j++) {
    p.x.push(x); p.y.push(y); p.t.push(time);
    time += Math.floor(rnd() * 20);
    if (rnd() < 0.1) continue; // a repeat of this position
    a += (rnd() - 0.5) * (rnd() < 0.05 ? 3 : 0.6);
    const step = 1 + rnd() * (rnd() < 0.5 ? 4 : 60);
    x = Math.round(x + Math.cos(a) * step); y = Math.round(y + Math.sin(a) * step);
  }
  if (seed % 7 === 0) { p.x.push(p.x[0]!); p.y.push(p.y[0]!); p.t.push(time); } // closed loop
  return p;
}

describe('simplifyInkStroke', () => {
  it('drops consecutive duplicates (the first keeps its time); keeps first and last; a straight run collapses to its ends', () => {
    expect(simplifyInkStroke({ x: [0, 0, 0, 10, 10], y: [0, 0, 0, 5, 5], t: [0, 7, 9, 20, 30] })).toEqual({ x: [0, 10], y: [0, 5], t: [0, 20] });
    expect(simplifyInkStroke({ x: [3], y: [4], t: [0] })).toEqual({ x: [3], y: [4], t: [0] });
    expect(simplifyInkStroke({ x: [], y: [], t: [] })).toEqual({ x: [], y: [], t: [] });
    const line = { x: Array.from({ length: 50 }, (_, j) => 100 * j), y: Array.from({ length: 50 }, (_, j) => 3 * (j % 2)), t: Array.from({ length: 50 }, (_, j) => 10 * j) };
    expect(simplifyInkStroke(line)).toEqual({ x: [0, 4900], y: [0, 3], t: [0, 490] });
    // a non-consecutive repeat is kept
    expect(simplifyInkStroke({ x: [0, 100, 0], y: [0, 0, 0], t: [0, 1, 2] }).x).toEqual([0, 100, 0]);
    expect(() => simplifyInkStroke({ x: [0], y: [], t: [0] })).toThrow(RangeError);
  });
  it('eps 6: a point at distance exactly 6 is dropped, at 7 kept; kept points keep their own t; the input is not changed', () => {
    const at = (d: number) => ({ x: [0, 500, 1000], y: [0, d, 0], t: [0, 33, 80] });
    expect(simplifyInkStroke(at(INK_SIMPLIFY_EPS)).x).toEqual([0, 1000]);
    const k = at(7);
    const copy = structuredClone(k);
    expect(simplifyInkStroke(k)).toEqual({ x: [0, 500, 1000], y: [0, 7, 0], t: [0, 33, 80] });
    expect(k).toEqual(copy);
  });
  it('the farthest point first; on a tie the lowest index', () => {
    // two points equally far from the chord, on either side: the lower index is split first, then the other is measured against the new segment
    const tie = { x: [0, 100, 200, 300], y: [0, 50, -50, 0], t: [0, 1, 2, 3] };
    expect(simplifyInkStroke(tie).x).toEqual([0, 100, 200, 300]);
    // farthest first: 500 (50 from the chord) before 400 (42), which is then 1.99 from the segment 0–500 and dropped
    const far = { x: [0, 400, 500, 1000], y: [0, 42, 50, 0], t: [0, 1, 2, 3] };
    expect(simplifyInkStroke(far).x).toEqual([0, 500, 1000]);
    // a tie that decides the result: both inner points are 50 from the chord; the lower index (480) is kept, and 520 is then
    // 3.83 from the segment 480–1000 and dropped (taking the higher index first would keep 520 and drop 480 instead)
    const same = { x: [0, 480, 520, 1000], y: [0, 50, 50, 0], t: [0, 1, 2, 3] };
    expect(simplifyInkStroke(same).x).toEqual([0, 480, 1000]);
  });
  it('a closed loop (A = B) is measured from A: a circle keeps its far side', () => {
    const n = 64;
    const circle = { x: Array.from({ length: n + 1 }, (_, j) => Math.round(1000 * Math.cos((2 * Math.PI * j) / n))), y: Array.from({ length: n + 1 }, (_, j) => Math.round(1000 * Math.sin((2 * Math.PI * j) / n))), t: Array.from({ length: n + 1 }, (_, j) => j) };
    const s = simplifyInkStroke(circle);
    expect(s.x[0]).toBe(1000); expect(s.x[s.x.length - 1]).toBe(1000);
    expect(s.x).toContain(-1000); // the farthest point from A is the opposite side, index 32
    expect(s.x.length).toBeGreaterThan(8);
    expect(maxDeviation(circle, s)).toBeLessThanOrEqual(INK_SIMPLIFY_EPS);
  });
  it('a point that runs back past an end of its chord is measured to the segment, so it is kept', () => {
    // P is 0 units from the infinite line through A, B but 300 behind A
    expect(simplifyInkStroke({ x: [0, -300, 1000], y: [0, 0, 0], t: [0, 1, 2] }).x).toEqual([0, -300, 1000]);
  });
  it('property: equals a brute-force recursive RDP on 200 seeded raw strokes; every raw point within eps of the kept polyline', () => {
    let points = 0, kept = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const raw = rawStroke(seed);
      const s = simplifyInkStroke(raw);
      expect(s, `seed ${seed}`).toEqual(bruteRdp(raw, INK_SIMPLIFY_EPS));
      expect(maxDeviation(raw, s), `seed ${seed}`).toBeLessThanOrEqual(INK_SIMPLIFY_EPS + 1e-9);
      expect([s.x[0], s.y[0], s.t[0]]).toEqual([raw.x[0], raw.y[0], raw.t[0]]);
      expect([s.x.at(-1), s.y.at(-1)]).toEqual([raw.x.at(-1), raw.y.at(-1)]);
      for (let j = 1; j < s.t.length; j++) expect(s.t[j]!).toBeGreaterThanOrEqual(s.t[j - 1]!);
      points += raw.x.length; kept += s.x.length;
    }
    console.log(`simplifyInkStroke property: 200 strokes, ${points} raw points, ${kept} kept at eps ${INK_SIMPLIFY_EPS}`);
  });
  it(`one timing sample at MAX_RAW_STROKE_POINTS (${MAX_RAW_STROKE_POINTS}): a typical stroke and the worst case; recorded, not gated`, () => {
    const rnd = lcg(42);
    const typical = rawStroke(10);
    while (typical.x.length < MAX_RAW_STROKE_POINTS) { typical.x.push(typical.x.at(-1)! + Math.round(rnd() * 40 - 20)); typical.y.push(typical.y.at(-1)! + Math.round(rnd() * 40 - 20)); typical.t.push(typical.t.at(-1)! + 4); }
    typical.x.length = typical.y.length = typical.t.length = MAX_RAW_STROKE_POINTS;
    // worst case for RDP: a convex arc where every split peels one point off an end (O(n²) distance tests)
    const n = MAX_RAW_STROKE_POINTS;
    const arc = { x: Array.from({ length: n }, (_, j) => Math.round(30_000 * Math.cos(Math.PI * (j / (n - 1)) ** 4))), y: Array.from({ length: n }, (_, j) => Math.round(30_000 * Math.sin(Math.PI * (j / (n - 1)) ** 4))), t: Array.from({ length: n }, (_, j) => j) };
    const time = (p: InkPoints) => { const t0 = performance.now(); const s = simplifyInkStroke(p); return { ms: Math.round((performance.now() - t0) * 100) / 100, kept: s.x.length }; };
    const a = time(typical), b = time(arc);
    console.log(`simplifyInkStroke at ${n} raw points (one sample, this machine under load; not gated): random walk ${a.ms} ms (${a.kept} kept), steep arc ${b.ms} ms (${b.kept} kept)`);
    expect(a.kept).toBeGreaterThan(1);
    expect(b.kept).toBeGreaterThan(1);
  });
});
