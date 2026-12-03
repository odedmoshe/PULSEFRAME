/**
 * The dialog's and the button's words (wave 8 pickup). W2 owns this file after the pre-pass. The words live in
 * packages/i18n/src/pickup.ts (`pickup.*`, Hebrew first) and the status words in core PICKUP_STATUS_WORDS; this reads them for the
 * interface language and fills the {placeholders}. A sentence the shared table lacks is reported to the lead, never invented here.
 */
import { PICKUP_STATUS_WORDS, pickupStatus, type PickupEventView } from '@pulseframe/core';
import { dictionaries, type Lang } from '@pulseframe/i18n';

export function pickupT(lang: Lang) {
  const d = dictionaries[lang] as Record<string, string>;
  return (key: string, vars: Record<string, string | number> = {}): string => (d[`pickup.${key}`] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}
/** The status line of a link: «ממתין לטלפון», «בשליחה…», «נשלח במלואו», «פג תוקף», «בוטל», … */
export function pickupStatusWord(lang: Lang, view: Pick<PickupEventView, 'state' | 'closeReason'>): string {
  return PICKUP_STATUS_WORDS[lang === 'he' ? 'he' : 'en'][pickupStatus(view)];
}
