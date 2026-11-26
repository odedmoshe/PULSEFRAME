/**
 * «מאחורי הדמות» — the pixels: subjectCoverage and the compositor's knock-out (W2 owns this file; behind-w2.md). Each todo is named after a check of the plan as corrected by
 * the verifier; the builder turns each into a test. None may be deleted; one that cannot be built is reported with the reason.
 */
import { describe, it } from 'vitest';

describe('W2 — the pixels (subjectCoverage.ts, compositor2d.ts knockOut)', () => {
  it.todo('check 1: a rect subject on integer bounds, feather 0, gives exactly 255 inside and 0 outside, the 255 count equal to its area');
  it.todo('check 2: the ellipse\'s area is within 0.2% of πab (its 72-gon 0.13% below); a triangle\'s within 0.5%');
  it.todo('check 4: feather r gives a symmetric ramp of 4r+1 px, its 50% crossing within 0.5 px of the edge');
  it.todo('check 5: union, opacity and C2 occlusion match their integer formulas for every byte pair of a 16×16 grid');
  it.todo('C2: B-roll on V2 over A-roll on V1 with the subject on V1: an opaque V2 rectangle covering the subject leaves NO hole in the title');
  it.todo('C3: the knock-out draws slot 19 at the frame size by sub-rectangle with destination-out; no other scratch size is created');
  it.todo('"most likely" 3: a faded behind title whose coverage bbox does not meet its area draws byte-identical to the same title not behind');
  it.todo('check 6 (Node half): the SHA-256 of the coverage bytes of 10 seeded inputs (shapes, rotations, scales, feathers, occluders) is pinned; the proof compares Chromium to it');
});
