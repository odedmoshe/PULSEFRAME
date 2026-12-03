/**
 * The music render yields inside a long sampled note (final audit F2, 2026-12-03). proof:instruments I13 measured an event-loop
 * stall of 144–279 ms on a 128 s recorded render; its CPU profile put it in one pad note of 158,400 frames rendered whole between
 * two yields. Here the sampler's two entry points are wrapped (vi.mock, the originals still do the work) to count the sampled frames
 * rendered; the render's `cancel` is read at every yield, so the frames rendered between two yields are known exactly.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { samplerTestBank } from '../../../../packages/evals/src/instruments-proof.sampler.ts';

const counter = { frames: 0 };
vi.mock('./sampler.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('./sampler.ts')>();
  return {
    ...real,
    renderSampled: (...a: Parameters<typeof real.renderSampled>) => { const n = real.renderSampled(...a); counter.frames += n; return n; },
    startSampled: (...a: Parameters<typeof real.startSampled>) => {
      const v = real.startSampled(...a);
      return { n: v.n, render: (i0: number, i1: number) => { v.render(i0, i1); counter.frames += Math.max(0, Math.min(i1, v.n) - i0); } };
    },
  };
});
const { renderMusic } = await import('./render.ts');
const { renderSampled, startSampled } = await import('./sampler.ts');

describe('the music render yields inside a long sampled note', () => {
  it('never renders more than two spans (30,000 sampled frames) between two yields, and the bytes do not depend on it', async () => {
    const bank = samplerTestBank();
    const marks: number[] = [];
    const cancel = { get cancelled() { marks.push(counter.frames); return false; } };
    counter.frames = 0;
    const r = await renderMusic('music.calm', 16, 1, { bank, cancel });
    const total = counter.frames;
    marks.push(total);
    let most = 0;
    for (let i = 1; i < marks.length; i++) most = Math.max(most, marks[i]! - marks[i - 1]!);
    expect(total).toBeGreaterThan(150_000); // the test bank's pads hold long notes: there is something to split
    expect(most).toBeLessThanOrEqual(30_000);
    // the same render without counting yields gives the same file
    const again = await renderMusic('music.calm', 16, 1, { bank });
    expect(createHash('sha256').update(again.wav).digest('hex')).toBe(createHash('sha256').update(r.wav).digest('hex'));
  }, 120_000);

  it('a note rendered in uneven spans equals the note rendered whole', () => {
    const bank = samplerTestBank();
    for (const [part, midi, gate] of [['pad', 62, 96_000], ['lead', 72, 4_000], ['arp', 55, 30_000]] as const) {
      const p = bank.parts[part];
      if (!p) continue;
      const L = new Float64Array(200_000), R = new Float64Array(200_000), L2 = new Float64Array(200_000), R2 = new Float64Array(200_000);
      const n = renderSampled(p, midi, 0.8, gate, L, R);
      const v = startSampled(p, midi, 0.8, gate, L2, R2);
      expect(v.n).toBe(n);
      for (let i0 = 0, k = 1; i0 < n; k++) { const i1 = Math.min(n, i0 + 997 * k); v.render(i0, i1); i0 = i1; }
      expect(Buffer.from(L2.buffer, 0, n * 8).equals(Buffer.from(L.buffer, 0, n * 8))).toBe(true);
      expect(Buffer.from(R2.buffer, 0, n * 8).equals(Buffer.from(R.buffer, 0, n * 8))).toBe(true);
    }
  });
});
