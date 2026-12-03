/**
 * House wording rule (plural address, no gendered forms): «את/ה» named the person on the receipts and the presence list (journey
 * audit 2026-12-02, round 2). No Hebrew interface string writes a slashed gender form.
 */
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@pulseframe/i18n';
import { CHROME_STRINGS } from './chrome.strings.ts';

const SLASHED = /[א-ת]\/(ה|ת|ית|י)(?![א-ת])/;
const strings = (o: unknown): string[] => (typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : []);

describe('no slashed gender forms in Hebrew', () => {
  it('the shared dictionary and the chrome strings', () => {
    const hits = [...strings(dictionaries.he), ...strings(CHROME_STRINGS.he)].filter((s) => SLASHED.test(s));
    expect(hits).toEqual([]);
  });
  it('the person is «אתם» on the receipts and the presence list', () => {
    expect((dictionaries.he as Record<string, string>)['actor.user']).toBe('אתם');
    expect(CHROME_STRINGS.he.owner).toBe('אתם');
  });
});
