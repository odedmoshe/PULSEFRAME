/**
 * Strings of «הצעות סאונד» — sound suggestions (wave 8 `sounddesign`; core soundDesignContract.ts). Spread into `he` and `en` (index.ts);
 * Hebrew first, plural address («הקשיבו», «בחרו»), no gendered forms (verify C12: «ההצעות האלה עוד לא נשמעו בתוך הסרט»); the English
 * dictionary covers the same keys. Nothing says a suggestion fits or is good: each row says only what the sound is and where it goes.
 * Counts have one/other forms (`…One` / `…Many`). Namespaces: `op.apply_sound_suggestions`, `cmd.soundDesign`, `error.code.*` of the
 * routes, `sounddesign.*` (the shared lines the card, the timeline lane and the proof use; the card's own layout strings are W3's
 * apps/web/src/editor/sounddesign/sounddesign.strings.ts).
 * Also here: HE_SOUND_DESIGN, the Hebrew of every refusal of apply_sound_suggestions (core SOUND_DESIGN_REFUSALS) and of the routes
 * (SOUND_DESIGN_API), each with the next step; packages/evals/src/sounddesign-wording.test.ts keeps them in step.
 */
export const SOUND_DESIGN_HE = {
  'op.apply_sound_suggestions': 'הוספת הצעות סאונד', 'cmd.soundDesign': 'הצעות סאונד',
  'error.code.sounddesign_not_built': 'הצעות הסאונד עוד לא נבנו בגרסה הזו של העורך', 'error.code.sound_not_heard': 'הצליל עוד לא סומן „טוב“ בתא הבדיקה',
  'error.code.sound_marked_bad': 'הצליל סומן „לא טוב“ בתא הבדיקה', 'error.code.unknown_suggestion': 'ההצעה כבר לא ברשימה',
  'error.code.sound_not_alternative': 'הצליל הזה אינו מהצלילים שמוצעים להצעה הזו', 'error.code.nothing_chosen': 'לא נבחרה אף הצעה',
  'sounddesign.name': 'הצעות סאונד',
  'sounddesign.foundOne': 'נמצא מקום אחד שבו אפשר לשים צליל', 'sounddesign.foundMany': 'נמצאו {n} מקומות שבהם אפשר לשים צליל',
  'sounddesign.none': 'לא נמצא בסרט מקום שהכללים מציעים בו צליל',
  'sounddesign.listenFirst': 'קודם הקשיבו לעשרת הצלילים שבהם ההצעות משתמשות (בערך דקה)', 'sounddesign.tenSounds': 'עשרת הצלילים',
  'sounddesign.good': 'טוב', 'sounddesign.notGood': 'לא טוב', 'sounddesign.toBooth': 'לתא הבדיקה',
  'sounddesign.notHeardInFilm': 'ההצעות האלה עוד לא נשמעו בתוך הסרט — הקשיבו במקום לפני הקבלה',
  'sounddesign.method': 'כללי עריכה קבועים, לא האזנה לסרט',
  'sounddesign.listen': 'הקשיבו במקום', 'sounddesign.add': 'הוסיפו', 'sounddesign.replace': 'החליפו', 'sounddesign.notHere': 'לא כאן',
  'sounddesign.acceptAll': 'קבלו הכול ({n})', 'sounddesign.levelStep': 'שקט יותר ב־6 dB',
  'sounddesign.unheard': 'לא הושמע', 'sounddesign.unheardOpen': 'במצב פתוח אפשר להוסיף צליל שעוד לא הושמע; הוא מסומן «לא הושמע»',
  'sounddesign.unheardGuarded': 'צליל שעוד לא סומן „טוב“ בתא הבדיקה לא נוסף במצב מוגן',
  'sounddesign.droppedOne': 'הצעה אחת הושמטה כי סימנתם את הצליל שלה „לא טוב“', 'sounddesign.droppedMany': '{n} הצעות הושמטו כי סימנתם את הצליל שלהן „לא טוב“',
  'sounddesign.removedByHand': 'הוסרו ביד ({n})', 'sounddesign.offerAgain': 'הציעו שוב',
  'sounddesign.edited': 'שונה ביד — לא נוגעים', 'sounddesign.cueGone': 'הרגע שהצליל שייך אליו כבר לא בסרט', 'sounddesign.selectCueGone': 'בחרו את כל אלה',
  'sounddesign.speech': 'מתחת לדיבור — לא מסומן מראש',
  'sounddesign.noTranscript': 'אין תמלול — הצלילים לא יונמכו מתחת לדיבור',
  'sounddesign.speechLeftOut': 'במסלול „{name}“ יש קטעים בלי תמלול — הצלילים לא יונמכו שם',
  'sounddesign.limiterMissing': 'אין מגביל ראשי לסרט', 'sounddesign.toLimiter': 'למגביל הראשי',
  'sounddesign.ceiling': 'שיא של כל צליל לפני המיקס: ‎−10 dBFS‎ (שיא דגימה, לא שיא אמיתי)',
  'sounddesign.noFfmpeg': 'אין אפשרות ליצור את הצלילים במחשב הזה: {why}. התקינו ffmpeg והפעילו את העורך מחדש',
  'sounddesign.boothNotBuilt': 'תא הבדיקה לא זמין בגרסה הזו, ולכן אי אפשר לסמן את הצלילים',
  'sounddesign.notBuilt': 'הצעות הסאונד עוד לא נבנו בגרסה הזו של העורך',
  'sounddesign.inFormat': 'כשמוצגת גרסה לקהל אי אפשר להקשיב במקום: עברו לגרסה הראשית',
  // what each row says: the sound and where it goes (C12), never a judgement
  'sounddesign.cue.transition-move': 'מעבר {name}', 'sounddesign.cue.transition-flash': 'מעבר הבזק', 'sounddesign.cue.title': 'כותרת',
  'sounddesign.cue.ending': 'כותרת הסיום', 'sounddesign.cue.freeze': 'פריים קפוא', 'sounddesign.cue.element': 'מדבקה', 'sounddesign.cue.reveal': 'שיא במוזיקה',
  'sounddesign.skip.gap': 'קרוב מדי לצליל אחר', 'sounddesign.skip.window': 'יותר מדי צלילים ב־10 שניות', 'sounddesign.skip.film-cap': 'הסרט כבר מלא בצלילים',
  'sounddesign.skip.existing-sound': 'כבר יש שם צליל', 'sounddesign.skip.track-busy': 'אין מקום במסלול האפקטים',
} as const;
export const SOUND_DESIGN_EN: Record<keyof typeof SOUND_DESIGN_HE, string> = {
  'op.apply_sound_suggestions': 'Added sound suggestions', 'cmd.soundDesign': 'Sound suggestions',
  'error.code.sounddesign_not_built': 'Sound suggestions are not built in this build yet', 'error.code.sound_not_heard': 'The sound has not been marked good in the review booth',
  'error.code.sound_marked_bad': 'The sound was marked not good in the review booth', 'error.code.unknown_suggestion': 'The suggestion is no longer in the list',
  'error.code.sound_not_alternative': 'That sound is not one offered for this suggestion', 'error.code.nothing_chosen': 'No suggestion was chosen',
  'sounddesign.name': 'Sound suggestions',
  'sounddesign.foundOne': 'Found 1 place where a sound could go', 'sounddesign.foundMany': 'Found {n} places where a sound could go',
  'sounddesign.none': 'No place in the film where the rules suggest a sound',
  'sounddesign.listenFirst': 'First listen to the ten sounds the suggestions use (about a minute)', 'sounddesign.tenSounds': 'The ten sounds',
  'sounddesign.good': 'Good', 'sounddesign.notGood': 'Not good', 'sounddesign.toBooth': 'To the review booth',
  'sounddesign.notHeardInFilm': 'These suggestions have not been heard inside the film yet — listen in place before accepting',
  'sounddesign.method': 'Fixed editing rules, not listening to the film',
  'sounddesign.listen': 'Listen in place', 'sounddesign.add': 'Add', 'sounddesign.replace': 'Replace', 'sounddesign.notHere': 'Not here',
  'sounddesign.acceptAll': 'Accept all ({n})', 'sounddesign.levelStep': '6 dB quieter',
  'sounddesign.unheard': 'Not played', 'sounddesign.unheardOpen': 'In open mode a sound not played yet may be added; it is marked «not played»',
  'sounddesign.unheardGuarded': 'In guarded mode a sound not yet marked good in the review booth is not added',
  'sounddesign.droppedOne': '1 suggestion left out because you marked its sound not good', 'sounddesign.droppedMany': '{n} suggestions left out because you marked their sound not good',
  'sounddesign.removedByHand': 'Removed by hand ({n})', 'sounddesign.offerAgain': 'Suggest again',
  'sounddesign.edited': 'Changed by hand — left alone', 'sounddesign.cueGone': 'The moment this sound belongs to is no longer in the film', 'sounddesign.selectCueGone': 'Select all of these',
  'sounddesign.speech': 'Under speech — not ticked',
  'sounddesign.noTranscript': 'No transcript — the sounds will not dip under speech',
  'sounddesign.speechLeftOut': 'Track "{name}" has parts without a transcript — the sounds will not dip there',
  'sounddesign.limiterMissing': 'The film has no master limiter', 'sounddesign.toLimiter': 'To the master limiter',
  'sounddesign.ceiling': 'Peak of each sound before the mix: −10 dBFS (sample peak, not true peak)',
  'sounddesign.noFfmpeg': 'The sounds cannot be made on this computer: {why}. Install ffmpeg and restart the editor',
  'sounddesign.boothNotBuilt': 'The review booth is not available in this build, so the sounds cannot be marked',
  'sounddesign.notBuilt': 'Sound suggestions are not built in this build yet',
  'sounddesign.inFormat': 'While an audience version is shown, listening in place is off: switch to the main version',
  'sounddesign.cue.transition-move': '{name} transition', 'sounddesign.cue.transition-flash': 'Flash transition', 'sounddesign.cue.title': 'Title',
  'sounddesign.cue.ending': 'Closing title', 'sounddesign.cue.freeze': 'Freeze frame', 'sounddesign.cue.element': 'Sticker', 'sounddesign.cue.reveal': 'Peak in the music',
  'sounddesign.skip.gap': 'Too close to another sound', 'sounddesign.skip.window': 'Too many sounds in 10 seconds', 'sounddesign.skip.film-cap': 'The film already has its share of sounds',
  'sounddesign.skip.existing-sound': 'A sound is already there', 'sounddesign.skip.track-busy': 'No room on the effects track',
};

