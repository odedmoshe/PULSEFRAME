/** The behind strings (lead seed): both languages have the same keys, the shared lines come from i18n word for word, nothing forbidden, plural Hebrew. */
import { describe, expect, it } from 'vitest';
import { BEHIND_SENTENCES } from '@pulseframe/core';
import { behindStrings, type BehindStrings } from './behind.strings.ts';

const flat = (S: BehindStrings): string[] => Object.values(S).flatMap((v) => (typeof v === 'string' ? [v] : typeof v === 'function' ? [String((v as (...a: unknown[]) => string)(3))] : []));
const shape = (S: BehindStrings) => Object.fromEntries(Object.entries(S).map(([k, v]) => [k, typeof v]));
describe('behind strings (seed)', () => {
  it('he and en have the same keys, none empty', () => {
    expect(shape(behindStrings('en'))).toEqual(shape(behindStrings('he')));
    for (const lang of ['he', 'en'] as const) for (const s of flat(behindStrings(lang))) expect(s.trim().length, s).toBeGreaterThan(0);
  });
  it('the decided lines: the honesty line, the moves line (C5), the no-subject line (C16), the names', () => {
    const S = behindStrings('he');
    expect([S.edges, S.moves, S.noSubject]).toEqual([BEHIND_SENTENCES.edges.he, BEHIND_SENTENCES.moves.he, BEHIND_SENTENCES.noSubject.he]);
    expect([S.name, S.front, S.mark, S.pickerTitle, S.ellipse, S.rect, S.polygon]).toEqual(['מאחורי הדמות', 'החזירו לפני הדמות', 'סמנו את הדמות', 'סמנו את הדמות', 'אליפסה', 'מלבן', 'צורה בנקודות']);
    expect(S.pickerPolygon).toBe('לחצו נקודות סביב הדמות. Enter לסיום, Backspace מוחק את הנקודה האחרונה, Escape לביטול');
    expect(S.pointN(3)).toBe('נקודה 3');
  });
  it('nothing is called a detection, sharp, right or AI; the Hebrew is plural', () => {
    for (const lang of ['he', 'en'] as const) for (const s of flat(behindStrings(lang))) {
      expect(/\b(sharp|perfect|perfectly|correct|verified|AI|detects|detected)\b|מושלם|בינה מלאכותית|זיהינו/i.test(s), s).toBe(false);
      expect(/(^|\s)(בחר|בחרי|לחץ|לחצי|סמן|סמני|צייר|ציירי|פתח|פתחי|זהה)(\s|$)/.test(s), s).toBe(false);
    }
  });
});
