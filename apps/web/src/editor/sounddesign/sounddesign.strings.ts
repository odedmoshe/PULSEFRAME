/**
 * The card's own words (wave 8 sounddesign, builder W3), beyond the shared `sounddesign.*` lines of the i18n dictionary. Hebrew first,
 * addressing the owner in the plural and without gendered forms; English beside it with the same keys (sounddesign.strings.test.ts keeps
 * the two in step). Nothing here says a sound fits, is good or was heard by anyone: a row says what the sound is and where it goes, and
 * «הושמע» is only what this machine was served (the booth's `played` hash), never how it sounds.
 * Counts have one/other forms (`…One` / `…Many`); `{n}`, `{name}`, `{why}` and `{time}` are filled by `fill`.
 */
import type { Lang } from '@pulseframe/i18n';

export const SOUND_DESIGN_STRINGS_HE = {
  loading: 'טוענים את ההצעות…',
  retry: 'נסו שוב',
  // the ten sounds
  stripHelp: 'לחצו ▶ כדי לשמוע צליל, ואז סמנו „טוב“ או „לא טוב“. הסימון נשמר במחשב הזה, בתא הבדיקה',
  tileOk: 'סומן „טוב“ במחשב הזה',
  tileBad: 'סומן „לא טוב“ — לא יוצע',
  tileUnheard: 'עוד לא סומן',
  tilePlay: 'הקשיבו: {name}',
  tileAnswerFirst: 'קודם הקשיבו לצליל, ואז סמנו',
  tileNoBooth: 'אי אפשר לסמן את הצליל: תא הבדיקה לא זמין',
  tileSaved: 'הסימון של „{name}“ נשמר',
  tileSaveFailed: 'הסימון של „{name}“ לא נשמר: {why}',
  tileOwnerOnly: 'סימון הצלילים נעשה מחלון העורך של הבעלים',
  // the list
  rowTimeJump: 'מעבר לקטע ב־{time}',
  rowTick: 'הוסיפו: {what}',
  rowLevel: 'שקט יותר ב־6 dB: {what}',
  rowListen: 'הקשיבו במקום: {what}',
  rowReplace: 'החליפו: {what}',
  rowNotHere: 'לא כאן: {what}',
  rowKeepSound: 'השאירו את הצליל המוצע',
  replaceHeading: 'צלילים אחרים להצעה הזו',
  replaceNotHeard: 'עוד לא סומן „טוב“: הקשיבו וסמנו',
  replaceListen: 'הקשיבו: {name}',
  replaceGood: 'טוב',
  replaceBad: 'לא טוב',
  replaceChosen: 'נבחר: {name}',
  hiddenOne: 'הצעה אחת הוסתרה אצלכם',
  hiddenMany: '{n} הצעות הוסתרו אצלכם',
  hiddenShow: 'הציגו אותן שוב',
  listenPlaying: 'משמיעים 4 שניות מהסרט עם הצליל: {what}',
  listenFailed: 'אי אפשר להשמיע במקום: {why}',
  listenNoSound: 'הצליל הזה לא נוצר במחשב הזה, ולכן אי אפשר להשמיע אותו',
  listenNoPlayer: 'אין תצוגה מקדימה פעילה. פתחו את הסרט בעורך',
  listenOff: 'לא ניתן להשמיע כרגע',
  // the removed and kept rows
  removedHelp: 'צלילים שהצעות קודמות הוסיפו ושהסרתם. הם לא מוצעים שוב אלא אם תבקשו',
  offerAgainFor: 'הציעו שוב: {what}',
  offerAgainFailed: 'ההצעה לא נוספה: {why}',
  keptHeading: 'צלילים שלא נוגעים בהם',
  keptJump: 'מעבר לצליל',
  // the footer
  acceptHelp: 'מוסיפים את ההצעות המסומנות בצעד אחד. ביטול אחד מחזיר הכול',
  acceptNone: 'סמנו לפחות הצעה אחת',
  accepting: 'מוסיפים…',
  placedOne: 'נוסף צליל אחד',
  placedMany: 'נוספו {n} צלילים',
  placedUnheardOne: 'צליל אחד מהם עוד לא הושמע',
  placedUnheardMany: '{n} מהם עוד לא הושמעו',
  stale: 'הפרויקט השתנה מאז שההצעות חושבו. הרשימה נטענה מחדש: בדקו אותה והוסיפו שוב',
  limiterJump: 'מעבר אל המגביל הראשי',
  speechSection: 'הצלילים יונמכו מתחת לדיבור',
  skippedOne: 'מקום אחד לא הוצע: {why}',
  skippedMany: '{n} מקומות לא הוצעו',
  boothNotOwner: 'הסימון בתא הבדיקה פתוח רק בחלון של הבעלים',
  // the palette command
  commandOpened: 'הצעות הסאונד נפתחו בלשונית הסאונד',
} as const;

