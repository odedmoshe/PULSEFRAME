/**
 * Button and step wording in Hebrew is a noun of action («מחיקה»), an infinitive («לבדוק שוב») or plural address («בוחרים»), never a
 * singular — and so gendered — imperative (house rule, CLAUDE.md product scope; visual audit 2026-12-02 found «שמור כפנינה», «הוסף בסוף»,
 * «מחק», «צור», «מדוד», «קבע כייחוס», «בדוק שוב», «הסר ניקוי», «נקה את הקול», «הצג», «הכנס במקום הסמן», «סרוק עכשיו», «עצור», «הוסף שדה»
 * across the pearls, footage search, shorts, colour match, AI tools, voice clean and field-menu surfaces). The command bar's own examples
 * of what a person may type («חתוך כאן») are input, not wording, and are not in these tables.
 */
import { describe, expect, it } from 'vitest';
import { dictionaries } from '@pulseframe/i18n';
import { SHORTS_STRINGS } from './shorts.strings.ts';
import { COLOUR_MATCH_STRINGS } from './colourMatch.strings.ts';
import { AI_STRINGS } from './aiTools.strings.ts';
import { VOICE_CLEAN_STRINGS } from './voiceClean.strings.ts';
import { FOOTAGE_LOCAL_STRINGS } from './search/search.strings.ts';
import { LIFE_STRINGS } from './lifeline/lifeline.strings.ts';
import { INTERRUPTED_STRINGS } from './interruptedWork.ts';
import { DATA_FOLDER_STRINGS } from './dataFolder.strings.ts';

const SINGULAR = /(^|[\s«(])(בחר|לחץ|הוסף|מחק|שמור|פתח|סגור|התחל|השתמש|ערבב|כסה|מדוד|גרור|הקלד|נסה|בטל|הסר|צור|בדוק|הפעל|עצור|הזן|העלה|חזור|הורד|שלח|הגדר|הצג|הכנס|נקה|סרוק|קבע|מצא)(?=[\s.,:;»)]|$)/;
const texts = (v: unknown, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v);
  else if (typeof v === 'function') { for (const args of [['x'], [1], [1, 1], ['x', 1, 'x']]) { try { const r = (v as (...a: unknown[]) => unknown)(...args); if (typeof r === 'string') { out.push(r); break; } } catch { /* other arguments */ } } }
  else if (Array.isArray(v)) v.forEach((x) => texts(x, out));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => texts(x, out));
  return out;
};

describe('no singular imperative in these surfaces (Hebrew)', () => {
  const tables: [string, unknown][] = [
    ['shorts', SHORTS_STRINGS.he], ['colour match', COLOUR_MATCH_STRINGS.he], ['AI tools', AI_STRINGS.he], ['voice clean', VOICE_CLEAN_STRINGS.he], ['footage search', FOOTAGE_LOCAL_STRINGS.he], ['life line', LIFE_STRINGS.he], ['interrupted work', INTERRUPTED_STRINGS.he], ['data folder', DATA_FOLDER_STRINGS.he],
    ['pearls and footage (i18n)', Object.fromEntries(Object.entries(dictionaries.he).filter(([k]) => /^(pearl|footage)\./.test(k)))],
  ];
  for (const [name, table] of tables) it(name, () => { for (const t of texts(table)) expect(t, `${name}: ${t}`).not.toMatch(SINGULAR); });
});
