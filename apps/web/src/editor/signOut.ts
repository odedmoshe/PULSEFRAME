import { CHROME_STRINGS } from './chrome.strings.ts';

/**
 * Sign this browser out (journey audit 2026-12-02, round 3): DELETE /api/v1/session, then reload; without the owner key in the address
 * the editor opens on «open the owner link». Returns null when it signed out, or the words of the failure (nothing reloads then).
 */
export async function signOut(io: { endSession(): Promise<unknown>; reload(): void }, lang: 'he' | 'en' = 'he'): Promise<string | null> {
  try { await io.endSession(); } catch { return CHROME_STRINGS[lang].signOutFailed; }
  io.reload();
  return null;
}
