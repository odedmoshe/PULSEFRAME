/**
 * Interface wording in Hebrew (house rule, CLAUDE.md product scope): buttons, hints and steps are nouns of action («מחיקה»), infinitives
 * («לבדוק שוב») or plural address («בוחרים», «בחרו»), never a singular, and so gendered, imperative («מחק», «בחר», «שמור»). Round 2 V7 of
 * the visual audit generalises the first round's per-surface test to every *.strings.ts of the web app and every table of
 * @pulseframe/i18n. ALLOWED is the reviewed list of texts where such a word is not addressed to the person (a quote of what they may type,
 * a noun that looks like an imperative).
 */
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@pulseframe/i18n';
import * as i18n from '@pulseframe/i18n';
// tables that live outside a *.strings.ts file
import { INTERRUPTED_STRINGS } from './editor/interruptedWork.ts';

const SINGULAR = /(^|[\s«("'״׳:;,.!?-])(בחר|בחרי|לחץ|לחצי|הוסף|הוסיפי|מחק|מחקי|שמור|שמרי|פתח|סגור|התחל|השתמש|ערבב|כסה|מדוד|גרור|הקלד|נסה|נסי|בטל|הסר|צור|בדוק|הפעל|הזן|העלה|חזור|הורד|שלח|הגדר|הצג|הכנס|נקה|סרוק|קבע|חכה|חכי|ייבא|העתק|התעלם|הדבק|גלול|ערוך|הזז|לחצ)(?=[\s.,:;»)"'!?]|$)/;
/** Words that are imperatives only at the start of a label (elsewhere: «כשהסרטון עצור», «לא מצא», «הוספת סמן», «קול חתוך»). */
const AT_START = /(^|«)(עצור|מצא|סמן|חתוך)(?=[\s»]|$)/;
/** Reviewed: texts where the word is not an instruction to the person. Each entry: a fragment of the text and why. */
const ALLOWED: [RegExp, string][] = [
  [/^סמן$/, 'the noun «סמן» (a marker) on its own, a column label'],
  [/«חתוך כאן»|«הוסף כותרת/, 'command-bar examples: what a person may type, quoted (the parser accepts it)'],
  [/^שמור במטמון|מפתח שמור|סכום שמור|לקוח Google שמור|במצב שמור|לא שמור במחשב|אין מפתח שמור|אין סקריפט שמור|מקטע שמור|העיצוב שמור/, 'שמור as an adjective (kept), not «save»'],
  [/מקור מדוד|סנכרון מדוד/, 'מדוד as an adjective (measured)'],
  [/לא הורד|ההורדה|הורד ב־|הקובץ הורד/, 'הורד as a past or passive verb (was downloaded)'],
  [/הדף שלח|המודל שלח|הטלפון הזה שלח/, 'שלח in the past tense with a subject'],
];

const texts = (v: unknown, out: string[], depth = 0): void => {
  if (depth > 6 || v === null || v === undefined) return;
  if (typeof v === 'string') { if (/[֐-׿]/.test(v)) out.push(v); return; }
  if (typeof v === 'function') { for (const args of [[], ['x'], [1], [1, 1], ['x', 1], ['x', 'x', 'x'], [{}]]) { try { const r = (v as (...a: unknown[]) => unknown)(...args); if (typeof r === 'string') { texts(r, out, depth + 1); return; } } catch { /* other arguments */ } } return; }
  if (Array.isArray(v)) { for (const x of v) texts(x, out, depth + 1); return; }
  if (typeof v === 'object') for (const [k, x] of Object.entries(v as Record<string, unknown>)) { if (k === 'en') continue; texts(x, out, depth + 1); }
};
const offending = (list: string[]) => list.filter((t) => (SINGULAR.test(t) || AT_START.test(t)) && !ALLOWED.some(([re]) => re.test(t)));

describe('Hebrew interface wording has no singular imperative', () => {
  it('the i18n tables', () => {
    const out: string[] = [];
    texts(dictionaries.he, out);
    for (const [name, v] of Object.entries(i18n)) if (/(_HE|He|HE_\w+)$/.test(name)) texts(v, out);
    expect(offending(out)).toEqual([]);
  });
  it('every *.strings.ts of the web app', () => {
    const mods = (import.meta as unknown as { glob: (p: string, o: { eager: true }) => Record<string, Record<string, unknown>> }).glob('./**/*.strings.ts', { eager: true });
    expect(Object.keys(mods).length).toBeGreaterThan(40);
    const bad: string[] = [];
    for (const [file, mod] of Object.entries(mods)) { const out: string[] = []; texts(mod, out); for (const t of offending(out)) bad.push(`${file}: ${t.slice(0, 140)}`); }
    for (const [name, table] of [['interruptedWork.ts', INTERRUPTED_STRINGS.he]] as const) { const out: string[] = []; texts(table, out); for (const t of offending(out)) bad.push(`${name}: ${t.slice(0, 140)}`); }
    expect(bad).toEqual([]);
  });
  it('the allow-list stays small and says why', () => { expect(ALLOWED.length).toBeLessThanOrEqual(8); for (const [, why] of ALLOWED) expect(why.length).toBeGreaterThan(10); });
});
