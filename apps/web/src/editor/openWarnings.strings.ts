/** Words of the open-mode warnings list in Settings › access. Hebrew in the plural, no gendered forms. */
const he = {
  title: 'מה נעשה במצב פתוח', intro: 'במצב פתוח העבודה ממשיכה גם במקומות שהמצב המוגן היה עוצר. כאן רואים מה קרה, מי עשה ומתי. אין כאן אישור לתת.',
  empty: 'עוד לא נרשמה אזהרה. כשיהיו, הן יופיעו כאן.', clear: 'ניקוי', cleared: 'הרשימה נוקתה', count: (n: number) => (n === 1 ? 'אזהרה אחת' : `${n} אזהרות`),
  standing: 'בתוקף עכשיו', owner: 'הבעלים', agent: 'העוזר', done: 'מה נעשה', by: 'מי', when: 'מתי', list: 'אזהרות שנרשמו',
  what: { capability: 'הרצת כלי', speech_model_download: 'הורדת מודל דיבור', export: 'ייצוא', 'model-download': 'הורדת מודל' } as Record<string, string>,
};
const en: typeof he = {
  title: 'What open mode did', intro: 'In open mode work carries on where guarded mode would have stopped. Here is what happened, who did it and when. There is nothing to approve.',
  empty: 'No warning has been recorded yet. When there is one, it shows here.', clear: 'Clear', cleared: 'The list was cleared', count: (n: number) => (n === 1 ? '1 warning' : `${n} warnings`),
  standing: 'In effect now', owner: 'The owner', agent: 'The assistant', done: 'What was done', by: 'By', when: 'When', list: 'Recorded warnings',
  what: { capability: 'Ran a tool', speech_model_download: 'Downloaded a speech model', export: 'Export', 'model-download': 'Downloaded a model' },
};
export const OPEN_WARNING_STRINGS = { he, en };

export interface OpenWarningEntry { jobId: string; projectId: string; type: string; capabilityId: string | null; actor: string; at: string; warning: { code: string; he?: string; en?: string } }
/** Entries newer than the moment the owner pressed «נקה» (kept in this browser; the log on the server is not touched). */
export const visibleEntries = (entries: OpenWarningEntry[], clearedAt: string | null): OpenWarningEntry[] => (clearedAt ? entries.filter((e) => e.at > clearedAt) : entries);
export const actorWords = (lang: 'he' | 'en', actor: string): string | null => (actor === 'user:local' ? OPEN_WARNING_STRINGS[lang].owner : actor.startsWith('agent:') ? OPEN_WARNING_STRINGS[lang].agent : null);
export const whatWords = (lang: 'he' | 'en', e: OpenWarningEntry): string | null => OPEN_WARNING_STRINGS[lang].what[e.type] ?? null;
