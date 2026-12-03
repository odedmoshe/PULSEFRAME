/**
 * «מאחורי הדמות» in the engine (wave 8 behind). Built in the pre-pass: withPictureOf carries the subject of the picture it shows
 * (verifier C7), the scratch slot table (C3) and placedOutline. The builders' checks are in behindGraph.test.ts (W1) and
 * subjectCoverage.test.ts (W2), named after the plan's proof checks (behind-plan.md §6 as corrected by behind-verify.md C18).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import type { ResolvedSubject, Transform } from '@pulseframe/core';
import { withPictureOf, ADJUST_PASS_SLOT, type VideoLayer } from './evaluate.ts';
import { BEHIND_KNOCKOUT_SLOT, REGION_COPY_SLOT, REGION_MASK_SLOT } from './look.ts';
import { TAP_PLACE_SLOT } from './taps.ts';
import { TEXT_FX_SLOTS } from './textEffects.ts';
import { CANVAS_TRANSITION_SLOT } from './canvasTransitions.ts';
import { placedOutline } from './subjectCoverage.ts';
import { SCOPED_LAYER_SLOT } from './compositor2d.ts';

const subject = (x: number): ResolvedSubject => ({ v: 1, shape: 'rect', polygon: [[x, 0], [x + 0.1, 0], [x + 0.1, 0.1], [x, 0.1]], feather: 0, state: 'tracked', active: true, sourceFrame: Math.round(x * 100) });
const transform: Transform = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
const video = (frame: number, s?: ResolvedSubject): VideoLayer => ({ kind: 'video', clipId: 'clp_a', trackId: 'trk_v', assetId: 'ast_a', sourceTime: T.frameTime(frame, { num: 30, den: 1 }), sourceFrameIndex: frame, sourceSeekSeconds: (frame + 0.5) / 30, sourceWidth: 640, sourceHeight: 360, transform, ...(s ? { subject: s } : {}) });

describe('C7: a velocity ramp shows another source frame, and the subject of THAT frame goes with it', () => {
  it('withPictureOf takes the subject of the picture shown, and drops the own one when the shown picture has none', () => {
    const own = video(10, subject(0.1)), shown = video(14, subject(0.14));
    expect(withPictureOf(own, shown).subject).toEqual(shown.subject);
    expect(withPictureOf(own, shown).sourceFrameIndex).toBe(14);
    expect('subject' in withPictureOf(own, video(14))).toBe(false);
  });
});

describe('C3: the scratch slots of the engine are distinct; the knock-out plane has its own', () => {
  it('no two named slots share a number, and slot 19 is the knock-out plane', () => {
    const named = { TAP_PLACE_SLOT, ...Object.fromEntries(Object.entries(TEXT_FX_SLOTS).map(([k, v]) => [`TEXT_FX_SLOTS.${k}`, v])), CANVAS_TRANSITION_SLOT, ADJUST_PASS_SLOT, SCOPED_LAYER_SLOT, REGION_COPY_SLOT, REGION_MASK_SLOT, BEHIND_KNOCKOUT_SLOT };
    const nums = Object.values(named);
    expect(new Set(nums).size).toBe(nums.length);
    expect(BEHIND_KNOCKOUT_SLOT).toBe(19);
    // the look system's own fixed slots 0–9 are below every named one
    expect(Math.min(...nums)).toBeGreaterThanOrEqual(8);
  });
});

describe('placedOutline: the shape in frame px, as the layer is placed', () => {
  it('translate · rotate · scale of (lx·w, ly·h)', () => {
    const s: ResolvedSubject = { ...subject(0), polygon: [[0.5, 0], [0, 0.5]] };
    expect(placedOutline(s, { cx: 100, cy: 50, w: 200, h: 100, rotation: 0, scale: 1 })).toEqual([[200, 50], [100, 100]]);
    const r = placedOutline(s, { cx: 0, cy: 0, w: 200, h: 100, rotation: 90, scale: 2 });
    expect(r[0]![0]).toBeCloseTo(0, 9); expect(r[0]![1]).toBeCloseTo(200, 9);
  });
});