export type SoundDesignStringKey = keyof typeof SOUND_DESIGN_STRINGS_HE;

export const SOUND_DESIGN_STRINGS_EN: Record<SoundDesignStringKey, string> = {
  loading: 'Loading the suggestions…',
  retry: 'Try again',
  stripHelp: 'Press ▶ to hear a sound, then mark it "Good" or "Not good". The mark is kept on this computer, in the review booth',
  tileOk: 'Marked "Good" on this computer',
  tileBad: 'Marked "Not good" — will not be suggested',
  tileUnheard: 'Not marked yet',
  tilePlay: 'Listen: {name}',
  tileAnswerFirst: 'Listen to the sound first, then mark it',
  tileNoBooth: 'The sound cannot be marked: the review booth is not available',
  tileSaved: 'The mark for "{name}" was saved',
  tileSaveFailed: 'The mark for "{name}" was not saved: {why}',
  tileOwnerOnly: 'The sounds are marked from the owner\'s editor window',
  rowTimeJump: 'Go to the clip at {time}',
  rowTick: 'Add: {what}',
  rowLevel: '6 dB quieter: {what}',
  rowListen: 'Listen in place: {what}',
  rowReplace: 'Replace: {what}',
  rowNotHere: 'Not here: {what}',
  rowKeepSound: 'Keep the suggested sound',
  replaceHeading: 'Other sounds for this suggestion',
  replaceNotHeard: 'Not marked "Good" yet: listen and mark it',
  replaceListen: 'Listen: {name}',
  replaceGood: 'Good',
  replaceBad: 'Not good',
  replaceChosen: 'Chosen: {name}',
  hiddenOne: '1 suggestion is hidden for you',
  hiddenMany: '{n} suggestions are hidden for you',
  hiddenShow: 'Show them again',
  listenPlaying: 'Playing 4 seconds of the film with the sound: {what}',
  listenFailed: 'Cannot play in place: {why}',
  listenNoSound: 'This sound was not made on this computer, so it cannot be played',
  listenNoPlayer: 'No preview is active. Open the film in the editor',
  listenOff: 'Cannot play right now',
  removedHelp: 'Sounds that earlier suggestions added and you removed. They are not suggested again unless you ask',
  offerAgainFor: 'Suggest again: {what}',
  offerAgainFailed: 'The suggestion was not added: {why}',
  keptHeading: 'Sounds left alone',
  keptJump: 'Go to the sound',
  acceptHelp: 'Adds the ticked suggestions in one step. One undo brings everything back',
  acceptNone: 'Tick at least one suggestion',
  accepting: 'Adding…',
  placedOne: '1 sound added',
  placedMany: '{n} sounds added',
  placedUnheardOne: '1 of them was not played yet',
  placedUnheardMany: '{n} of them were not played yet',
  stale: 'The project changed since the suggestions were worked out. The list was reloaded: check it and add again',
  limiterJump: 'Go to the master limiter',
  speechSection: 'The sounds will dip under speech',
  skippedOne: '1 place was not suggested: {why}',
  skippedMany: '{n} places were not suggested',
  boothNotOwner: 'Marking in the review booth is open only in the owner\'s window',
  commandOpened: 'Sound suggestions opened in the Sound tab',
};

export function soundDesignStrings(lang: Lang): (key: SoundDesignStringKey, vars?: Record<string, string | number>) => string {
  const d = lang === 'he' ? SOUND_DESIGN_STRINGS_HE : SOUND_DESIGN_STRINGS_EN;
  return (key, vars) => fill(d[key], vars);
}
/** Replaces `{n}`-style placeholders; an unknown one is left as written. */
export function fill(text: string, vars?: Record<string, string | number>): string {
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (Object.hasOwn(vars, k) ? String(vars[k]) : m)) : text;
}
