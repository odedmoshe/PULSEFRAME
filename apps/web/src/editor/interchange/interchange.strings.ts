/**
 * Words of the two interchange dialogs (wave 8 interchange, W3). Every owner-facing line of the feature lives in packages/i18n/src/interchange.ts
 * (`interchange.*`, `interchange.note.<code>`); this file reads them and adds only LAYOUT strings (labels of groups, busy words, counts), he and en.
 * Hebrew addresses the owner in the plural, no gendered forms. Nothing here calls a file good, safe or checked: nobody has opened one of our files
 * in another editor. File names, times and rates are data, drawn by the components in <bdi dir="ltr">.
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';
import type { IxNoteCode } from '@pulseframe/core';

const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
const OWN = {
  he: {
    close: 'סגירה', formatGroup: 'תבנית הקובץ', sequenceNone: 'אין רצף לייצוא', variantNone: 'בלי (הרצף כמו שהוא)', preparing: 'מכינים את הקובץ…', downloaded: 'הקובץ ירד: {name}',
    noNotes: 'לא נרשמו הערות לקובץ הזה', foldedShow: 'להציג {n} שורות', foldedHide: 'להסתיר', times: '× {n}', at: 'במקום: {t}',
    captionsNote: 'לרצף הזה יש כתוביות; הקובץ הנפרד נכתב כמו בייצוא הרגיל', captionsFailed: 'לא הצלחנו להכין את הכתוביות',
    pickFile: 'בחירת קובץ', fileChosen: 'הקובץ שנבחר', reading: 'קוראים את הקובץ…', planning: 'בודקים מה בקובץ…', importing: 'מייבאים…',
    notOtio: 'רק קובצי ‎.otio‎ נקראים. ייצאו את ציר הזמן שוב מהתוכנה השנייה כ־OTIO', tooBig: 'הקובץ גדול מדי לקריאה בדפדפן',
    mediaTitle: 'קבצי מדיה בציר הזמן', mediaNone: 'אין בציר הזמן הזה קבצי מדיה', pickFor: 'קובץ מהפרויקט בשביל {name}', noProjectFiles: 'אין עדיין קבצים בפרויקט: הוסיפו אותם דרך ייבוא המדיה',
    mediaWhere: 'קובץ בפרויקט', stale: 'הפרויקט השתנה מאז הבדיקה, לכן בדקנו שוב. עברו על הרשימה ולחצו שוב על הייבוא', notesTitle: 'מה לא עובר או מתקרב',
    markers: '{n} סימנים', clips: 'קליפים', tracks: 'מסלולים', skippedTitle: 'לא הונחו', placed: 'הונחו {n} קליפים', missingMarked: '{n} קליפים סומנו כחסרים',
    skippedLine: '{n} קליפים לא הונחו', maxShift: 'עד {k} פריימים', again: 'בודקים שוב…', openedNew: 'נפתח הרצף החדש',
  },
  en: {
    close: 'Close', formatGroup: 'File format', sequenceNone: 'No sequence to export', variantNone: 'None (the sequence as it is)', preparing: 'Preparing the file…', downloaded: 'Downloaded: {name}',
    noNotes: 'No notes were recorded for this file', foldedShow: 'Show {n} lines', foldedHide: 'Hide', times: '× {n}', at: 'at: {t}',
    captionsNote: 'This sequence has captions; the separate file is written as in the ordinary export', captionsFailed: 'The captions could not be prepared',
    pickFile: 'Choose a file', fileChosen: 'The chosen file', reading: 'Reading the file…', planning: 'Checking what is in the file…', importing: 'Importing…',
    notOtio: 'Only .otio files are read. Export the timeline again from the other editor as OTIO', tooBig: 'The file is too large to read in the browser',
    mediaTitle: 'Media files in the timeline', mediaNone: 'This timeline has no media files', pickFor: 'A project file for {name}', noProjectFiles: 'The project has no files yet: add them through the media import',
    mediaWhere: 'Project file', stale: 'The project changed since the check, so it was checked again. Look the list over and press import again', notesTitle: 'What does not carry or only comes close',
    markers: '{n} markers', clips: 'clips', tracks: 'tracks', skippedTitle: 'Not placed', placed: '{n} clips placed', missingMarked: '{n} clips marked as missing',
    skippedLine: '{n} clips were not placed', maxShift: 'up to {k} frames', again: 'Checking again…', openedNew: 'The new sequence is open',
  },
} as const;

export interface InterchangeStrings {
  lang: Lang;
  menuExport: string; menuImport: string; exportTitle: string; importTitle: string;
  card(f: 'otio' | 'xmeml'): string; notTried: string; notTriedImport: string; relinkThere: string; sequence: string; variant: string; whatCarries: string;
  download: string; downloadCaptions: string; jump: string; level(l: 'approximated' | 'dropped' | 'info'): string; note(code: IxNoteCode | string): string;
  chooseFile: string; dropHere: string; summary(n: number, t: number, rate: string): string; rateDiffers(file: string, project: string, k: number): string;
  found(found: number, total: number): string; byHash: string; byName: string; byOwner: string; missing: string; durationOff(k: number): string; chooseAsset: string; leaveMissing: string;
  addViaLibrary: string; checkAgain: string; importAsNew: string; imported(name: string): string; notBuilt: string;
  own(k: keyof (typeof OWN)['he'], vars?: Record<string, string | number>): string;
  mainName: string;
}

export function interchangeStrings(lang: Lang): InterchangeStrings {
  const d = dictionaries[lang] as Record<string, string>;
  const t = (k: string) => d[`interchange.${k}`] ?? k;
  const o = OWN[lang] as Record<string, string>;
  return {
    lang,
    menuExport: t('menu.export'), menuImport: t('menu.import'), exportTitle: t('export.title'), importTitle: t('import.title'),
    card: (f) => t(`card.${f}`), notTried: t('notTried'), notTriedImport: t('notTriedImport'), relinkThere: t('relinkThere'), sequence: t('sequence'), variant: t('variant'), whatCarries: t('whatCarries'),
    download: t('download'), downloadCaptions: t('downloadCaptions'), jump: t('jump'), level: (l) => t(`level.${l}`), note: (code) => d[`interchange.note.${code}`] ?? String(code),
    chooseFile: t('chooseFile'), dropHere: t('dropHere'),
    summary: (n, tr, rate) => (n === 1 || tr === 1
      // one clip or one track reads as one, not «1 clips» / «1 קליפים» (visual audit 2026-12-02); other counts keep the dictionary's sentence
      ? `${lang === 'he' ? (n === 1 ? 'קליפ אחד' : `${n} קליפים`) : `${n} clip${n === 1 ? '' : 's'}`}${lang === 'he' ? (tr === 1 ? ' במסלול אחד' : ` ב־${tr} מסלולים`) : ` on ${tr} track${tr === 1 ? '' : 's'}`} · ${rate}`
      : fill(t('summary'), { n, t: tr, rate })), rateDiffers: (file, project, k) => fill(t('rateDiffers'), { file, project, k }),
    found: (found, total) => fill(t('found'), { found, total }), byHash: t('byHash'), byName: t('byName'), byOwner: t('byOwner'), missing: t('missing'), durationOff: (k) => fill(t('durationOff'), { k }),
    chooseAsset: t('chooseAsset'), leaveMissing: t('leaveMissing'), addViaLibrary: t('addViaLibrary'), checkAgain: t('checkAgain'), importAsNew: t('importAsNew'),
    imported: (name) => fill(t('imported'), { name }), notBuilt: t('notBuilt'),
    own: (k, vars = {}) => fill(o[k] ?? String(k), vars),
    mainName: d['sequence.main'] ?? 'Main',
  };
}
