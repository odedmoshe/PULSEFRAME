/**
 * Round trip of an own template (wave 8 owntemplate, builder W1; verifier C12 "most likely to go wrong" 3): random cut lists on
 * random uneven beat grids at 24, 25, 30000/1001 and 60 frames a second. A film is cut on the grid (each cut on its nearest frame),
 * saved with captureOwnTemplate, and planned again in another project at another anchor: every cut must come back on the same
 * frame, counted from the first picture. Synthetic, labelled test data: the grids are random numbers, not measured music.
 * - the uneven grid has timescale 48000 (sample times), and the music starts mid-bar BEFORE the first picture (a pickup beat
 *   before the first bar start, the clip placed earlier on the timeline than the first cut);
 * - the steady grid has a 6-decimal bpm and is planned again WITHOUT music (the steady grid at the film's own tempo, C11).
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import * as T from '@pulseframe/time';
import { applyTransaction, captureOwnTemplate, createProject, flashGapFrames, planTemplate, type Asset, type ProjectDocument } from './index.ts';

type Rate = { num: number; den: number };
const RATES: Rate[] = [{ num: 24, den: 1 }, { num: 25, den: 1 }, { num: 30000, den: 1001 }, { num: 60, den: 1 }];
const hash = (n: number) => `sha256:${n.toString(16).padStart(64, '0')}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' };
const origin = { method: 'random grid (property test, synthetic)', params: {}, createdAt: '2026-11-26T00:00:00.000Z', createdBy: 'test', edited: false };
const IMAGES = ['img_a', 'img_b', 'img_c'];
/** Beat steps a cut may move by: whole, half, third, quarter beats and a few more. */
const STEPS: [number, number][] = [[1, 4], [1, 3], [1, 2], [2, 3], [3, 4], [1, 1], [3, 2], [2, 1], [5, 3], [3, 1], [7, 8]];

function project(rate: Rate, beats: T.RationalTime[] | null, bpm: number | null, id: string): ProjectDocument {
  const doc = createProject({ id, name: 'p', width: 1280, height: 720, frameRate: rate });
  IMAGES.forEach((k, i) => { doc.assets[k] = { id: k, kind: 'image', name: `${k}.png`, contentHash: hash(i + 1), byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 1280, height: 720, codec: 'png', hasAlpha: false }, provenance: prov } as Asset; });
  if (beats) {
    doc.assets.mus = { id: 'mus', kind: 'audio', name: 'mus.wav', contentHash: hash(99), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(120, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: prov } as Asset;
    // a pickup beat: the first bar starts at beat 1
    doc.analyses.mus = { assetId: 'mus', beats: { origin, bpm, confidence: 0.8, beats, downbeats: beats.filter((_, i) => i >= 1 && (i - 1) % 4 === 0), meter: 4 } } as never;
  }
  return doc;
}
/** Interpolated time of beat position p (exact enough for choosing frames: the frames are what the test compares). */
const timeOfBeat = (beats: T.RationalTime[], p: number) => { const k = Math.floor(p), f = p - k; return T.toSeconds(beats[k]!) + f * (T.toSeconds(beats[k + 1]!) - T.toSeconds(beats[k]!)); };

/** Cut a film on `beats` (file clock), music placed at frame `musicAt` from the file's start; returns the cut frames. */
function cutFilm(rate: Rate, beats: T.RationalTime[], bpm: number | null, musicAt: number, firstBeat: number, steps: number[]): { doc: ProjectDocument; cuts: number[] } {
  const fps = rate.num / rate.den, gap = flashGapFrames(fps), off = musicAt / fps;
  const cuts: number[] = [];
  let p = firstBeat;
  cuts.push(Math.round((off + timeOfBeat(beats, p)) * fps));
  for (const s of steps) {
    const [a, b] = STEPS[s]!;
    const next = p + a / b;
    if (next > beats.length - 3) break;
    const f = Math.round((off + timeOfBeat(beats, next)) * fps);
    if (f - cuts[cuts.length - 1]! >= gap) { cuts.push(f); p = next; }
  }
  const doc = project(rate, beats, bpm, 'prj_film');
  const ops = cuts.slice(0, -1).map((c, i) => ({ op: 'add_clip', args: { assetId: IMAGES[i % 3]!, trackId: 'trk_video', start: T.frameTime(c, rate), duration: T.frameTime(cuts[i + 1]! - c, rate) } }));
  ops.push({ op: 'add_clip', args: { assetId: 'mus', trackId: 'trk_audio', start: T.frameTime(musicAt, rate) } as never });
  return { doc: applyTransaction(doc, ops, { idSeed: 'pf', actor: 'test' }).doc, cuts };
}

