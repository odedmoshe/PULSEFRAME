/**
 * The words of «ציור חי» in the editor (wave 8 ink). W3 owns this file after the pre-pass. The words live in packages/i18n/src/ink.ts
 * (`ink.*`, Hebrew first); this reads them for the interface language and fills {placeholders}. A sentence the shared table does not
 * have goes in EXTRA (Hebrew first, both languages, plural address) for the lead to move into i18n.
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';

export const EXTRA = {
  he: {
    overlay: 'משטח ציור על התמונה',
    saving: 'שומרים את הציור…',
    notSaved: 'הציור לא נשמר: {why}. הקווים נשארו על המסך. אפשר להמשיך לצייר או ללחוץ סיום שוב',
    notShown: 'הקו האחרון נשמר בציור אבל לא מוצג כרגע בתצוגה המקדימה: {why}. הוא על המסך עד הסיום',
    nothingDrawn: 'עוד לא צוירו קווים',
    leftEmpty: 'יצאתם ממצב ציור. לא נשמר דבר',
    discarded: 'הציור בוטל. לא נשמר דבר',
    colourFor: 'צבע הקו',
  },
  en: {
    overlay: 'Drawing surface over the picture',
    saving: 'Saving the drawing…',
    notSaved: 'The drawing was not saved: {why}. The strokes are still on the screen. Keep drawing or press Done again',
    notShown: 'The last stroke is in the drawing but is not shown in the preview right now: {why}. It stays on screen until you finish',
    nothingDrawn: 'No strokes drawn yet',
    leftEmpty: 'You left drawing mode. Nothing was saved',
    discarded: 'The drawing was discarded. Nothing was saved',
    colourFor: 'Stroke colour',
  },
} as const satisfies Record<'he' | 'en', Record<string, string>>;

export function inkT(lang: Lang) {
  const d = dictionaries[lang] as Record<string, string>;
  const extra = EXTRA[lang === 'he' ? 'he' : 'en'] as Record<string, string>;
  return (key: string, vars: Record<string, string | number> = {}): string => (d[`ink.${key}`] ?? extra[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}
