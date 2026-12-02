/**
 * Keeps the Hebrew of «עקבו אחרי הדמות» (packages/i18n/src/subject.ts HE_SUBJECT) in step with the fixed English of core
 * subjectContract.ts SUBJECT_REFUSALS and SUBJECT_ROUTE_REFUSALS: every sentence has its own pattern, says what to do next (a plural
 * imperative), every pattern is used; the strings have the same keys in he and en, plural Hebrew, nothing called good or checked.
 * W1 owns this file after the pre-pass (provoke pictureOnly, cap and speedRefused through the real ops once built).
 */
import { describe, expect, it } from 'vitest';
import { FORMAT_REFRAME_WARNINGS, MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, SUBJECT_REFUSALS, SUBJECT_ROUTE_REFUSALS } from '@pulseframe/core';
import { HE_SUBJECT, SUBJECT_EN, SUBJECT_HE, translateRefusal } from '../../i18n/src/index.ts';

const SAMPLES: Record<string, { msg: string; hint: string }> = {
  notBuilt: { msg: SUBJECT_REFUSALS.notBuilt.message(), hint: SUBJECT_REFUSALS.notBuilt.hint },
  pictureOnly: { msg: SUBJECT_REFUSALS.pictureOnly.message(), hint: SUBJECT_REFUSALS.pictureOnly.hint },
  cap: { msg: SUBJECT_REFUSALS.cap.message(24_012, MAX_FORMAT_KEYS_TOTAL), hint: SUBJECT_REFUSALS.cap.hint },
  speedRefused: { msg: SUBJECT_REFUSALS.speedRefused.message(), hint: SUBJECT_REFUSALS.speedRefused.hint },
  'route.notBuilt': { msg: SUBJECT_ROUTE_REFUSALS.notBuilt.message(), hint: SUBJECT_ROUTE_REFUSALS.notBuilt.hint },
  'route.planTooLarge': { msg: SUBJECT_ROUTE_REFUSALS.planTooLarge.message(312, MAX_FORMAT_PLAN_OPS), hint: SUBJECT_ROUTE_REFUSALS.planTooLarge.hint },
  'route.badSubject': { msg: SUBJECT_ROUTE_REFUSALS.badSubject.message('ast_1'), hint: SUBJECT_ROUTE_REFUSALS.badSubject.hint },
};
const IMPERATIVE = /(בחרו|בטלו|קבעו|שנו|עקבו|החזירו|הגדילו|לחצו)/;

describe('subject wording', () => {
  it('every refusal is worded in Hebrew with a next step by its own pattern, and every pattern is used (route.cap shares the op\'s sentence)', () => {
    const used = new Set<RegExp>();
    for (const [k, { msg, hint }] of Object.entries(SAMPLES)) {
      const he = translateRefusal('he', msg);
      expect(he && /[א-ת]/.test(he), k).toBe(true);
      expect(IMPERATIVE.test(he!), `${k}: says what to do next`).toBe(true);
      const own = HE_SUBJECT.find(([re]) => re.test(msg));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(msg)!));
      expect(hint.length, k).toBeGreaterThan(10);
    }
    expect(SUBJECT_ROUTE_REFUSALS.cap.message(1, 2)).toBe(SUBJECT_REFUSALS.cap.message(1, 2));
    expect(translateRefusal('he', SAMPLES.cap!.msg)).toContain('24012');
    expect(HE_SUBJECT.filter(([re]) => !used.has(re)).map(([re]) => String(re))).toEqual([]);
  });
  it('he and en have the same keys, none empty, the placeholders match; every plan warning has words', () => {
    expect(Object.keys(SUBJECT_EN).sort()).toEqual(Object.keys(SUBJECT_HE).sort());
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(SUBJECT_HE) as (keyof typeof SUBJECT_HE)[]) {
      expect(SUBJECT_HE[k].trim().length, k).toBeGreaterThan(0);
      expect(holes(SUBJECT_EN[k]), k).toEqual(holes(SUBJECT_HE[k]));
    }
    for (const w of FORMAT_REFRAME_WARNINGS) expect(Object.hasOwn(SUBJECT_HE, `subject.warn.${w}`), w).toBe(true);
    expect(SUBJECT_HE['subject.follow']).toBe('עקבו אחרי הדמות');
    expect(SUBJECT_HE['subject.unseen']).toBe('המסגור חושב אוטומטית — עוד לא נבדק בעיניים');
  });
  it('nothing is called good, right, sharp, safe or verified; the Hebrew is plural; no face or model wording in version 1', () => {
    for (const s of [...Object.values(SUBJECT_HE), ...Object.values(SUBJECT_EN)]) {
      expect(/\b(safe|perfect|verified|good|sharp|AI|face|faces)\b|בטוח|מושלם|מדויק|בינה מלאכותית|פנים לבד/i.test(s), s).toBe(false);
      expect(/(^|\s)(בחר|בחרי|לחץ|לחצי|עקוב|עקבי|בטל|בטלי|מחק|מחקי)(\s|$)/.test(s), s).toBe(false);
    }
  });
});
