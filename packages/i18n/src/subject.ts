/**
 * Strings of «עקבו אחרי הדמות» — a linked format's framing that follows the subject (wave 8 subject track; core subjectContract.ts).
 * Spread into `he` and `en` (index.ts); Hebrew first, plural address, no gendered forms; the English covers the same keys. «הדמות»
 * may read as a person or a character; the owner decides whether «הנושא» replaces it (verifier C12) — the keys stay.
 * Nothing here calls the framing good or checked: it is a rule of thumb nobody has looked at (subject.unseen, subject.note).
 * Namespaces: `op.*`, `subject.*` (the format view's row, W3), `subject.keys.*` (the inspector list, W3), `subject.warn.*` (plan
 * warnings, W2/W3). Also here: HE_SUBJECT, the Hebrew of every refusal of set_variant_keyframes and of the plan route, each with the
 * next step. packages/evals/src/subject-wording.test.ts keeps it in step with core.
 */
export const SUBJECT_HE = {
  'op.set_variant_keyframes': 'מיקום לפי פורמט',
  // the row of the format view (StageHeader, beside the format prism)
  'subject.follow': 'עקבו אחרי הדמות',
  'subject.pick': 'לחצו על הדמות',
  'subject.pickOnMaster': 'לחיצה על הדמות נעשית בתצוגה הראשית: שם רואים את כל התמונה',
  'subject.framing': 'כמה קרוב', 'subject.framingValue': 'כמה קרוב: {n}%',
  'subject.unseen': 'המסגור חושב אוטומטית — עוד לא נבדק בעיניים',
  'subject.note': 'המסגור הוא כלל אצבע (אזור מת, מהירות מרבית והחלקה, המספרים של מתכנן הקצרים). אף אחד עוד לא הסתכל עליו',
  'subject.done': 'המסגור עוקב בקליפים: {n}',
  'subject.centredList': 'קליפים שנשארו במרכז: {n}',
  'subject.planning': 'מחשבים את המסגור…',
  'subject.inParts': 'הסרט ארוך מצעד ביטול אחד. סמנו עד 200 קליפים בציר הזמן ולחצו שוב: המסגור יעקוב בהם, וכך אפשר לעבור על הסרט בחלקים',
  'subject.speedNote': 'המהירות או ההיפוך של הקליפ השתנו אחרי העקיבה, ולכן המסגור כבר לא עוקב אחרי הדמות. עקבו שוב',
  // the inspector list of the format section
  'subject.keys.title': 'מפתחות בפורמט הזה: {n}',
  'subject.keys.delete': 'מחקו את המפתח',
  'subject.keys.clear': 'ביטול העקיבה',
  'subject.keys.readOnly': 'בתצוגת פורמט רואים את המפתחות שחלים עליו; גרירה על הפס תבוא בהמשך',
  'subject.keys.dragAdds': 'הזזת התמונה כאן מוסיפה מפתח במקום הסמן',
  // warnings of a plan (core FORMAT_REFRAME_WARNINGS)
  'subject.warn.clip_centred': 'ממורכז: אין דמות — לחצו על הדמות',
  'subject.warn.still_centred': 'תמונה סטילס נשארת במרכז',
  'subject.warn.track_mostly_lost': 'המעקב אבד ברוב הקליפ; המסגור מחזיק את המקום האחרון',
  'subject.warn.format_contain': 'הפורמט מציג את כל התמונה (התאמה בלי חיתוך), ולכן אין מה להזיז. הגדילו את «כמה קרוב»',
  'subject.warn.rotated_skipped': 'קליפ מסובב לא קיבל מסגור עוקב. החזירו את הסיבוב ל־0 ועקבו שוב',
  'subject.warn.follow_skipped': 'הקליפ כבר צמוד לנקודה עוקבת, ולכן לא קיבל מסגור עוקב',
  'subject.warn.backdrop_skipped': 'קליפ עם רקע מטושטש לא קיבל מסגור עוקב',
  'subject.warn.master_animation_replaced': 'בפורמט הזה המסגור העוקב מחליף את תנועת המצלמה של הקליפ הראשי',
  // replace_clip_media's warning (core FORMAT_KEYS_KEPT_ON_MEDIA)
  'subject.warn.format_keys_kept': 'הקובץ הוחלף והמפתחות של הפורמטים נשמרו. ייתכן שהמסגור כבר לא עוקב אחרי הדמות',
  'cmd.subjectFollow': 'עקבו אחרי הדמות בפורמט הזה',
} as const;
export const SUBJECT_EN: Record<keyof typeof SUBJECT_HE, string> = {
  'op.set_variant_keyframes': 'Position in a format',
  'subject.follow': 'Follow the subject',
  'subject.pick': 'Click the subject',
  'subject.pickOnMaster': 'Clicking the subject is done in the main view, where the whole picture shows',
  'subject.framing': 'How close', 'subject.framingValue': 'How close: {n}%',
  'subject.unseen': 'The framing was worked out automatically — nobody has looked at it yet',
  'subject.note': 'The framing is a rule of thumb (a dead zone, a speed limit and smoothing, the numbers of the shorts planner). Nobody has looked at it yet',
  'subject.done': 'The framing follows in clips: {n}',
  'subject.centredList': 'Clips left in the centre: {n}',
  'subject.planning': 'Working out the framing…',
  'subject.inParts': 'The film is longer than one undo step. Select up to 200 clips on the timeline and press again: the framing follows in those, so the film can be done in parts',
  'subject.speedNote': 'The clip\'s speed or direction changed after following, so the framing no longer follows the subject. Follow again',
  'subject.keys.title': 'Keys in this format: {n}',
  'subject.keys.delete': 'Delete the key',
  'subject.keys.clear': 'Stop following',
  'subject.keys.readOnly': 'A format view shows the keys that apply to it; dragging on the strip comes later',
  'subject.keys.dragAdds': 'Moving the picture here adds a key at the playhead',
  'subject.warn.clip_centred': 'Centred: no subject — click the subject',
  'subject.warn.still_centred': 'A still picture stays in the centre',
  'subject.warn.track_mostly_lost': 'The tracking was lost for most of the clip; the framing holds the last place',
  'subject.warn.format_contain': 'The format shows the whole picture (fit without cropping), so there is nothing to move. Raise «How close»',
  'subject.warn.rotated_skipped': 'A rotated clip got no following framing. Set the rotation back to 0 and follow again',
  'subject.warn.follow_skipped': 'The clip is already attached to a tracked point, so it got no following framing',
  'subject.warn.backdrop_skipped': 'A clip with a blurred backdrop got no following framing',
  'subject.warn.master_animation_replaced': 'In this format the following framing replaces the main clip\'s camera move',
  'subject.warn.format_keys_kept': 'The file was replaced and the formats\' keys were kept. The framing may no longer follow the subject',
  'cmd.subjectFollow': 'Follow the subject in this format',
};