type Say = [RegExp, (m: RegExpExecArray) => string][];
/** Hebrew of every refusal of apply_sound_suggestions and of the routes, recognised by the fixed English; each with the next step. */
export const HE_SOUND_DESIGN: Say = [
  // the op (core SOUND_DESIGN_REFUSALS)
  [/^apply_sound_suggestions: sound suggestions are not built in this build yet$/, () => 'הצעות הסאונד עוד לא נבנו בגרסה הזו. שום דבר לא השתנה; עדכנו את העורך'],
  [/^the sound (\S+) is not one of the built-in sounds of sound suggestions$/, () => 'הצליל הזה אינו מעשרת הצלילים של הצעות הסאונד. צלילים אחרים מוסיפים מספריית הצלילים'],
  [/^no asset was given for the sound (\S+)$/, () => 'חסר קובץ של אחד הצלילים. בקשו את ההצעות שוב'],
  [/^the level of (\S+) is above the ceiling of sound suggestions \(-10 dBFS sample peak\)$/, () => 'העוצמה גבוהה מהתקרה של הצעות הסאונד (שיא ‎−10 dBFS‎). בקשו את ההצעות שוב'],
  [/^the suggestion (\S+) is given twice$/, () => 'אותה הצעה נשלחה פעמיים. שלחו כל הצעה פעם אחת'],
  [/^the suggestion (\S+) was already placed by sound suggestions$/, () => 'ההצעה הזו כבר נוספה פעם, או הוסרה ביד. בקשו את ההצעות שוב'],
  [/^track (\S+) is not the sound-effects track of this sequence$/, () => 'המסלול אינו מסלול האפקטים הקוליים של הרצף. בקשו את ההצעות שוב'],
  [/^run (\S+) is not the sound-suggestions run of this sequence$/, () => 'הרישום אינו של הצעות הסאונד ברצף הזה. בקשו את ההצעות שוב'],
  [/^the clip (\S+) a suggestion belongs to is not in the sequence$/, () => 'הקליפ שההצעה שייכת אליו כבר לא בסרט. בקשו את ההצעות שוב'],
  // the routes (SOUND_DESIGN_API)
  [/^sound suggestions are not built in this build yet$/, () => 'הצעות הסאונד עוד לא נבנו בגרסה הזו. שום דבר לא השתנה; עדכנו את העורך'],
  [/^in guarded mode sound suggestions are applied from the owner's editor window only$/, () => 'במצב מוגן רק חלון העורך של הבעלים מוסיף הצעות סאונד. אפשר לעבור למצב פתוח בהגדרות › גישה; את הרשימה אפשר לקרוא גם עכשיו'],
  [/^this credential may only propose edits, and sound suggestions cannot be proposed: .+$/, () => 'ההרשאה הזו רק מציעה עריכות, והצעות סאונד לא נשלחות כהצעה. בקשו מהבעלים להוסיף אותן, או הרשאת עריכה'],
  [/^the project changed since the plan \(revision (\d+), now (\d+)\)$/, () => 'הפרויקט השתנה מאז שההצעות חושבו. בקשו אותן שוב והוסיפו מהרשימה החדשה'],
  [/^the suggestion (\S+) is not in the plan any more$/, () => 'ההצעה הזו כבר לא קיימת — רעננו את הרשימה'],
  [/^(\S+) is not one of the sounds offered for (\S+)$/, () => 'הצליל הזה אינו מהצלילים שמוצעים להצעה הזו. בחרו אחד מהם'],
  [/^the sound "(.+)" has not been marked good in the review booth on this computer$/, (m) => `את הצליל „${m[1]}“ עוד לא סימנתם „טוב“ בתא הבדיקה במחשב הזה. הקשיבו וסמנו, ואז הוסיפו שוב; במצב פתוח אפשר להוסיף גם בלי`],
  [/^the sound "(.+)" was marked not good in the review booth$/, (m) => `את הצליל „${m[1]}“ סימנתם „לא טוב“. בחרו צליל אחר להצעה, או השאירו אותה בחוץ`],
  [/^no suggestion was chosen$/, () => 'לא נבחרה אף הצעה. סמנו לפחות אחת'],
];
