/** The curve graph's editing rules (W2; grade-plan §3.7, grade-verify C11; proof G11, G12). */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gradeCurveIssue, type GradeCurve } from '@pulseframe/core';
import { addPointAfter, curveKeyAction, deletePoint, GRADE_CURVE_ADD_MIN_GAP, movePoint } from './gradeCurveEdit.ts';

const C: GradeCurve = [[0, 0], [64, 56], [192, 200], [255, 255]];
// STAND-IN (tests only): core's gradeCurveTable is W1's and not merged; a table that is the identity line plus a marker so y = table[x] is checkable.
const table = (marker = 0) => Uint8Array.from({ length: 256 }, (_, v) => Math.min(255, v + marker));

describe('curve editing (W2)', () => {
  it('↑ five times on point 2 raises its output by 5; Shift steps 8; outputs clamp to 0..255', () => {
    let c = C;
    for (let i = 0; i < 5; i++) c = movePoint(c, 1, 0, 1);
    expect(c[1]).toEqual([64, 61]);
    expect(movePoint(c, 1, 0, 8)[1]).toEqual([64, 69]);
    expect(movePoint(C, 1, 0, 1000)[1]).toEqual([64, 255]);
    expect(movePoint(C, 1, 0, -1000)[1]).toEqual([64, 0]);
    expect(C[1]).toEqual([64, 56]);
  });
  it('←/→ move the input, clamped to the neighbours ±4; end points move vertically only', () => {
    expect(movePoint(C, 1, 8, 0)[1]).toEqual([72, 56]);
    expect(movePoint(C, 1, -1000, 0)[1]).toEqual([4, 56]);
    expect(movePoint(C, 1, 1000, 0)[1]).toEqual([188, 56]);
    expect(movePoint(C, 0, 20, 5)[0]).toEqual([0, 5]);
    expect(movePoint(C, 3, -20, -5)[3]).toEqual([255, 250]);
  });
  it('a drag of point 2 past point 3 stops 4 short of it (G12)', () => {
    const c = movePoint(C, 1, 500, 0);
    expect(c[1]![0]).toBe(C[2]![0] - 4);
    expect(gradeCurveIssue(c)).toBeNull();
  });
  it('Enter adds a point half-way to the next (the previous for the last) with y = table[x]; refused as noRoom under a gap of 8 and as full at 12 points', () => {
    const t = table(3);
    const a = addPointAfter(C, 1, t);
    expect('curve' in a && a.curve[2]).toEqual([128, t[128]]);
    expect('index' in a && a.index).toBe(2);
    const l = addPointAfter(C, 3, t);
    expect('curve' in l && l.curve[3]).toEqual([223, t[223]]);
    expect('index' in l && l.index).toBe(3);
    const tight: GradeCurve = [[0, 0], [100, 100], [100 + GRADE_CURVE_ADD_MIN_GAP - 1, 120], [255, 255]];
    expect(addPointAfter(tight, 1, t)).toEqual({ refused: 'noRoom' });
    const eight: GradeCurve = [[0, 0], [8, 8], [255, 255]];
    const ok = addPointAfter(eight, 0, t);
    expect('curve' in ok && gradeCurveIssue(ok.curve)).toBeNull();
    const full = Array.from({ length: 12 }, (_, i) => [Math.min(255, i * 20), i * 20]) as GradeCurve;
    full[11] = [255, 255];
    expect(addPointAfter(full, 2, t)).toEqual({ refused: 'full' });
  });
  it('Delete removes an interior point and focus goes to its left neighbour; an end point is refused as endPoint', () => {
    expect(deletePoint(C, 2)).toEqual({ curve: [[0, 0], [64, 56], [255, 255]], focus: 1 });
    expect(deletePoint(C, 0)).toEqual({ refused: 'endPoint' });
    expect(deletePoint(C, 3)).toEqual({ refused: 'endPoint' });
    expect(deletePoint([[0, 0], [255, 255]], 1)).toEqual({ refused: 'endPoint' });
  });
  it('every result passes core gradeCurveIssue', () => {
    let c: GradeCurve = [[0, 0], [255, 255]];
    const t = table();
    for (let i = 0; i < 40; i++) {
      const r = addPointAfter(c, i % c.length, t);
      if ('curve' in r) c = r.curve;
      c = movePoint(c, (i * 7) % c.length, (i * 13) % 50 - 25, (i * 29) % 90 - 45);
      if (i % 5 === 4) { const d = deletePoint(c, 1); if ('curve' in d) c = d.curve; }
      expect(gradeCurveIssue(c)).toBeNull();
    }
  });
  it('the keys: arrows move by 1 (Shift 8) along the input and output axes, Enter adds, Delete and Backspace remove, others are not ours', () => {
    expect(curveKeyAction('ArrowUp', false)).toEqual({ kind: 'move', dx: 0, dy: 1 });
    expect(curveKeyAction('ArrowDown', true)).toEqual({ kind: 'move', dx: 0, dy: -8 });
    expect(curveKeyAction('ArrowLeft', false)).toEqual({ kind: 'move', dx: -1, dy: 0 });
    expect(curveKeyAction('ArrowRight', true)).toEqual({ kind: 'move', dx: 8, dy: 0 });
    expect(curveKeyAction('Enter', false)).toEqual({ kind: 'add' });
    expect(curveKeyAction('Delete', false)).toEqual({ kind: 'delete' });
    expect(curveKeyAction('Backspace', false)).toEqual({ kind: 'delete' });
    expect(curveKeyAction('a', false)).toBeNull();
    expect(curveKeyAction('Tab', false)).toBeNull();
  });
  it('the block: per handled key preventDefault and stopPropagation on keydown (SpeedCurves.tsx precedent); a commit once per keyup/pointerup; no aria-live on the status line, refusals only in the live region', () => {
    // No DOM here (the browser proof G11 drives the real keys): this reads the source for the three rules.
    const src = fs.readFileSync(new URL('./CurvesBlock.tsx', import.meta.url), 'utf8');
    const keydown = src.slice(src.indexOf('const onKeyDown'), src.indexOf('const onKeyUp'));
    expect(keydown).toMatch(/curveKeyAction\(/);
    expect(keydown).toMatch(/e\.preventDefault\(\)/);
    expect(keydown).toMatch(/e\.stopPropagation\(\)/);
    expect(src).toMatch(/onKeyUp=\{onKeyUp\}/);
    expect(src).toMatch(/onPointerUp=\{onPointerUp\}/);
    const status = src.slice(src.indexOf('GRADE_TESTIDS.status')).split('\n')[0]!;
    expect(status).not.toMatch(/aria-live|role="status"|role="alert"/);
    const live = src.match(/aria-live=/g) ?? [];
    expect(live).toHaveLength(1);
    expect(src.slice(src.indexOf('GRADE_TESTIDS.refusal') - 160, src.indexOf('GRADE_TESTIDS.refusal') + 160)).toMatch(/aria-live/);
  });
});
