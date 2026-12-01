/**
 * The wording of «לטלפון ב־QR» (wave 8 pickup pre-pass; packages/i18n/src/pickup.ts, core PICKUP_STATUS_WORDS; pickup-verify.md
 * C1, C8, C10): every string in Hebrew and English with the same keys; every server refusal worded in Hebrew with a next step and
 * every pattern used; the verifier's sentences verbatim on both screens; WHOLE-WORD checks: no singular imperative, no word that
 * promises what the server cannot know («בהורדה», «ירד», «נשמר בטלפון»), nothing calls the transfer safe or private.
 * Builders add their own page-only strings to TEXTS at integration (the lead), never weakening a check to pass.
 */
import { describe, expect, it } from 'vitest';
import { PICKUP_API_ERROR_CODES, PICKUP_NOT_SENDABLE_REASONS, PICKUP_STATUS_WORDS } from '@pulseframe/core';
import { PICKUP_SERVER_REFUSALS, PICKUP_WIRE_ERROR_CODES } from '../../../apps/server/src/pickupContracts.ts';
import { dictionaries, PICKUP_EN, PICKUP_HE, PICKUP_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const heb = /[֐-׿]/;
const heWord = (w: string) => new RegExp(`(^|[^\\u0590-\\u05FF])${w}([^\\u0590-\\u05FF]|$)`);
const enWord = (w: string) => new RegExp(`\\b${w}\\b`, 'i');
/** «שמור» is left out on purpose: «הקובץ כבר לא שמור» is the adjective "stored" (the verifier's own words), a homograph of the imperative. */
const GENDERED_HE = ['לחץ', 'לחצי', 'בחר', 'בחרי', 'סרוק', 'סרקי', 'פתח', 'פתחי', 'סגור', 'סגרי', 'נסה', 'נסי', 'בדוק', 'בדקי', 'שמרי', 'בטל', 'בטלי', 'חבר', 'חברי', 'הגדר', 'הגדירי', 'אשר', 'אשרי', 'הורד', 'הורידי', 'תלחץ', 'תבחר', 'תסרוק'];
const PROMISE_HE = ['בהורדה', 'ירד', 'הורד', 'נשמר בטלפון', 'בטוח', 'בטוחה', 'פרטי לגמרי', 'מוצפן לגמרי'];
const PROMISE_EN = ['downloaded', 'safe', 'secure connection', 'kept private', 'end-to-end'];
const sample = (k: keyof typeof PICKUP_SERVER_REFUSALS) => {
  const m = PICKUP_SERVER_REFUSALS[k].message as (...a: unknown[]) => string;
  return k === 'notSendable' ? m('browser_route') : k === 'listenFailed' ? m(8789) : m();
};
const TEXTS = (): string[] => [...Object.values(PICKUP_HE), ...Object.values(PICKUP_EN), ...Object.values(PICKUP_STATUS_WORDS.he), ...Object.values(PICKUP_STATUS_WORDS.en),
  ...Object.values(PICKUP_SERVER_REFUSALS).map((r) => r.hint), ...(Object.keys(PICKUP_SERVER_REFUSALS) as (keyof typeof PICKUP_SERVER_REFUSALS)[]).flatMap((k) => [sample(k), translateRefusal('he', sample(k)) ?? ''])];

describe('pickup strings', () => {
  it('Hebrew first, English for the same keys, both served by the dictionaries', () => {
    expect(Object.keys(PICKUP_EN).sort()).toEqual(Object.keys(PICKUP_HE).sort());
    for (const k of Object.keys(PICKUP_HE) as (keyof typeof PICKUP_HE)[]) {
      expect({ k, he: heb.test(PICKUP_HE[k]) }).toEqual({ k, he: true });
      expect(PICKUP_EN[k].length, k).toBeGreaterThan(0);
      expect(dictionaries.he[k]).toBe(PICKUP_HE[k]);
      expect(dictionaries.en[k]).toBe(PICKUP_EN[k]);
    }
  });
  it('every editor code has a headline, every not-sendable reason a sentence, every door code the page\'s words', () => {
    const he = PICKUP_HE as Record<string, string>;
    for (const c of PICKUP_API_ERROR_CODES) expect(he[`error.code.${c}`], c).toBeTruthy();
    for (const r of PICKUP_NOT_SENDABLE_REASONS) expect(he[`pickup.problem.${r}`], r).toBeTruthy();
    for (const c of PICKUP_WIRE_ERROR_CODES) expect(he[`pickup.page.error.${c}`], c).toBeTruthy();
  });
  it('the verifier\'s sentences, verbatim, on both screens (C8, C10)', () => {
    const notEncrypted = 'החיבור ברשת הביתית אינו מוצפן: מי שמחובר לאותה רשת יכול להעתיק את הקובץ בזמן שהוא עובר.';
    expect(PICKUP_HE['pickup.notEncrypted']).toBe(notEncrypted);
    expect(PICKUP_HE['pickup.page.notEncrypted']).toBe(notEncrypted);
    expect(PICKUP_HE['pickup.homeOnly']).toBe('להשתמש רק ברשת הביתית שלכם, לא ברשת ציבורית, של עבודה או של אורחים.');
    expect(PICKUP_HE['pickup.problem.pickup_listen_failed']).toMatch(/^תוכנה אחרת משתמשת בפתח \{port\}/);
    expect(PICKUP_STATUS_WORDS.he.locked).toMatch(/^נסגר אחרי כמה ניסיונות עם קוד שגוי\. אם זה לא הייתם אתם, ייתכן שמישהו אחר ברשת ניסה\./);
    expect(PICKUP_HE['pickup.disclosureBody']).not.toMatch(/יכול לראות|שלושה מכשירים|עד שהקוד נסגר/);
    expect(PICKUP_HE['pickup.disclosureBody']).toMatch(/לטלפון אחד/);
  });
  it('every refusal is worded in Hebrew with its next step, and every pattern is used', () => {
    const used = new Set<number>();
    for (const k of Object.keys(PICKUP_SERVER_REFUSALS) as (keyof typeof PICKUP_SERVER_REFUSALS)[]) {
      const msg = sample(k);
      const i = PICKUP_REFUSAL_PATTERNS.findIndex((re) => re.test(msg));
      expect({ k, matched: i >= 0 }).toEqual({ k, matched: true });
      used.add(i);
      const he = translateRefusal('he', msg) ?? '';
      expect({ k, hebrew: heb.test(he), nextStep: /\.\s*\S/.test(he), ownPattern: PICKUP_REFUSAL_PATTERNS[i]!.test(msg) }).toEqual({ k, hebrew: true, nextStep: true, ownPattern: true });
      expect(PICKUP_SERVER_REFUSALS[k].hint.length, k).toBeGreaterThan(10);
    }
    expect(used.size).toBe(PICKUP_REFUSAL_PATTERNS.length);
  });
  it('no singular imperative and no promise the server cannot keep, whole words, in either language', () => {
    for (const s of TEXTS()) {
      for (const w of GENDERED_HE) expect({ s, w, hit: heWord(w).test(s) }).toEqual({ s, w, hit: false });
      for (const w of PROMISE_HE) expect({ s, w, hit: heWord(w).test(s) }).toEqual({ s, w, hit: false });
      for (const w of PROMISE_EN) expect({ s, w, hit: enWord(w).test(s) }).toEqual({ s, w, hit: false });
    }
  });
  it('no string names a PIN, a second or third device, viewing in the browser or a size hint (cut, decisions.md)', () => {
    for (const s of TEXTS()) expect({ s, cut: /PIN|קוד בן 6|מכשיר 2|מכשיר 3|שלושה מכשירים|פתיחה לצפייה|Open to watch|וואטסאפ|WhatsApp/i.test(s) }).toEqual({ s, cut: false });
  });
});
