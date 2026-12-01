/**
 * «למדו אותי פעם אחת» — the chip's and dialog's strings (wave 8 teach). LEAD seed of the pre-pass: the shared lines come from
 * packages/i18n/src/teach.ts (`teach.*`, Hebrew first, plural and ungendered: «החילו», «בחרו»); the counts and the few dialog-only
 * words are here. W3 owns this file after the pre-pass and may add keys (both languages; teach.strings.test.ts keeps them in step).
 * Nothing calls the result right or matched: a lesson repeats edits, and nobody has looked at the result. Numbers are plain digits
 * drawn in <bdi> by the components.
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';
import { DERIVE_LEFT_OUT, LESSON_PART_ORDER, NOT_LEARNED_WHY, WINDOW_STOPS, type LessonPartKind, type NotLearnedReason, type WindowStop } from '@pulseframe/core';

export interface TeachStrings {
  name: string; dialogTitle: string; close: string; cancel: string;
  chip(n: number): string; fromClip(name: string): string; targets: string; allOnTrack: string; apply(n: number): string;
  window: string; notLearned(n: number): string; rows: string; rowApplied(n: number): string; rowSkipped(part: string, why: string): string;
  lookNoPreview: string; lookNoAdapter: string; sameSteps: string; absolute: string; lightWarning: string; nothing: string; notBuilt: string; notInFormat: string;
  stale: string; proposal: string; noSound: string; done(n: number): string; speedApprox: string;
  loading: string; noTargets: string; pickClips: string; tooManyClips: string; windowNumbers(learned: number, read: number): string; rounded(part: string, frames: number): string; skippedBody(n: number): string; unreadable: string; stateName: Record<'applies' | 'partly' | 'skipped', string>; nothingTicked: string;
  part: Record<LessonPartKind, string>;
  why: Record<NotLearnedReason, string>;
  stop: Record<WindowStop, string>;
}
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
const OWN = {
  he: { close: 'סגירה', cancel: 'ביטול', notLearned: 'לא נלמד ({n})', rows: 'מה יקרה בכל קליפ', stale: 'הפרויקט השתנה — בדקו שוב', done: 'הוחלו עריכות על {n} קליפים',
    loading: 'קוראים את העריכות האחרונות בקליפ…', noTargets: 'אין קליפים אחרים ברצף', pickClips: 'סמנו קליפים להחלה', tooManyClips: 'אפשר עד 200 קליפים בבת אחת; הרשימה מציגה את 200 הראשונים',
    windowNumbers: '{a} עריכות נלמדו מתוך {b} שנקראו', rounded: '{part}: הזמן עוגל ל־{n} פריימים שלמים', skippedBody: '{n} שלבים דולגו, הפירוט בחלון', unreadable: 'אי אפשר לקרוא את העריכות של הקליפ הזה עכשיו',
    applies: 'יוחל', partly: 'חלקית', skipped: 'ידולג', nothingTicked: 'סמנו לפחות שלב אחד וקליפ אחד',
    speedApprox: 'כמה שינויי מהירות נלמדו כשינוי אחד, האחרון. בקצב 29.97 פריימים לשנייה האורך עשוי לצאת שונה בפריים אחד מזה שבקליפ המקור' },
  en: { close: 'Close', cancel: 'Cancel', notLearned: 'Not learned ({n})', rows: 'What happens in each clip', stale: 'The project changed — check again', done: 'Edits applied to {n} clips',
    loading: 'Reading the latest edits of this clip…', noTargets: 'No other clips in the sequence', pickClips: 'Tick the clips to apply to', tooManyClips: 'Up to 200 clips at once; the list shows the first 200',
    windowNumbers: '{a} edits learned out of {b} read', rounded: '{part}: the time was rounded to {n} whole frames', skippedBody: '{n} steps were skipped, see the dialog for each', unreadable: 'The edits of this clip cannot be read right now',
    applies: 'Will apply', partly: 'Partly', skipped: 'Will skip', nothingTicked: 'Tick at least one step and one clip',
    speedApprox: 'Several speed changes were learned as one, the last. At 29.97 fps the length can come out one frame different from the source clip\'s' },
} as const;

export function teachStrings(lang: Lang): TeachStrings {
  const d = dictionaries[lang] as Record<string, string>;
  const t = (k: string) => d[`teach.${k}`] ?? k;
  const o = OWN[lang];
  return {
    name: t('name'), dialogTitle: t('dialogTitle'), close: o.close, cancel: o.cancel,
    chip: (n) => (n === 1 ? t('chipOne') : fill(t('chipMany'), { n })), fromClip: (name) => fill(t('fromClip'), { name }), targets: t('targets'), allOnTrack: t('allOnTrack'),
    apply: (n) => (n === 1 ? t('applyOne') : fill(t('applyMany'), { n })),
    window: t('window'), notLearned: (n) => fill(o.notLearned, { n }), rows: o.rows, rowApplied: (n) => fill(t('rowApplied'), { n }), rowSkipped: (part, why) => fill(t('rowSkipped'), { part, why }),
    lookNoPreview: t('lookNoPreview'), lookNoAdapter: t('lookNoAdapter'), sameSteps: t('sameStepsNotSameLook'), absolute: t('absolute'), lightWarning: t('lightWarning'),
    nothing: t('nothing'), notBuilt: t('notBuilt'), notInFormat: t('notInFormat'), stale: o.stale, proposal: t('proposal'), noSound: t('skip.no_sound'), done: (n) => fill(o.done, { n }), speedApprox: o.speedApprox,
    loading: o.loading, noTargets: o.noTargets, pickClips: o.pickClips, tooManyClips: o.tooManyClips, windowNumbers: (a, b) => fill(o.windowNumbers, { a, b }), rounded: (part, n) => fill(o.rounded, { part, n }), skippedBody: (n) => fill(o.skippedBody, { n }), unreadable: o.unreadable,
    stateName: { applies: o.applies, partly: o.partly, skipped: o.skipped }, nothingTicked: o.nothingTicked,
    part: Object.fromEntries(LESSON_PART_ORDER.map((k) => [k, t(`part.${k}`)])) as Record<LessonPartKind, string>,
    why: Object.fromEntries([...NOT_LEARNED_WHY, ...DERIVE_LEFT_OUT].map((k) => [k, t(`why.${k}`)])) as Record<NotLearnedReason, string>,
    stop: Object.fromEntries(WINDOW_STOPS.map((k) => [k, t(`stop.${k}`)])) as Record<WindowStop, string>,
  };
}
