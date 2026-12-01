/**
 * A failure in one line, in the interface language, with its next step: the one helper panels use instead of printing
 * `String(err)` or a raw server code. ApiFailure carries the server's code, sentence and hint (the shared Hebrew tables word them);
 * anything else (a network error, a thrown Error) goes through the same tables with only its message, and an unknown English sentence
 * is shown only after a Hebrew mark that says it is not translated.
 */
import type { Lang } from '@pulseframe/i18n';
import { ApiFailure } from '../api.ts';
import { refusalLine, refusalWords } from './commandBar/describe.ts';

export interface FailureLike { code?: string | null; message?: string | null; hint?: string | null }
export const sayFailure = (lang: Lang, e: FailureLike | unknown): string => {
  const f = e as FailureLike;
  return refusalLine(lang, refusalWords(lang, e instanceof ApiFailure ? { code: e.code, message: e.message, hint: e.hint ?? null } : { code: f?.code ?? null, message: f?.message ?? (e instanceof Error ? e.message : String(e)), hint: f?.hint ?? null }));
};
