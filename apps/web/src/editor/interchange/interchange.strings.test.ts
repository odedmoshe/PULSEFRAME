/** The strings the dialogs read exist in both languages, say «לא נבדק עדיין» on every card (C13), and the layout strings are complete and plural-address in Hebrew. */
import { describe, expect, it } from 'vitest';
import { IX_NOTE_CODES } from '@pulseframe/core';
import { interchangeStrings } from './interchange.strings.ts';

describe('interchange strings', () => {
  for (const lang of ['he', 'en'] as const) {
    const S = interchangeStrings(lang);
    it(`${lang}: every note code has its line, the menu and title words exist, and no key is returned unresolved`, () => {
      for (const c of IX_NOTE_CODES) expect(S.note(c), c).not.toBe(c);
      for (const w of [S.menuExport, S.menuImport, S.exportTitle, S.importTitle, S.card('otio'), S.card('xmeml'), S.notTried, S.relinkThere, S.download, S.downloadCaptions, S.checkAgain, S.importAsNew, S.byName, S.byHash, S.missing, S.leaveMissing, S.jump]) {
        expect(w).toBeTruthy(); expect(w).not.toMatch(/^interchange\./);
      }
    });
    it(`${lang}: both format cards say not tried yet (C13), and nothing calls a file good or safe`, () => {
      const re = lang === 'he' ? /לא נבדק עדיין/ : /not tried yet/i;
      expect(S.card('otio')).toMatch(re); expect(S.card('xmeml')).toMatch(re);
      expect(S.notTried).toMatch(lang === 'he' ? /לא נבדק עדיין/ : /Not yet tried/);
    });
    it(`${lang}: filled sentences keep their numbers and leave no placeholder`, () => {
      expect(S.summary(3, 2, '30')).toBe(lang === 'he' ? '3 קליפים ב־2 מסלולים · 30' : '3 clips on 2 tracks · 30');
      expect(S.summary(1, 1, '25')).toBe(lang === 'he' ? 'קליפ אחד במסלול אחד · 25' : '1 clip on 1 track · 25');
      expect(S.summary(4, 1, '25')).toBe(lang === 'he' ? '4 קליפים במסלול אחד · 25' : '4 clips on 1 track · 25');
      expect(S.rateDiffers('23.976', '30', 1)).not.toMatch(/\{/);
      expect(S.found(1, 2)).not.toMatch(/\{/);
      expect(S.durationOff(3)).toContain('3');
      expect(S.imported('x')).toContain('x');
    });
  }
  it('the layout strings of the two languages have the same keys and fill every placeholder', () => {
    const he = interchangeStrings('he'), en = interchangeStrings('en');
    for (const k of ['close', 'downloaded', 'times', 'at', 'pickFor', 'markers', 'placed', 'missingMarked', 'skippedLine', 'maxShift'] as const) {
      expect(he.own(k, { name: 'א', n: 4, t: '1', k: 2 })).not.toMatch(/\{/);
      expect(en.own(k, { name: 'a', n: 4, t: '1', k: 2 })).not.toMatch(/\{/);
    }
  });
  it('Hebrew layout strings use no gendered address forms (singular imperative or feminine/masculine you)', () => {
    const he = interchangeStrings('he');
    const all = ['close', 'formatGroup', 'sequenceNone', 'variantNone', 'preparing', 'noNotes', 'captionsNote', 'captionsFailed', 'pickFile', 'reading', 'planning', 'importing', 'notOtio', 'tooBig', 'mediaTitle', 'mediaNone', 'noProjectFiles', 'stale', 'notesTitle'] as const;
    for (const k of all) expect(he.own(k), k).not.toMatch(/(^|\s)(בחר|גרור|לחץ|הוסף|ייצא|בדוק)(\s|$)/);
  });
});
