/**
 * capturePlace.ts properties (wave 8 capture, plan §3.3, verify C10; check 1 core half): every start is frame-aligned, the exact
 * rational identity start − sourceIn === anchor holds, no sourceIn is ever negative, only whole numbers go in.
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as T from '@pulseframe/time';
import { statedLatencySamples, takesPlacement, voiceOverPlacement, CAPTURE_PLACE_BUILT } from './index.ts';

const RATES: T.Rate[] = [{ num: 24, den: 1 }, { num: 25, den: 1 }, { num: 30, den: 1 }, { num: 30000, den: 1001 }, { num: 60, den: 1 }, { num: 24000, den: 1001 }];
const rateArb = fc.constantFrom(...RATES);
const roleArb = fc.constantFrom('screen' as const, 'camera' as const, 'voice' as const);
const durArb = fc.tuple(fc.integer({ min: 0, max: 40 * 60 * 48000 }), fc.constantFrom(48000, 44100, 1000, 1_000_000, 30, 1)).map(([v, ts]) => T.rt(v, ts));

describe('takesPlacement', () => {
  it('is built', () => expect(CAPTURE_PLACE_BUILT).toBe(true));
  it('every kept take starts at frame `at`; the latest-started take has sourceIn 0; start − sourceIn = at − (latest − offset)/10⁶ exactly; durations whole frames inside the source', () => {
    fc.assert(fc.property(
      fc.array(fc.record({ role: roleArb, startOffsetUs: fc.integer({ min: 0, max: 60_000_000 }), duration: durArb }), { minLength: 1, maxLength: 3 }),
      fc.integer({ min: 0, max: 200_000 }), rateArb,
      (raw, at, rate) => {
        const takes = raw.map((t, i) => ({ ...t, assetId: `a${i}` }));
        const r = takesPlacement(takes, at, rate);
        expect(r.takes.length + r.skipped.length).toBe(takes.length);
        const latest = Math.max(...takes.map((t) => t.startOffsetUs));
        for (const p of r.takes) {
          const t = takes.find((x) => x.assetId === p.assetId)!;
          expect(T.isFrameAligned(p.start, rate)).toBe(true);
          expect(T.eq(p.start, T.frameTime(at, rate))).toBe(true);
          expect(T.isNegative(p.sourceIn!)).toBe(false);
          expect(T.eq(T.sub(p.start, p.sourceIn!), T.sub(T.frameTime(at, rate), T.rt(latest - t.startOffsetUs, 1_000_000)))).toBe(true);
          if (t.startOffsetUs === latest) expect(T.isZero(p.sourceIn!)).toBe(true);
          expect(T.isFrameAligned(p.duration!, rate)).toBe(true);
          expect(T.lt(T.ZERO, p.duration!)).toBe(true);
          // inside the source, and floored: one more frame would not fit
          expect(T.lte(T.add(p.sourceIn!, p.duration!), t.duration)).toBe(true);
          expect(T.lt(t.duration, T.add(T.add(p.sourceIn!, p.duration!), T.frameTime(1, rate)))).toBe(true);
        }
        for (const s of r.skipped) {
          const t = takes.find((x) => x.assetId === s.assetId)!;
          expect(T.lt(T.sub(t.duration, T.rt(latest - t.startOffsetUs, 1_000_000)), T.frameTime(1, rate))).toBe(true);
        }
      },
    ), { numRuns: 400 });
  });
  it('two takes 700 ms apart: the earlier one starts 0.7 s into its source', () => {
    const r = takesPlacement([{ assetId: 's', role: 'screen', startOffsetUs: 0, duration: T.rt(10, 1) }, { assetId: 'c', role: 'camera', startOffsetUs: 700_000, duration: T.rt(9, 1) }], 30, { num: 30, den: 1 });
    expect(r.takes.map((t) => [t.assetId, T.toSeconds(t.sourceIn!), T.frameCount(t.duration!, { num: 30, den: 1 })])).toEqual([['s', 0.7, 279], ['c', 0, 270]]);
    expect(r.skipped).toEqual([]);
  });
  it('only whole numbers go in', () => {
    const r30 = { num: 30, den: 1 };
    expect(() => takesPlacement([{ assetId: 'a', role: 'screen', startOffsetUs: 0.5, duration: T.rt(1, 1) }], 0, r30)).toThrow(RangeError);
    expect(() => takesPlacement([{ assetId: 'a', role: 'screen', startOffsetUs: -1, duration: T.rt(1, 1) }], 0, r30)).toThrow(RangeError);
    expect(() => takesPlacement([], 1.5, r30)).toThrow(RangeError);
    expect(() => takesPlacement([], 0, { num: 29.97, den: 1 })).toThrow(RangeError);
  });
});

describe('voiceOverPlacement', () => {
  it('start is aligned, start − sourceIn === anchor exactly, sourceIn ≥ 0 and < one frame unless the anchor is before 0, anchor = (m0 − R − K)/sr', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 2 ** 40 }), fc.integer({ min: -(2 ** 40), max: 2 ** 40 }), fc.integer({ min: 0, max: 96_000 }), fc.constantFrom(44100, 48000, 96000, 8000), rateArb,
      (m0, K, latencySamples, sampleRate, rate) => {
        const v = voiceOverPlacement({ m0, K, latencySamples, sampleRate }, rate);
        expect(T.eq(v.anchor, T.rt(BigInt(m0) - BigInt(latencySamples) - BigInt(K), sampleRate))).toBe(true);
        expect(T.isFrameAligned(v.start, rate)).toBe(true);
        expect(T.isNegative(v.start)).toBe(false);
        expect(T.isNegative(v.sourceIn)).toBe(false);
        expect(T.eq(T.sub(v.start, v.sourceIn), v.anchor)).toBe(true);
        if (T.isNegative(v.anchor)) expect(T.isZero(v.start)).toBe(true);
        else expect(T.lt(v.sourceIn, T.frameTime(1, rate))).toBe(true);
      },
    ), { numRuns: 600 });
  });
  it('a take recorded from 0 with latency: start 0, sourceIn = the latency; on a frame boundary: sourceIn 0', () => {
    const v = voiceOverPlacement({ m0: 1000, K: 1000, latencySamples: 2400, sampleRate: 48000 }, { num: 30, den: 1 });
    expect([T.isZero(v.start), T.toSeconds(v.sourceIn)]).toEqual([true, 0.05]);
    const w = voiceOverPlacement({ m0: 48000 * 2 + 500, K: 500, latencySamples: 0, sampleRate: 48000 }, { num: 30, den: 1 });
    expect([T.toSeconds(w.start), T.isZero(w.sourceIn)]).toEqual([2, true]);
  });
  it('only whole numbers go in', () => {
    const r30 = { num: 30, den: 1 };
    expect(() => voiceOverPlacement({ m0: 1.5, K: 0, latencySamples: 0, sampleRate: 48000 }, r30)).toThrow(RangeError);
    expect(() => voiceOverPlacement({ m0: 1, K: 0.2, latencySamples: 0, sampleRate: 48000 }, r30)).toThrow(RangeError);
    expect(() => voiceOverPlacement({ m0: 1, K: 0, latencySamples: -1, sampleRate: 48000 }, r30)).toThrow(RangeError);
    expect(() => voiceOverPlacement({ m0: 1, K: 0, latencySamples: 0, sampleRate: 44100.5 }, r30)).toThrow(RangeError);
  });
});

describe('statedLatencySamples (the one rounding)', () => {
  it('sums the three stated figures and rounds once; clamps to 0..96000', () => {
    expect(statedLatencySamples(0.032, 0.01, 0.01, 48000)).toBe(Math.round(0.052 * 48000));
    expect(statedLatencySamples(0.032, 0.01, undefined, 44100)).toBe(Math.round(0.042 * 44100));
    expect(statedLatencySamples(0, 0, 0, 48000)).toBe(0);
    expect(statedLatencySamples(5, 0, 0, 48000)).toBe(96_000);
    fc.assert(fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), fc.option(fc.double({ min: 0, max: 1, noNaN: true }), { nil: undefined }), fc.constantFrom(44100, 48000),
      (o, b, t, sr) => { const n = statedLatencySamples(o, b, t, sr); expect(Number.isInteger(n) && n >= 0 && n <= 96_000).toBe(true); }));
  });
  it('refuses figures that are not delays', () => {
    expect(() => statedLatencySamples(Number.NaN, 0, 0, 48000)).toThrow(RangeError);
    expect(() => statedLatencySamples(0, -0.1, 0, 48000)).toThrow(RangeError);
    expect(() => statedLatencySamples(0, 0, Number.POSITIVE_INFINITY, 48000)).toThrow(RangeError);
    expect(() => statedLatencySamples(0, 0, 0, 0)).toThrow(RangeError);
  });
});
