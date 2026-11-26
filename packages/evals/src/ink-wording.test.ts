/**
 * Keeps the Hebrew wording of the «ציור חי» refusals (packages/i18n/src/ink.ts HE_INK) in step with the fixed English of core
 * inkContract.ts INK_REFUSALS: every sentence is worded in Hebrew, says what to do next, and every pattern is used; the strings
 * exist in both languages with the same keys; Hebrew uses the plural address; nothing calls a drawing good or checked.
 * Then every row is provoked once through the real op (applyTransaction, add_ink / edit_ink at cap + 1, ink-proof I3): its code,
 * its English sentence and next step, and its Hebrew are compared with the row's own.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, INK_REFUSALS, MAX_CLIP_POINTS, MAX_CLIP_STROKES, MAX_DOC_POINTS, MAX_STROKE_POINTS, OpError,
  type InkStrokeIn, type OpCall, type ProjectDocument,
} from '@pulseframe/core';
import { inkDocHolding, inkRefusalCases, inkStroke } from './ink-proof.core.ts';
import { HE_INK, INK_EN, INK_HE, INK_REFUSAL_PATTERNS, INK_UI_HE, translateRefusal } from '../../i18n/src/index.ts';

const SAMPLES: Record<keyof typeof INK_REFUSALS, string> = {
  lengths: INK_REFUSALS.lengths.message(2),
  time: INK_REFUSALS.time.message(0),
  gap: INK_REFUSALS.gap.message(1, 70_000),
  coord: INK_REFUSALS.coord.message(3, 40_000),
  span: INK_REFUSALS.span.message(40_000),
  long: INK_REFUSALS.long.message(4, 700_000),
  strokeTooLong: INK_REFUSALS.strokeTooLong.message(0, 2_001),
  tooManyStrokes: INK_REFUSALS.tooManyStrokes.message(201),
  tooLarge: INK_REFUSALS.tooLarge.message(MAX_CLIP_POINTS + 1),
  documentFull: INK_REFUSALS.documentFull.message(MAX_DOC_POINTS - 10, 50),
  notInk: INK_REFUSALS.notInk.message('clp_x'),
  nothing: INK_REFUSALS.nothing.message(),
};

describe('ink wording', () => {
  it('every refusal is worded in Hebrew with a next step, by its own pattern, and every pattern is used', () => {
    const used = new Set<RegExp>();
    for (const [k, msg] of Object.entries(SAMPLES)) {
      const he = translateRefusal('he', msg);
      expect(he, k).toBeTruthy();
      expect(/[א-ת]/.test(he!), k).toBe(true);
      expect(he!.includes('. '), `${k}: says what to do next`).toBe(true);
      const own = HE_INK.find(([re]) => re.test(msg));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(msg)!));
    }
    for (const k of Object.keys(INK_REFUSALS) as (keyof typeof INK_REFUSALS)[]) expect(INK_REFUSALS[k].hint.length, k).toBeGreaterThan(10);
    expect(INK_REFUSAL_PATTERNS.filter((re) => !used.has(re)).map(String)).toEqual([]);
  });
  it('the strings exist in both languages with the same keys; Hebrew addresses the owner in the plural', () => {
    expect(Object.keys(INK_EN).sort()).toEqual(Object.keys(INK_HE).sort());
    for (const v of Object.values(INK_EN)) expect(v.length).toBeGreaterThan(0);
    expect(INK_UI_HE.modeHint).toContain('ציירו');
    expect(INK_UI_HE.afterDone).toContain('לחצו');
    // singular imperatives the plural address replaces
    for (const v of Object.values(INK_HE)) expect(/(^|\s)(צייר|ציירי|לחץ|לחצי|בחר|בחרי|מחק|מחקי)(\s|[.,]|$)/.test(v), v).toBe(false);
  });
  it('no string calls a drawing good, safe or checked', () => {
    for (const v of Object.values(INK_EN)) for (const re of [/\bsafe\b/i, /\bverified\b/i, /\bgood\b/i, /\bperfect\b/i]) expect(re.test(v), v).toBe(false);
    expect(INK_UI_HE.notLooked).toBe('לא נבדק בעין');
  });
});

// ---------- every row through the real op (W1; ink-proof I3 at unit level; the calls are ink-proof.core.ts's) ----------
const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let seq = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `inkw${seq++}_`, actor: 'test' });
const project = () => createProject({ id: 'prj_inkw', name: 'w', width: 1920, height: 1080, frameRate: R });
const stroke = inkStroke;
const add = (strokes: InkStrokeIn[], start = f(0)): OpCall => ({ op: 'add_ink', args: { start, strokes } });
const refusal = (doc: ProjectDocument, ops: OpCall[]): OpError => { try { tx(doc, ops); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('accepted'); };
const holding = inkDocHolding;
const provoke = inkRefusalCases;
/**
 * Rows the op's own argument schema answers first (pre-pass defect, reported to the lead): AddInkArgsSchema caps `strokes` at
 * MAX_CLIP_STROKES and InkStrokeInSchema caps x, y, t at MAX_STROKE_POINTS, so zod refuses 201 strokes and a 2 001-point stroke
 * with a generic invalid_args before add_ink's apply can say which cap. These rows are expected to fail (it.fails) until the
 * schema leaves those two caps to the op; the test then passes and the marker must be removed.
 */
const SHADOWED = new Set<keyof typeof INK_REFUSALS>(['strokeTooLong', 'tooManyStrokes']);

describe('ink wording through the real op', () => {
  const cases = provoke();
  for (const key of Object.keys(INK_REFUSALS) as (keyof typeof INK_REFUSALS)[]) {
    (SHADOWED.has(key) ? it.fails : it)(`${key}: the op refuses with the row's code, English and next step, and its Hebrew`, () => {
      const { doc, ops, values } = cases[key];
      const e = refusal(doc, ops);
      const row = INK_REFUSALS[key] as { code: string; message: (...a: unknown[]) => string; hint: string };
      expect((e.details as { ink?: string }).ink).toBe(key);
      expect(e.code).toBe(row.code);
      expect(e.message).toBe(row.message(...values));
      expect(e.hint).toBe(row.hint);
      const he = translateRefusal('he', e.message);
      const own = HE_INK.find(([re]) => re.test(e.message))!;
      expect(he).toBe(own[1](own[0].exec(e.message)!));
    });
  }
  it('the cap inputs themselves are accepted: 2 000 points a stroke, 200 strokes, 8 000 points a drawing, the document at 24 000', () => {
    expect(() => tx(project(), [add([stroke(MAX_STROKE_POINTS)])])).not.toThrow();
    expect(() => tx(project(), [add(Array.from({ length: MAX_CLIP_STROKES }, () => stroke(1)))])).not.toThrow();
    expect(() => tx(project(), [add(Array.from({ length: 4 }, () => stroke(MAX_STROKE_POINTS)))])).not.toThrow();
    const full = holding(MAX_DOC_POINTS - 1);
    expect(() => tx(full, [add([stroke(1)], f(5000))])).not.toThrow();
  });
});
