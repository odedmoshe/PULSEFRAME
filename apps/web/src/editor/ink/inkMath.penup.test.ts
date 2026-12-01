/** Pen-up calls core's simplifyInkStroke exactly once per stroke, also when the stroke is then split into pieces (wave 8 ink, integration). */
import { describe, expect, it, vi } from 'vitest';
import * as core from '@pulseframe/core';
import { finishStroke } from './inkMath.ts';

vi.mock('@pulseframe/core', async (importOriginal) => {
  const m = await importOriginal<typeof import('@pulseframe/core')>();
  return { ...m, simplifyInkStroke: vi.fn(m.simplifyInkStroke) };
});

describe('pen-up', () => {
  it('simplifies once per stroke with the real function, before a long stroke is split', () => {
    const spy = vi.mocked(core.simplifyInkStroke);
    const n = core.MAX_STROKE_POINTS * 2 + 10;
    // a zigzag far beyond the tolerance, so nothing is dropped and the stroke must be split
    const raw = { x: Array.from({ length: n }, (_, i) => i * 3), y: Array.from({ length: n }, (_, i) => (i % 2) * 500), t: Array.from({ length: n }, (_, i) => i) };
    spy.mockClear();
    const r = finishStroke(raw, { brush: 'marker', color: '#ffffff', width: 80 }, null, 0)!;
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]![0]).toEqual(raw);
    expect(r.split).toBe(true);
    expect(r.strokes.length).toBe(3);
  });
});
