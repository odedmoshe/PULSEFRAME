/**
 * The words of «מיומנויות» as the interface reads them (wave 8 skills, W3): one lookup of `skills.*` (packages/i18n/src/skills.ts, Hebrew
 * first, plural address) with {holes} filled. Nothing calls a run right or matched; a name is drawn in <bdi> by the components, and
 * where only a string fits (a toast) it is wrapped in Unicode isolates (isolate()).
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';

type D = Record<string, string>;
export const fill = (s: string, vars: Record<string, string | number>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
/** First Strong Isolate … Pop Directional Isolate: the string form of <bdi>, for a toast title that is plain text. */
export const isolate = (text: string): string => `⁨${text}⁩`;
/** `skills.<key>` in the language, holes filled; a missing key answers the key itself (a test catches it). */
export function sk(lang: Lang, key: string, vars: Record<string, string | number> = {}): string {
  const d = dictionaries[lang] as D;
  return fill(d[`skills.${key}`] ?? key, vars);
}
