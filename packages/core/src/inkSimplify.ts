/**
 * Simplification of one stroke at pen-up (wave 8 ink; inkContract.ts). The editor calls it once per stroke; add_ink stores what it
 * is given and never simplifies.
 */
import { INK_SIMPLIFY_EPS, type InkPoints } from './inkContract.ts';

/**
 * Squared distance from P to the SEGMENT A–B (doubles). Inside the segment's span it is cross² / |B−A|²; beyond an end it is the
 * squared distance to that end; when A = B (a closed loop) it is |P − A|². Measuring to the segment rather than to the infinite
 * line keeps every dropped point within eps of the simplified polyline, including a point that runs back past an end.
 */
function segDist2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay, ex = px - ax, ey = py - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return ex * ex + ey * ey;
  const dot = ex * dx + ey * dy;
  if (dot <= 0) return ex * ex + ey * ey;
  if (dot >= len2) { const fx = px - bx, fy = py - by; return fx * fx + fy * fy; }
  const cross = dx * ey - dy * ex;
  return (cross * cross) / len2;
}

/**
 * ink-plan §4.1 as corrected by C11 (doubles, no BigInt; the input is capped at MAX_RAW_STROKE_POINTS by the editor): drop consecutive
 * duplicate (x, y) (the first keeps its time), then Ramer–Douglas–Peucker with an explicit stack at tolerance `eps` (INK_UNIT), the
 * farthest point first and on a tie the lowest index; a closed loop (A = B) measures |P − A|. Kept points keep their own t.
 * Deterministic; the result's first and last points are the input's (positions; when the input ends on repeats of one position,
 * the last point carries the time of the first of them, as every run of duplicates does).
 * A point is dropped when its distance to the segment between its kept neighbours is at most eps (heuristic, INK_METHOD).
 * Distances are to the segment, not the infinite line (see segDist2). Every operation is IEEE `+ − × ÷` and compare, identical on
 * every host (C11). The input is not changed.
 */
export function simplifyInkStroke(p: InkPoints, eps: number = INK_SIMPLIFY_EPS): InkPoints {
  const n = p.x.length;
  if (p.y.length !== n || p.t.length !== n) throw new RangeError('simplifyInkStroke: x, y and t must have the same length');
  // 1. consecutive duplicates
  const x: number[] = [], y: number[] = [], t: number[] = [];
  for (let j = 0; j < n; j++) {
    const k = x.length;
    if (k > 0 && x[k - 1] === p.x[j] && y[k - 1] === p.y[j]) continue;
    x.push(p.x[j]!); y.push(p.y[j]!); t.push(p.t[j]!);
  }
  const m = x.length;
  if (m <= 2) return { x, y, t };
  // 2. RDP, explicit stack of [first, last] ranges whose ends are kept
  const keep = new Uint8Array(m);
  keep[0] = 1; keep[m - 1] = 1;
  const eps2 = eps * eps;
  const stack: number[] = [0, m - 1];
  while (stack.length) {
    const b = stack.pop()!, a = stack.pop()!;
    if (b - a < 2) continue;
    let best = -1, bestD = -1;
    const ax = x[a]!, ay = y[a]!, bx = x[b]!, by = y[b]!;
    for (let j = a + 1; j < b; j++) {
      const d = segDist2(x[j]!, y[j]!, ax, ay, bx, by);
      if (d > bestD) { bestD = d; best = j; } // strict: on a tie the lowest index stays
    }
    if (bestD > eps2) {
      keep[best] = 1;
      stack.push(a, best, best, b);
    }
  }
  const ox: number[] = [], oy: number[] = [], ot: number[] = [];
  for (let j = 0; j < m; j++) if (keep[j]) { ox.push(x[j]!); oy.push(y[j]!); ot.push(t[j]!); }
  return { x: ox, y: oy, t: ot };
}
