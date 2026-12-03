/** The card's own words: he and en cover the same keys, every placeholder matches, Hebrew carries no gendered address, the one/other forms exist. */
import { describe, expect, it } from 'vitest';
import { SOUND_DESIGN_STRINGS_EN, SOUND_DESIGN_STRINGS_HE, fill, soundDesignStrings } from './sounddesign.strings.ts';

const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
describe('sounddesign strings', () => {
  it('he and en have the same keys and the same placeholders, none empty', () => {
    expect(Object.keys(SOUND_DESIGN_STRINGS_EN).sort()).toEqual(Object.keys(SOUND_DESIGN_STRINGS_HE).sort());
    for (const k of Object.keys(SOUND_DESIGN_STRINGS_HE) as (keyof typeof SOUND_DESIGN_STRINGS_HE)[]) {
      expect(SOUND_DESIGN_STRINGS_HE[k].length, k).toBeGreaterThan(0);
      expect(ph(SOUND_DESIGN_STRINGS_EN[k]), k).toEqual(ph(SOUND_DESIGN_STRINGS_HE[k]));
    }
  });
  it('counts have one and other forms', () => {
    for (const base of ['hidden', 'placed', 'skipped']) expect(Object.keys(SOUND_DESIGN_STRINGS_HE)).toEqual(expect.arrayContaining([`${base}One`, `${base}Many`]));
  });
  it('Hebrew uses the plural address: no singular imperative forms', () => {
    const text = Object.values(SOUND_DESIGN_STRINGS_HE).join('\n');
    for (const bad of ['לחץ', 'בחר', 'הקשב', 'סמן', 'נסה', 'פתח']) expect(new RegExp(`(^|[^\\u0590-\\u05FF])${bad}(?![\\u0590-\\u05FF])`).test(text), bad).toBe(false);
  });
  it('fills placeholders and leaves unknown ones', () => {
    expect(soundDesignStrings('en')('placedMany', { n: 3 })).toBe('3 sounds added');
    expect(fill('a {x} {y}', { x: 1 })).toBe('a 1 {y}');
  });
});
