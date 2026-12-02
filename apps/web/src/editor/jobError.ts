/**
 * The words of a failed job's error and whether it can be started again (journey audit 2026-12-02, round 3). Order: the i18n table by
 * code; the row's own error.he / error.en (server rows ended `interrupted` after a restart carry them, jobRecovery.ts); the refusal
 * wording of the message (translateRefusal); the message itself. POST /jobs/:id/retry starts again an export, an import or a model download (capability or speech; server jobsRecent.ts AGAIN).
 */
import { dictionaries, translateRefusal } from '@pulseframe/i18n';

export interface JobErrorLike { code?: string | null; message?: string | null; he?: string | null; en?: string | null; retryable?: boolean | null }
export function jobErrorText(lang: 'he' | 'en', e: JobErrorLike): string {
  const table = e.code ? (dictionaries[lang] as Record<string, string>)[`error.code.${e.code}`] : undefined;
  if (table) return table;
  const own = lang === 'he' ? e.he : e.en;
  if (own) return own;
  const msg = e.message ?? '';
  return translateRefusal(lang, msg) ?? msg;
}
const RETRYABLE_TYPES = new Set(['export', 'import', 'model-download', 'speech-model-download']);
export function jobCanRetry(j: { type: string; status: string; error?: JobErrorLike | null }): boolean {
  return j.status === 'failed' && RETRYABLE_TYPES.has(j.type) && j.error?.retryable === true;
}
