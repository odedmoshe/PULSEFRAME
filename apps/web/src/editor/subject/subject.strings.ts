/**
 * The «עקבו אחרי הדמות» surfaces' strings (wave 8 subject). The words live in packages/i18n/src/subject.ts (`subject.*`; Hebrew first,
 * plural address); this reads them for the interface language and fills the {placeholders}. W3 owns this file.
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';

export function subjectT(lang: Lang) {
  const d = dictionaries[lang] as Record<string, string>;
  return (key: string, vars: Record<string, string | number> = {}): string => (d[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}
