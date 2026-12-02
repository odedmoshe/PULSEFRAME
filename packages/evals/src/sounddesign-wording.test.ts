/**
 * Keeps the Hebrew of «הצעות סאונד» (packages/i18n/src/soundDesign.ts HE_SOUND_DESIGN) in step with the fixed English of core
 * SOUND_DESIGN_REFUSALS (the op) and SOUND_DESIGN_API (the routes): every sentence is worded in Hebrew with a next step, and every
 * pattern of the table is used. Also: the shared strings exist in both languages with the same keys, counts have one/other forms, and
 * nothing calls a suggestion fitting or good (verify C12). Pre-pass: the op refusals other than notBuilt are worded from the table's
 * own sentences; W1 adds the provoked versions once the body is built (todo below).
 */
import { describe, expect, it } from 'vitest';
import { SOUND_DESIGN_API, SOUND_DESIGN_REFUSALS } from '@pulseframe/core';
import { dictionaries, HE_SOUND_DESIGN, SOUND_DESIGN_EN, SOUND_DESIGN_HE, SOUND_DESIGN_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const HEBREW = /[֐-׿]/;
const opSentences = [
  SOUND_DESIGN_REFUSALS.notBuilt.message(), SOUND_DESIGN_REFUSALS.notBuiltin.message('sfx.boom'), SOUND_DESIGN_REFUSALS.assetMissing.message('sfx.pop'),
  SOUND_DESIGN_REFUSALS.tooLoud.message('title:clp_a'), SOUND_DESIGN_REFUSALS.duplicateKey.message('title:clp_a'), SOUND_DESIGN_REFUSALS.served.message('title:clp_a'),
  SOUND_DESIGN_REFUSALS.trackNotOurs.message('trk_a'), SOUND_DESIGN_REFUSALS.runNotOurs.message('rrn_a'), SOUND_DESIGN_REFUSALS.anchorMissing.message('clp_a'),
];
const apiSentences = [
  SOUND_DESIGN_API.notBuilt.message(), SOUND_DESIGN_API.ownerRequired.message(), SOUND_DESIGN_API.proposeOnly.message(), SOUND_DESIGN_API.staleRevision.message(3, 5),
  SOUND_DESIGN_API.unknownSuggestion.message('title:clp_a'), SOUND_DESIGN_API.notAlternative.message('title:clp_a', 'sfx.riser'), SOUND_DESIGN_API.notHeard.message('Thud'),
  SOUND_DESIGN_API.markedBad.message('Thud'), SOUND_DESIGN_API.nothingChosen.message(),
];

describe('sounddesign refusals in Hebrew', () => {
  it('every op and route sentence is worded in Hebrew by its own pattern; every pattern is used', () => {
    const used = new Set<number>();
    for (const en of [...opSentences, ...apiSentences]) {
      const i = SOUND_DESIGN_REFUSAL_PATTERNS.findIndex((re) => re.test(en));
      expect(i, en).toBeGreaterThanOrEqual(0);
      used.add(i);
      const he = translateRefusal('he', en) ?? '';
      expect(HEBREW.test(he), `${en} → ${he}`).toBe(true);
      expect(he, en).toBe(HE_SOUND_DESIGN[i]![1](HE_SOUND_DESIGN[i]![0].exec(en)!)); // no earlier table catches it first
    }
    expect(used.size).toBe(SOUND_DESIGN_REFUSAL_PATTERNS.length);
    expect(opSentences.length + apiSentences.length).toBe(Object.keys(SOUND_DESIGN_REFUSALS).length + Object.keys(SOUND_DESIGN_API).length);
  });
  it('a route refusal a guarded-mode agent can get names no booth answer', () => {
    for (const en of [SOUND_DESIGN_API.ownerRequired.message(), SOUND_DESIGN_API.proposeOnly.message()]) {
      expect(en).not.toMatch(/booth|heard|marked/i);
      expect(translateRefusal('he', en)).not.toMatch(/תא הבדיקה|„טוב“/);
    }
  });
  it.todo('W1: each op refusal provoked through apply_sound_suggestions is worded by the same pattern');
});

describe('sounddesign strings', () => {
  it('he and en have the same keys, all in the dictionaries; counts have one/other forms; nothing says fitting or good about a suggestion', () => {
    expect(Object.keys(SOUND_DESIGN_EN).sort()).toEqual(Object.keys(SOUND_DESIGN_HE).sort());
    for (const lang of ['he', 'en'] as const) for (const k of Object.keys(SOUND_DESIGN_HE)) expect((dictionaries[lang] as Record<string, string>)[k], `${lang} ${k}`).toBeTruthy();
    for (const [one, many] of [['sounddesign.foundOne', 'sounddesign.foundMany'], ['sounddesign.droppedOne', 'sounddesign.droppedMany']] as const) {
      expect(SOUND_DESIGN_HE[one]).not.toContain('{n}');
      expect(SOUND_DESIGN_HE[many]).toContain('{n}');
    }
    for (const v of Object.values(SOUND_DESIGN_HE)) expect(v).not.toMatch(/מתאים|מושלם/);
    for (const v of Object.values(SOUND_DESIGN_EN)) expect(v).not.toMatch(/\bfits?\b|\bperfect\b/i);
    expect(SOUND_DESIGN_HE['sounddesign.notHeardInFilm']).toBe('ההצעות האלה עוד לא נשמעו בתוך הסרט — הקשיבו במקום לפני הקבלה');
  });
});
