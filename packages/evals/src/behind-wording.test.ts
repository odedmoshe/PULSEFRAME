/**
 * Keeps the Hebrew of «מאחורי הדמות» (packages/i18n/src/behind.ts) in step with core subject.ts: every refusal of BEHIND_REFUSALS is
 * worded in Hebrew with a next step and no pattern is unused; both operations have an `op.*` name in both languages; the shared
 * sentences are the decided ones word for word (plan §1, verifier C5, C16); every preflight row has a title and a line; nothing is
 * called a detection, sharp, right or AI; the Hebrew is plural. The refusals themselves are provoked in core behindSubjectContracts.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { BEHIND_OPS, BEHIND_PREFLIGHT_CODES, BEHIND_REFUSALS, BEHIND_SENTENCES, MAX_SUBJECT_POINTS, MIN_SUBJECT_SIZE } from '@pulseframe/core';
import { BEHIND_EN, BEHIND_HE, BEHIND_REFUSAL_PATTERNS, dictionaries, translateRefusal } from '../../i18n/src/index.ts';

const values: Partial<Record<keyof typeof BEHIND_REFUSALS, unknown[]>> = { polygonPoints: [3, MAX_SUBJECT_POINTS], tooSmall: [MIN_SUBJECT_SIZE] };
const all = Object.entries(BEHIND_REFUSALS).map(([k, r]) => (r.message as (...a: unknown[]) => string)(...(values[k as keyof typeof BEHIND_REFUSALS] ?? [])));

describe('«מאחורי הדמות» in Hebrew', () => {
  it('every refusal is worded, in Hebrew, with a next step; every pattern is used', () => {
    for (const en of all) {
      const he = translateRefusal('he', en);
      expect({ en, worded: !!he }).toEqual({ en, worded: true });
      expect({ en, hebrew: /[֐-׿]/.test(he!) }).toEqual({ en, hebrew: true });
      expect({ en, nextStep: /[.:;—]/.test(he!) }).toEqual({ en, nextStep: true });
    }
    expect(BEHIND_REFUSAL_PATTERNS.filter((re) => !all.some((en) => re.test(en))).map(String)).toEqual([]);
  });
  it('the ops, the sentences and the preflight rows exist in both languages and in the dictionaries; same keys', () => {
    expect(Object.keys(BEHIND_EN).sort()).toEqual(Object.keys(BEHIND_HE).sort());
    for (const k of Object.keys(BEHIND_HE)) {
      expect((dictionaries.he as Record<string, string>)[k]).toBe((BEHIND_HE as Record<string, string>)[k]);
      expect((dictionaries.en as Record<string, string>)[k]).toBe((BEHIND_EN as Record<string, string>)[k]);
    }
    for (const op of BEHIND_OPS) expect((BEHIND_HE as Record<string, string>)[`op.${op}`]).toBeTruthy();
    for (const code of BEHIND_PREFLIGHT_CODES) for (const k of [`behind.preflight.${code}`, `behind.preflight.${code}.line`]) expect((BEHIND_HE as Record<string, string>)[k], k).toBeTruthy();
    expect(BEHIND_HE['behind.edges']).toBe(BEHIND_SENTENCES.edges.he);
    expect(BEHIND_HE['behind.moves']).toBe(BEHIND_SENTENCES.moves.he);
    expect(BEHIND_HE['behind.noSubject']).toBe(BEHIND_SENTENCES.noSubject.he);
    expect(BEHIND_EN['behind.edges']).toBe(BEHIND_SENTENCES.edges.en);
    expect(BEHIND_HE['behind.edges']).toBe('הקצוות הם הצורה שציירתם, לא זיהוי של הדמות');
    expect(BEHIND_HE['behind.mark']).toBe('סמנו את הדמות');
  });
  it('nothing is called sharp, right, verified or AI; no detection is claimed; the Hebrew is plural', () => {
    const texts = [...Object.values(BEHIND_HE), ...Object.values(BEHIND_EN), ...all.map((en) => translateRefusal('he', en)!)];
    for (const s of texts) {
      expect({ s, forbidden: /\b(sharp|perfect|perfectly|correct|verified|AI|detects|detected)\b|מושלם|מאומת|בינה מלאכותית|זיהינו/i.test(s) }).toEqual({ s, forbidden: false });
      expect({ s, gendered: /(^|\s)(בחר|בחרי|לחץ|לחצי|סמן|סמני|צייר|ציירי|פתח|פתחי|הסר|הסירי|זהה)(\s|$|\.)/.test(s) }).toEqual({ s, gendered: false });
    }
  });
});
