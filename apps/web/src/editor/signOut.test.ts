/**
 * «התנתקות מהדפדפן הזה» in Settings (journey audit 2026-12-02, round 3): DELETE /api/v1/session ends this browser's durable session
 * and clears its cookie; the page then reloads without the owner key and shows «open the owner link». A failure is said, nothing reloads.
 */
import { describe, expect, it } from 'vitest';
import { CHROME_STRINGS } from './chrome.strings.ts';
import { signOut } from './signOut.ts';

describe('signOut', () => {
  it('ends the session, then reloads the page', async () => {
    const calls: string[] = [];
    const r = await signOut({ endSession: async () => { calls.push('end'); }, reload: () => { calls.push('reload'); } });
    expect(calls).toEqual(['end', 'reload']);
    expect(r).toBeNull();
  });
  it('a failure is returned as words and nothing reloads', async () => {
    const calls: string[] = [];
    const r = await signOut({ endSession: async () => { throw new Error('offline'); }, reload: () => { calls.push('reload'); } }, 'he');
    expect(calls).toEqual([]);
    expect(r).toBe(CHROME_STRINGS.he.signOutFailed);
  });
  it('the words in both languages say what follows', () => {
    expect(CHROME_STRINGS.he.signOut).toBe('התנתקות מהדפדפן הזה');
    expect(CHROME_STRINGS.he.signOutWhy).toMatch(/קישור העורך/);
    expect(CHROME_STRINGS.en.signOutWhy).toMatch(/editor link/);
  });
});

import { dictionaries } from '@pulseframe/i18n';
describe('the «session lost» sentence (sessions are durable now: it appears only after key rotation, expiry or a restore)', () => {
  it('names those three causes, not a restart', () => {
    const he = (dictionaries.he as Record<string, string>)['session.lost'], en = (dictionaries.en as Record<string, string>)['session.lost'];
    expect(he).not.toMatch(/הופעל מחדש/);
    expect(he).toMatch(/המפתח של העורך הוחלף/);
    expect(he).toMatch(/גיבוי/);
    expect(en).toMatch(/key was changed/);
    expect(en).not.toMatch(/restarted/);
  });
});
