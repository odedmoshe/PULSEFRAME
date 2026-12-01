/**
 * The curve graph's editing rules (wave 8 grade; grade-plan §3.7 with grade-verify C11), pure, for CurvesBlock.tsx (W2 builds both).
 * Keyboard on a focused point (handled on keydown with preventDefault + stopPropagation per handled key, as SpeedCurves.tsx does, so
 * arrows and Delete never reach the editor): ↑/↓ output ±1 (Shift ±8); ←/→ input ±1 (Shift ±8), physically along the input axis
 * (the graph is LTR in both languages), clamped to the neighbours ±GRADE_CURVE_MIN_GAP; end points move vertically only; Enter adds a
 * point half-way to the next one (the previous one for the last point) ON the current curve (y = table[x], so the picture does not
 * change until it moves), refused under GRADE_CURVE_ADD_MIN_GAP or at GRADE_CURVE_MAX_POINTS; Delete/Backspace removes an interior
 * point (focus to its left neighbour), refused on an end point; Escape during a drag cancels it. Pointer: drag a point with the same
 * clamps (no reordering, no dropping a point by dragging it off). NO double-click to add a point (cut). Every result is a valid curve.
 */
import { GRADE_CURVE_GRID, GRADE_CURVE_MAX_POINTS, GRADE_CURVE_MIN_GAP, type GradeCurve } from '@pulseframe/core';

export const GRADE_CURVE_KEY_STEP = 1;
export const GRADE_CURVE_SHIFT_STEP = 8;
/** Enter adds a point only between two points at least this far apart (so both new gaps are ≥ GRADE_CURVE_MIN_GAP). */
export const GRADE_CURVE_ADD_MIN_GAP = 8;
/** A point's transparent hit circle, in graph pixels (WCAG 2.5.8: 24 px across; the visible dot keeps SpeedCurves' r = 6). */
export const GRADE_CURVE_HIT_RADIUS = 12;

export type CurveEditRefusal = 'endPoint' | 'noRoom' | 'full';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The curve with point `index` moved by (dx, dy) code values, clamped as above. Never reorders; an unknown index gives the curve. */
export function movePoint(curve: GradeCurve, index: number, dx: number, dy: number): GradeCurve {
  const p = curve[index];
  if (!p) return curve;
  const last = curve.length - 1;
  const lo = index === 0 ? 0 : curve[index - 1]![0] + GRADE_CURVE_MIN_GAP;
  const hi = index === last ? GRADE_CURVE_GRID : curve[index + 1]![0] - GRADE_CURVE_MIN_GAP;
  const x = index === 0 || index === last ? p[0] : clamp(Math.round(p[0] + dx), lo, hi);
  const y = clamp(Math.round(p[1] + dy), 0, GRADE_CURVE_GRID);
  return curve.map((q, k) => (k === index ? [x, y] : q)) as GradeCurve;
}
/** Enter on point `index`: the new curve and the new point's index, or why not. `table` is core gradeCurveTable(curve). */
export function addPointAfter(curve: GradeCurve, index: number, table: Uint8Array): { curve: GradeCurve; index: number } | { refused: CurveEditRefusal } {
  if (curve.length >= GRADE_CURVE_MAX_POINTS) return { refused: 'full' };
  const last = curve.length - 1;
  const a = index >= last ? curve[last - 1] : curve[index];
  const b = index >= last ? curve[last] : curve[index + 1];
  if (!a || !b || b[0] - a[0] < GRADE_CURVE_ADD_MIN_GAP) return { refused: 'noRoom' };
  const x = a[0] + Math.floor((b[0] - a[0]) / 2);
  const at = curve.indexOf(b);
  const next = [...curve.slice(0, at), [x, table[x]!], ...curve.slice(at)] as GradeCurve;
  return { curve: next, index: at };
}
/** Delete on point `index`: the new curve and the index that takes focus, or why not. */
export function deletePoint(curve: GradeCurve, index: number): { curve: GradeCurve; focus: number } | { refused: CurveEditRefusal } {
  if (index <= 0 || index >= curve.length - 1) return { refused: 'endPoint' };
  return { curve: curve.filter((_, k) => k !== index) as GradeCurve, focus: index - 1 };
}

/** What a key does on a focused point (the graph is LTR in both languages, so ←/→ are always along the input axis); null: not ours. */
export type CurveKeyAction = { kind: 'move'; dx: number; dy: number } | { kind: 'add' } | { kind: 'delete' };
export function curveKeyAction(key: string, shift: boolean): CurveKeyAction | null {
  const step = shift ? GRADE_CURVE_SHIFT_STEP : GRADE_CURVE_KEY_STEP;
  switch (key) {
    case 'ArrowUp': return { kind: 'move', dx: 0, dy: step };
    case 'ArrowDown': return { kind: 'move', dx: 0, dy: -step };
    case 'ArrowLeft': return { kind: 'move', dx: -step, dy: 0 };
    case 'ArrowRight': return { kind: 'move', dx: step, dy: 0 };
    case 'Enter': return { kind: 'add' };
    case 'Delete': case 'Backspace': return { kind: 'delete' };
    default: return null;
  }
}
