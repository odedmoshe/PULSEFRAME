/**
 * LABELLED STAND-IN of W1's core functions (wave 8 understand), for W2's tests and proof ONLY while W1's understand.ts is not merged
 * (UNDERSTAND_BUILT.core false). It follows the doc comments of packages/core/src/understand.ts; it is not W1's code and proves nothing
 * about it. `useStandInWhileW1Missing()` points the job's UNDERSTAND_CORE at it only when core throws UnderstandNotBuilt; the
 * integrator deletes this file once W1 is merged (then the real functions are used and the same tests must pass).
 */
import { createHash } from 'node:crypto';
import { UNDERSTAND_BUILT, UNDERSTAND_LIMITS, type SpanPlan } from '@pulseframe/core';
import { UNDERSTAND_CORE } from '../../../apps/server/src/understand/job.ts';

export const STAND_IN_LABEL = 'STAND-IN of W1 understandSpans/cutsDigest (W1 not merged)';

function keysOf(start: number, end: number, want: number): number[] {
  const L = end - start, k = Math.max(1, Math.min(want, L));
  return k === 1 ? [start + Math.floor(L / 2)] : Array.from({ length: k }, (_, j) => start + Math.floor(((2 * j + 1) * L) / (2 * k)));
}
export function standInSpans(cutFrames: readonly number[], frameCount: number, rate: { num: number; den: number } | null, o: { densitySeconds: number; minSpanSeconds: number; framesPerSpan: number }): { spans: SpanPlan[]; truncated: boolean } {
  if (!rate) return { spans: [{ i: 0, shots: [0, 0], start: 0, end: 1, keys: [0] }], truncated: false };
  const edges = [0, ...cutFrames.filter((c) => c > 0 && c < frameCount), frameCount];
  const shots = edges.slice(0, -1).map((s, i) => ({ i, start: s, end: edges[i + 1]! }));
  const minF = Math.ceil((o.minSpanSeconds * rate.num) / rate.den);
  const groups: { a: number; b: number; start: number; end: number }[] = [];
  for (const s of shots) {
    const last = groups[groups.length - 1];
    const short = s.end - s.start < minF;
    if (last && short && last.end - last.start < minF) { last.b = s.i; last.end = s.end; }
    else groups.push({ a: s.i, b: s.i, start: s.start, end: s.end });
  }
  for (let density = o.densitySeconds; ; density *= 2) {
    const D = Math.ceil((density * rate.num) / rate.den);
    const spans: SpanPlan[] = [];
    for (const g of groups) {
      const L = g.end - g.start, n = Math.max(1, Math.ceil(L / D)), base = Math.floor(L / n), extra = L % n;
      let s = g.start;
      for (let j = 0; j < n; j++) { const len = base + (j < extra ? 1 : 0); spans.push({ i: spans.length, shots: [g.a, g.b], start: s, end: s + len, keys: keysOf(s, s + len, o.framesPerSpan) }); s += len; }
    }
    if (spans.length <= UNDERSTAND_LIMITS.maxSpansPerFile) return { spans, truncated: false };
    if (density >= 30) return { spans: spans.slice(0, UNDERSTAND_LIMITS.maxSpansPerFile), truncated: true };
  }
}
export const standInCutsDigest = (cutFrames: readonly number[]): string => `sha256:${createHash('sha256').update([...cutFrames].sort((a, b) => a - b).join(','), 'utf8').digest('hex')}`;

/** Points the job at the stand-in when W1's functions are not built; returns which one is used. */
export function useStandInWhileW1Missing(): 'core' | 'stand-in' {
  if (UNDERSTAND_BUILT.core) return 'core';
  UNDERSTAND_CORE.understandSpans = standInSpans;
  UNDERSTAND_CORE.cutsDigest = standInCutsDigest;
  return 'stand-in';
}
