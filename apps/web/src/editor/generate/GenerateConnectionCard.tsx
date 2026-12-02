/**
 * Settings › «חיבורים» › «יצירה» (wave 8 generate). BUILDER W3 owns this file. Mounted by the pre-pass in sources/ConnectionsSection.tsx;
 * renders NOTHING until W3 builds it (GENERATE_UI_BUILT false: no dead button). What W3 builds (generate-w3.md): the Gemini card (state,
 * key field for the owner's session — PUT/DELETE /api/v1/generate/gemini/credentials —, «משתמש במפתח של הסוכן» when keySource is
 * 'agent', «מה נשלח», the terms lines verbatim or «לבדיקה: …», «השירות לא נוסה כאן עדיין»), and the «יצירה» limits card (per request,
 * monthly with «בלי מגבלה חודשית», this month's spent / held, «שחרור הסכום המוחזק» per held row through generateApi.releaseHeld).
 */
import type { ReactElement } from 'react';

/** True once W3 has built the interface of «יצירה» (the tab, the card, the Inspector entry). */
export const GENERATE_UI_BUILT: boolean = false;

export function GenerateConnectionCard(): ReactElement | null {
  if (!GENERATE_UI_BUILT) return null;
  return null;
}