/** The Hebrew of the refusals (core SUBJECT_REFUSALS, SUBJECT_ROUTE_REFUSALS), each with the next step. */
export const HE_SUBJECT: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^set_variant_keyframes: per-format position keys are not built in this build yet$/, () => 'מיקום לפי פורמט עוד לא נבנה בגרסה הזו של העורך. שום דבר לא השתנה; קבעו מיקום קבוע בפורמט'],
  [/^per-format position keys apply to pictures on picture tracks only$/, () => 'מפתחות מיקום לפי פורמט חלים רק על תמונות ברצועת תמונה. בחרו קליפ וידאו או תמונה; לכותרות ולכתוביות יש מיקום קבוע בפורמט'],
  [/^the formats would hold (\d+) position keys; at most (\d+) in the whole project$/, (m) => `בפורמטים היו ⁦${m[1]}⁩ מפתחות מיקום, ומותר עד ⁦${m[2]}⁩ בכל הפרויקט. בטלו את העקיבה בפורמט שלא צריך, או עקבו בפחות קליפים`],
  [/^this clip has position keys in a format; dividing its speed into parts would replay them from the start of every part$/, () => 'לקליפ יש מפתחות מיקום בפורמט, וחלוקת המהירות לחלקים הייתה מריצה אותם מההתחלה בכל חלק. בטלו קודם את העקיבה, שנו את המהירות ועקבו שוב'],
  [/^following the subject in a format is not built in this build yet$/, () => 'מעקב אחרי הדמות בפורמט עוד לא נבנה בגרסה הזו. שום דבר לא השתנה; קבעו בינתיים מיקום קבוע בפורמט'],
  [/^the plan needs (\d+) operations; at most (\d+) fit one undoable step$/, (m) => `התוכנית צריכה ⁦${m[1]}⁩ פעולות, ובצעד ביטול אחד נכנסות עד ⁦${m[2]}⁩. בחרו פחות קליפים ועקבו בחלקים`],
  [/^the subject chosen for file (\S+) is not a motion track of that file$/, () => 'הדמות שנבחרה לקובץ אינה מעקב של אותו קובץ. בחרו מעקב של הקובץ הזה, או «מרכז»'],
];
