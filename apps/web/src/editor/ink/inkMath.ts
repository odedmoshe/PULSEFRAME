/**
 * Pure arithmetic of the drawing mode (wave 8 ink, W3): pointer positions to INK_UNIT, one stroke's capture, the pen-up step
 * (simplify, split, place in time) and the add_ink call of a session. No DOM: tested in inkMath.test.ts.
 */
import { applyTransaction, INK_COORD_MAX, INK_GAP_CAP_MS, INK_UNIT, INK_WIDTHS, MAX_POINT_GAP_MS, MAX_RAW_STROKE_POINTS, MAX_STROKE_POINTS, simplifyInkStroke, type InkBrush, type InkPlay, type InkPoints, type InkStrokeIn, type OpCall, type ProjectDocument } from '@pulseframe/core';
import type { RationalTime } from '@pulseframe/time';

export interface Rect { left: number; top: number; width: number; height: number }
const clampUnits = (v: number) => Math.max(-INK_COORD_MAX, Math.min(INK_COORD_MAX, v));
/** A pointer position in INK_UNIT (1/10 000 of the frame HEIGHT) from the frame centre, x to the right, y downwards: rounded ONCE here. */
export function toUnits(clientX: number, clientY: number, r: Rect): { x: number; y: number } {
  const h = r.height > 0 ? r.height : 1;
  return { x: clampUnits(Math.round(((clientX - (r.left + r.width / 2)) / h) * INK_UNIT)), y: clampUnits(Math.round(((clientY - (r.top + r.height / 2)) / h) * INK_UNIT)) };
}
/** Units back to a position inside a box (for drawing the wet stroke). */
export const fromUnits = (x: number, y: number, w: number, h: number) => ({ x: w / 2 + (x / INK_UNIT) * h, y: h / 2 + (y / INK_UNIT) * h });

export const widthOf = (brush: InkBrush, step: 0 | 1 | 2): number => INK_WIDTHS[brush][step];

/** One stroke while the pen is down. t = round(timeStamp − first timeStamp) of THIS stroke (never accumulated), kept from going back. */
export class StrokeCapture {
  private readonly p: InkPoints = { x: [], y: [], t: [] };
  private t0 = 0;
  /** timeStamp of the last point */
  lastStamp = 0;
  constructor(readonly continues = false) {}
  get count() { return this.p.x.length; }
  /** timeStamp of the first point */
  get firstStamp() { return this.t0; }
  get points(): InkPoints { return { x: [...this.p.x], y: [...this.p.y], t: [...this.p.t] }; }
  /** Adds a point; false when the raw cap (MAX_RAW_STROKE_POINTS) is reached: the caller ends this stroke and continues in a new one. */
  add(x: number, y: number, stamp: number): boolean {
    if (this.count >= MAX_RAW_STROKE_POINTS) return false;
    if (this.count === 0) this.t0 = stamp;
    const prev = this.count ? this.p.t[this.count - 1]! : 0;
    const t = Math.max(prev, Math.min(prev + MAX_POINT_GAP_MS, Math.round(stamp - this.t0)));
    this.p.x.push(x); this.p.y.push(y); this.p.t.push(t);
    this.lastStamp = stamp;
    return true;
  }
}

/** Where the session ended: the next stroke starts after it. */
export interface SessionEnd { at: number; lastT: number; stamp: number }
export const sessionEnd = (s: InkStrokeIn[], stamp: number): SessionEnd | null => { const l = s[s.length - 1]; return l ? { at: l.at, lastT: l.t[l.t.length - 1]!, stamp } : null; };


export interface Style { brush: InkBrush; color: string; width: number }
/**
 * The pen-up step: simplify once (core simplifyInkStroke), split a stroke over MAX_STROKE_POINTS into pieces that share their joining point, and place the
 * first piece in time: at = the previous stroke's at + its last t + the pause between the two, the pause capped at INK_GAP_CAP_MS (a
 * running sum of integers). A continuation (the raw cap reached with the pen still down) has no pause.
 */
export function finishStroke(raw: InkPoints, style: Style, prev: SessionEnd | null, firstStamp: number, continues = false): { strokes: InkStrokeIn[]; split: boolean } | null {
  if (raw.x.length === 0) return null;
  const p = simplifyInkStroke(raw); // core's, once per stroke at pen-up (inkSimplify.ts); add_ink never simplifies
  const gap = continues || !prev ? 0 : Math.max(0, Math.min(INK_GAP_CAP_MS, Math.round(firstStamp - prev.stamp)));
  const at0 = prev ? prev.at + prev.lastT + gap : 0;
  const n = p.x.length, out: InkStrokeIn[] = [];
  for (let s = 0; s < n || out.length === 0; ) {
    const e = Math.min(n, s + MAX_STROKE_POINTS), base = p.t[s]!;
    out.push({ ...style, color: style.color.toUpperCase(), at: at0 + base, x: p.x.slice(s, e), y: p.y.slice(s, e), t: p.t.slice(s, e).map((t) => t - base) });
    if (e >= n) break;
    s = e - 1; // the next piece starts on this one's last point
  }
  return { strokes: out, split: out.length > 1 };
}

/** The add_ink call of a session: one transaction, one undo. */
export function addInkCall(strokes: InkStrokeIn[], start: RationalTime, play: InkPlay): OpCall {
  return { op: 'add_ink', args: { start, strokes, play } };
}

/**
 * The session GHOST (ink-verify C2): the session's strokes applied to a copy of the document as add_ink with play 'all', so the stage
 * shows the whole drawing after each pen-up (never the first frame of a draw-on). Never stored. Throws the op's refusal.
 */
export function ghostDocument(doc: ProjectDocument, strokes: InkStrokeIn[], start: RationalTime): ProjectDocument {
  return applyTransaction(doc, [addInkCall(strokes, start, 'all')], { idSeed: 'ink_', actor: 'ink-preview' }).doc;
}
/** «סיום»: exactly ONE commit, of add_ink with play 'drawn' (one transaction, one undo). */
export function commitSession<R>(commit: (ops: OpCall[], label: string) => R, strokes: InkStrokeIn[], start: RationalTime): R {
  return commit([addInkCall(strokes, start, 'drawn')], 'Add drawing');
}
