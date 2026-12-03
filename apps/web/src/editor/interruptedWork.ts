/**
 * «עבודה שנקטעה» — the small list under «פעילות» in the project inspector (whole-system audit 2026-12-02, follow-up round, P1):
 * jobs the server ended `interrupted` after a restart, or that failed and say they can be started again, in words, with «שוב» /
 * "Again" where POST /jobs/:id/retry starts that type again (the row's `again`, decided per type on the server, jobsRecent.ts AGAIN).
 * Imports are left out: their own cards under the media library already show them with «שוב». Words kept here so the shared
 * dictionaries stay untouched. Hebrew in the plural, no gendered forms.
 */
import type { RecentJob } from '../api.ts';
import { jobErrorText } from './jobError.ts';

const he = {
  title: 'עבודה שנקטעה',
  /** the accessible name of the count on the «סקירה» tab: «עבודה שנקטעה: 2» */
  badge: (n: number) => `עבודה שנקטעה: ${n}`,
  again: 'שוב',
  dismiss: 'הסתרה',
  starting: 'מתחילים שוב…',
  started: 'התחילה שוב. אפשר לעקוב אחריה במקום שבו היא הופעלה.',
  notAgain: 'את זה אי אפשר להפעיל שוב מכאן. הפעילו אותה מחדש מהמקום שבו היא הופעלה.',
  againFailed: 'לא הצלחנו להפעיל אותה שוב מכאן. הפעילו אותה מחדש מהמקום שבו היא הופעלה.',
  type: {
    export: 'ייצוא', 'model-download': 'הורדת קובצי מודל', 'speech-model-download': 'הורדת מודל דיבור', 'generate.run': 'יצירה',
    'assistant.propose': 'בקשה מהעוזר', capability: 'כלי בינה מלאכותית', transcribe: 'תמלול', narration: 'קריינות', tracking: 'מעקב',
    'speech-engine-install': 'התקנת מנוע דיבור', 'search-index': 'אינדקס חיפוש', publish: 'פרסום', source_fetch: 'הורדה מקישור',
  } as Record<string, string>,
  other: 'עבודה',
} as const;
const en: { [K in keyof typeof he]: (typeof he)[K] extends string ? string : (typeof he)[K] extends (n: number) => string ? (n: number) => string : Record<string, string> } = {
  title: 'Interrupted work',
  badge: (n: number) => `Interrupted work: ${n}`,
  again: 'Again',
  dismiss: 'Hide',
  starting: 'Starting again…',
  started: 'Started again. You can follow it where it was first started.',
  notAgain: 'This cannot be started again from here. Start it again where it was first started.',
  againFailed: 'It could not be started again from here. Start it again where it was first started.',
  type: {
    export: 'Export', 'model-download': 'Model file download', 'speech-model-download': 'Speech model download', 'generate.run': 'Generation',
    'assistant.propose': 'Assistant request', capability: 'AI tool', transcribe: 'Transcription', narration: 'Narration', tracking: 'Tracking',
    'speech-engine-install': 'Speech engine install', 'search-index': 'Search index', publish: 'Publishing', source_fetch: 'Download from a link',
  },
  other: 'Job',
};
export const INTERRUPTED_STRINGS = { he, en } as const;

/** The rows the list shows: ended failed, interrupted or saying they can be retried, not yet retried, not hidden, not an import. */
export function interruptedWork(jobs: readonly RecentJob[], hidden: ReadonlySet<string> = new Set()): RecentJob[] {
  return jobs.filter((j) => j.status === 'failed' && j.type !== 'import' && !j.retriedBy && !hidden.has(j.id) && !j.error?.dismissed
    && (j.error?.code === 'interrupted' || j.error?.retryable === true));
}
/** Why «שוב» was refused, in the interface language: the error tables and refusal wording first; in Hebrew, never the server's English. */
export function againFailedText(lang: 'he' | 'en', e: { code?: string | null; message?: string | null }): string {
  const t = jobErrorText(lang, { code: e.code ?? null, message: e.message ?? '' });
  if (lang === 'he' && !/[\u0590-\u05FF]/.test(t)) return INTERRUPTED_STRINGS.he.againFailed;
  return t || INTERRUPTED_STRINGS[lang].againFailed;
}
/** One row in words: what it was, why it stopped. */
export function interruptedText(lang: 'he' | 'en', j: RecentJob): { what: string; why: string } {
  const s = INTERRUPTED_STRINGS[lang];
  return { what: s.type[j.type] ?? s.other, why: j.error ? jobErrorText(lang, j.error) : '' };
}

/**
 * How many rows the list shows now, for the inspector: the «סקירה» page (where the list sits under «פעילות») is offered whenever
 * something waits there, and a pro, motion or colour workspace offers it only then (inspector.model.ts pagesFor). Without this an
 * interrupted download stayed on a page no tab led to (found by the follow-up round's browser pass). The proposals badge is unchanged.
 */
let shown = 0;
const subs = new Set<() => void>();
export const interruptedCount = {
  get: (): number => shown,
  set(n: number): void { if (n !== shown) { shown = n; for (const f of subs) f(); } },
  subscribe(f: () => void): () => void { subs.add(f); return () => { subs.delete(f); }; },
};
/**
 * How many rows of interrupted or failed-retryable work the list holds now (not counting the answer to «שוב»): the count on the
 * «סקירה» tab, beside the proposals badge (audit polish #1, 2026-12-03), so the work is seen without opening the page.
 */
let rowsShown = 0;
const rowSubs = new Set<() => void>();
export const interruptedRows = {
  get: (): number => rowsShown,
  set(n: number): void { if (n !== rowsShown) { rowsShown = n; for (const f of rowSubs) f(); } },
  subscribe(f: () => void): () => void { rowSubs.add(f); return () => { rowSubs.delete(f); }; },
};
