/**
 * Strings of «מאחורי הדמות» (wave 8 behind; core subject.ts). Spread into `he` and `en` (index.ts); Hebrew first, the English dictionary
 * covers the same keys. Plural, ungendered Hebrew («סמנו», «ציירו», «לחצו»). Nothing here calls a shape a detection, right or verified:
 * the edges are the shape the owner drew, and nobody has looked at it on a real picture yet.
 * Namespaces: `op.*` (the two operations), `behind.*` (the shared sentences and the preflight rows; the editor's own words are in
 * apps/web/src/editor/behind/behind.strings.ts, which re-exports these).
 * Also here: HE_BEHIND, the Hebrew of every refusal of the operations (core subject.ts BEHIND_REFUSALS), each with the next step;
 * packages/evals/src/behind-wording.test.ts keeps it in step.
 */
export const BEHIND_HE = {
  'op.set_clip_subject': 'סימון הדמות בתמונה', 'op.set_clip_behind': 'מאחורי הדמות',
  // the shared sentences (core BEHIND_SENTENCES; word for word)
  'behind.name': 'מאחורי הדמות', 'behind.front': 'החזירו לפני הדמות', 'behind.subject': 'הדמות בתמונה', 'behind.mark': 'סמנו את הדמות',
  'behind.edges': 'הקצוות הם הצורה שציירתם, לא זיהוי של הדמות',
  'behind.moves': 'הצורה זזה עם הנקודה (ובאזור מסומן גם גדלה וקטנה). היא לא מסתובבת ולא משנה צורה, ולכן ידיים ופנים שזזים יכולים לעבור מעל האותיות או מתחתן.',
  'behind.noSubject': 'אין דמות מסומנת בתמונה שמתחת לכותרת בסדר השכבות',
  'behind.inTransition': 'בזמן מעבר בין קטעים הכותרת מוצגת מלפנים',
  'behind.notSeen': 'אף אחד עוד לא בדק איך זה נראה בצילום אמיתי',
  // the preflight rows (core BEHIND_PREFLIGHT_CODES): a title and a line each, for the export sheet (exportSheet.strings.ts issue table)
  'behind.preflight.behind_no_subject': 'כותרת מאחורי הדמות בלי דמות מתחתיה', 'behind.preflight.behind_no_subject.line': 'בפריימים האלה אין מתחת לכותרת תמונה עם דמות מסומנת, ולכן היא מוצגת מלפנים',
  'behind.preflight.behind_in_transition': 'מאחורי הדמות בזמן מעבר', 'behind.preflight.behind_in_transition.line': 'בזמן מעבר בין קטעים הכותרת מוצגת מלפנים',
  'behind.preflight.subject_track_loss': 'המעקב אחרי הדמות אבד', 'behind.preflight.subject_track_loss.line': 'בפריימים האלה הנקודה המסומנת לא נמצאה, ולכן הכותרת מוצגת מלפנים. אפשר לתקן את המעקב',
  'behind.preflight.behind_covered': 'תמונה שקופה בין הדמות לכותרת', 'behind.preflight.behind_covered.line': 'תמונה שקופה, עם מסכה או עם מצב מיזוג נמצאת בין הדמות לכותרת; האותיות נחתכות גם מתחתיה',
  'behind.preflight.subject_masked': 'הצורה יוצאת מגבולות התמונה', 'behind.preflight.subject_masked.line': 'הצורה שציירתם עוברת את המסכה של התמונה, ושם האותיות נחתכות מעל הרקע. ציירו אותה בתוך התמונה הנראית',
} as const;
export const BEHIND_EN: Record<keyof typeof BEHIND_HE, string> = {
  'op.set_clip_subject': 'Marked the subject of the picture', 'op.set_clip_behind': 'Behind the subject',
  'behind.name': 'Behind the subject', 'behind.front': 'Bring back in front', 'behind.subject': 'Subject of the picture', 'behind.mark': 'Mark the subject',
  'behind.edges': 'The edges are the shape you drew, not a detection of the subject',
  'behind.moves': 'The shape moves with the point (and with a marked area it also grows and shrinks). It does not turn or change its outline, so moving hands and faces can pass over the letters or under them.',
  'behind.noSubject': 'No subject is marked in the picture under the title in the layer order',
  'behind.inTransition': 'During a transition between clips the title is shown in front',
  'behind.notSeen': 'Nobody has checked yet how this looks on a real picture',
  'behind.preflight.behind_no_subject': 'A title behind the subject with no subject under it', 'behind.preflight.behind_no_subject.line': 'On these frames no picture under the title has a subject marked, so it is shown in front',
  'behind.preflight.behind_in_transition': 'Behind the subject during a transition', 'behind.preflight.behind_in_transition.line': 'During a transition between clips the title is shown in front',
  'behind.preflight.subject_track_loss': 'The tracking of the subject was lost', 'behind.preflight.subject_track_loss.line': 'On these frames the tracked point was not found, so the title is shown in front. The track can be corrected',
  'behind.preflight.behind_covered': 'A see-through picture between the subject and the title', 'behind.preflight.behind_covered.line': 'A see-through, masked or blended picture lies between the subject and the title; the letters are cut under it too',
  'behind.preflight.subject_masked': 'The shape reaches past the picture', 'behind.preflight.subject_masked.line': 'The shape you drew reaches past the picture\'s mask, and the letters are cut over the background there. Draw it inside the visible picture',
};

/** The Hebrew of every refusal of set_clip_subject and set_clip_behind (core BEHIND_REFUSALS), with the next step. */
export const HE_BEHIND: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^a subject can be marked only on a picture or video clip on a picture track$/, () => 'אפשר לסמן דמות רק בתמונה או בסרטון שעל ערוץ תמונה. בחרו תמונה או סרטון'],
  [/^a subject cannot be marked on a multicam segment in this version$/, () => 'בקטע של צילום ממספר מצלמות אי אפשר לסמן דמות בגרסה הזו. נתקו אותו מקבוצת המצלמות קודם'],
  [/^a still picture has no motion to follow; its subject stays where it is drawn$/, () => 'בתמונה סטטית אין תנועה לעקוב אחריה; הדמות נשארת במקום שבו ציירתם אותה'],
  [/^that motion track belongs to another file$/, () => 'הנקודה המסומנת שייכת לקובץ אחר. בחרו נקודה מסומנת של הקובץ הזה, או סמנו נקודה חדשה'],
  [/^an ellipse or a rectangle needs x, y, width and height, and has no points$/, () => 'לאליפסה ולמלבן יש מרכז, רוחב וגובה, בלי נקודות. ציירו אותם מחדש, או בחרו צורה בנקודות'],
  [/^a polygon needs (\d+) to (\d+) points and no x, y, width or height \(its box is worked out from the points\)$/, (m) => `לצורה בנקודות צריך ${m[1]} עד ${m[2]} נקודות, בלי מרכז ובלי גודל: הגודל מחושב מהנקודות`],
  [/^the shape is smaller than ([\d.]+) of the picture in width or height$/, (m) => `הצורה קטנה מ־${m[1]} מהתמונה ברוחב או בגובה. ציירו צורה גדולה יותר`],
  [/^this clip has no subject to remove$/, () => 'אין בקליפ הזה דמות מסומנת להסרה: אין מה להסיר'],
  [/^only a title or a drawing can go behind the subject$/, () => 'רק כותרת או ציור יכולים לעבור מאחורי הדמות. בחרו כותרת או ציור'],
  [/^a clip is named more than once$/, () => 'אותו קליפ מופיע יותר מפעם אחת. ציינו כל קליפ פעם אחת'],
];
