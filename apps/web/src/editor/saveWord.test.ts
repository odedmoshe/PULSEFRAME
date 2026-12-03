/** The top bar's save word (journey audit 2026-12-02, round 2): a tab whose session the restarted server forgot said «לא מחובר · השינויים ממתינים», though nothing waits; it now says the connection expired. */
import { describe, expect, it } from 'vitest';
import { CHROME_STRINGS } from './chrome.strings.ts';
import { saveWordOf } from './saveWord.ts';

describe('saveWordOf', () => {
  it('a lost session: «החיבור פג» / "Connection expired", never "changes are waiting"', () => {
    expect(saveWordOf(CHROME_STRINGS.he, 'save.offline', true)).toBe('החיבור פג');
    expect(saveWordOf(CHROME_STRINGS.en, 'save.offline', true)).toBe('Connection expired');
  });
  it('otherwise as before', () => {
    expect(saveWordOf(CHROME_STRINGS.he, 'save.offline', false)).toBe(CHROME_STRINGS.he.offline);
    expect(saveWordOf(CHROME_STRINGS.he, 'save.saved', false)).toBe(CHROME_STRINGS.he.saved);
    expect(saveWordOf(CHROME_STRINGS.he, 'save.conflict', false)).toBe(CHROME_STRINGS.he.conflict);
    expect(saveWordOf(CHROME_STRINGS.he, 'save.saving', false)).toBe(CHROME_STRINGS.he.saving);
  });
});