describe('own template round trip: cuts come back on their frames (C12)', () => {
  for (const rate of RATES) {
    it(`${rate.num}/${rate.den} fps, an uneven 48000-timescale grid, the music starting mid-bar before the first picture, planned again with the same music at another anchor`, () => {
      fc.assert(fc.property(
        fc.integer({ min: 70, max: 160 }), fc.array(fc.integer({ min: -3, max: 3 }), { minLength: 48, maxLength: 48 }), fc.integer({ min: 0, max: 47_999 }),
        fc.integer({ min: 0, max: 40 }), fc.double({ min: 0.15, max: 3.7, noNaN: true }), fc.array(fc.integer({ min: 0, max: STEPS.length - 1 }), { minLength: 2, maxLength: 24 }), fc.integer({ min: 0, max: 500 }),
        (bpm, jitter, pickup, musicAt, inBar, steps, atFrame) => {
          const interval = Math.round((48000 * 60) / bpm);
          let s = pickup;
          const beats = jitter.map((j) => { const t = T.rt(s, 48000); s += interval + Math.round((interval * j) / 100); return t; });
          // the first picture lies inside the first bar (after its start at beat 1), so the template's origin is the music's first bar start
          const { doc, cuts } = cutFilm(rate, beats, bpm, musicAt, 1 + inBar, steps);
          fc.pre(cuts.length >= 3);
          const { def, report } = captureOwnTemplate(doc, { name: 'p', genre: 'montage', lang: 'en', keepWords: false });
          expect(report.axis).toBe('beats');
          expect(report.notKept.map((r) => r.code)).not.toContain('cut_rounded');
          expect(report.notKept.map((r) => r.code)).not.toContain('outside_beats');
          const plan = planTemplate(project(rate, beats, bpm, 'prj_again'), def, { media: IMAGES, musicAssetId: 'mus', at: T.frameTime(atFrame, rate) });
          expect(plan.warnings.map((w) => w.code)).not.toContain('cuts_merged');
          expect(plan.predicted.boundaries).toEqual(cuts.map((c) => c - cuts[0]! + atFrame));
        },
      ), { numRuns: 40, seed: 20261126 + rate.num });
    });
    it(`${rate.num}/${rate.den} fps, a steady grid at a 6-decimal bpm, planned again WITHOUT music (the film's own tempo)`, () => {
      fc.assert(fc.property(
        fc.integer({ min: 60_000_000, max: 179_999_999 }), fc.integer({ min: 0, max: 30 }), fc.double({ min: 0.15, max: 3.7, noNaN: true }), fc.array(fc.integer({ min: 0, max: STEPS.length - 1 }), { minLength: 2, maxLength: 20 }), fc.integer({ min: 0, max: 400 }),
        (micro, musicAt, inBar, steps, atFrame) => {
          const bpm = micro / 1e6; // six decimals
          const beats = Array.from({ length: 48 }, (_, k) => T.rt(BigInt(k) * 60n * 1_000_000n, micro)); // exactly 60/bpm apart from 0
          const { doc, cuts } = cutFilm(rate, beats, bpm, musicAt, 1 + inBar, steps);
          fc.pre(cuts.length >= 3);
          const { def, report } = captureOwnTemplate(doc, { name: 'p', genre: 'montage', lang: 'en', keepWords: false });
          expect(report.notKept.map((r) => r.code)).not.toContain('cut_rounded');
          expect(def.own?.origin.bpm).toBe(bpm);
          const plan = planTemplate(project(rate, null, null, 'prj_none'), def, { media: IMAGES, musicAssetId: null, at: T.frameTime(atFrame, rate) });
          expect(plan.predicted.boundaries).toEqual(cuts.map((c) => c - cuts[0]! + atFrame));
        },
      ), { numRuns: 30, seed: 7 + rate.num });
    });
  }
});
