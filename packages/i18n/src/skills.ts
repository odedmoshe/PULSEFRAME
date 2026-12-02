/**
 * Strings of «מיומנויות» (saved skills) — wave 8 `skills`; core skillContract.ts. Spread into `he` and `en` (index.ts); Hebrew first,
 * plural address («בחרו», «שמרו»), no gendered forms; the English covers the same keys (the type makes it). Nothing is called right or
 * matched: a skill repeats edits, and nobody has looked at the result on the new clips («לא נבדק»). Names are drawn in <bdi> by the
 * components. packages/evals/src/skills-wording.test.ts keeps it in step. Namespaces: `skills.*` (the dialog, the palette: W3);
 * `skills.warn.<code>` (core SKILL_WARNINGS); `skills.selector.*` («על מה להפעיל»). Also HE_SKILLS, the Hebrew of every REST refusal
 * of the skills routes (core SKILL_API), each with the next step. The import/export interface is cut (REST and MCP only).
 */
export const SKILLS_HE = {
  'cmd.skillsRun': 'הפעלת מיומנות…',
  'skills.name': 'מיומנויות', 'skills.one': 'מיומנות', 'skills.mine': 'המיומנויות שלי',
  'skills.saveAs': 'שמירה כמיומנות…', 'skills.nameField': 'שם המיומנות', 'skills.save': 'שמירה', 'skills.cancel': 'ביטול',
  'skills.saved': 'נשמרה המיומנות {name} · הפעלה מהלוח', 'skills.run': 'הפעלת מיומנות…', 'skills.applyTo': 'על מה להפעיל',
  'skills.apply': 'החלה על {n} קליפים', 'skills.delete': 'מחיקה', 'skills.deleted': 'המיומנות {name} נמחקה. אי אפשר לבטל את המחיקה',
  'skills.empty': 'עוד אין מיומנויות שמורות. שמרו אחת מחלון «החילו גם על…»',
  'skills.unavailable': 'לא ניתן לקרוא את המיומנות הזו במלואה, ולכן היא לא מופעלת',
  'skills.opChanged': 'שלב שנשמר בגרסה קודמת נבדק שוב',
  'skills.notChecked': 'לא נבדק: איש לא ראה עדיין איך המראה נראה על הקליפים החדשים',
  'skills.history': 'מיומנות',
  'skills.selector.chosen': 'הקליפים שבחרתם', 'skills.selector.video': 'כל קטעי הווידאו', 'skills.selector.picture': 'כל התמונות',
  'skills.selector.title': 'כל הכותרות', 'skills.selector.sound': 'כל קטעי הקול',
  'skills.nothingMatched': 'אף קליפ בפרויקט לא מתאים למיומנות הזו. בחרו קליפים והפעילו שוב',
  // warnings: said, and the action continues (core SKILL_WARNINGS)
  'skills.warn.name_taken': 'כבר שמורה מיומנות בשם הזה, ולכן לשם החדש נוסף מספר',
  'skills.warn.name_cleaned': 'תווים בלתי נראים או תווי בקרה הוסרו מהשם',
  'skills.warn.cap': 'יותר קליפים התאימו ממה שהפעלה אחת מקבלת; הופעלו הראשונים לפי סדר ציר הזמן',
  'skills.warn.op_changed': 'שלב במיומנות נשמר בגרסה קודמת של העורך; הוא נבדק שוב ונשמר, או דולג במקום שכבר אינו מתאים',
  'skills.warn.already_saved': 'כבר שמורה מיומנות עם אותם שלבים; מוחזר המזהה שלה',
  'skills.warn.part_dropped_on_import': 'חלק מהקובץ לא עבר את הבדיקה והושמט; שאר החלקים נשמרו',
  'skills.warn.store_set_aside': 'קובץ המיומנויות לא נקרא; הוא נשמר לידו בשם אחר והתחיל קובץ חדש',
  'skills.warn.not_undoable': 'שמירה או מחיקה של מיומנות אינה עריכה של הפרויקט, ולכן «ביטול» לא מחזיר אותה; בתשובה יש את הקובץ שלה',
};
export const SKILLS_EN: Record<keyof typeof SKILLS_HE, string> = {
  'cmd.skillsRun': 'Run skill…',
  'skills.name': 'Skills', 'skills.one': 'Skill', 'skills.mine': 'My skills',
  'skills.saveAs': 'Save as skill…', 'skills.nameField': 'Skill name', 'skills.save': 'Save', 'skills.cancel': 'Cancel',
  'skills.saved': 'Skill {name} saved · run it from the palette', 'skills.run': 'Run skill…', 'skills.applyTo': 'Apply to',
  'skills.apply': 'Apply to {n} clips', 'skills.delete': 'Delete', 'skills.deleted': 'Skill {name} deleted. The deletion cannot be undone',
  'skills.empty': 'No skills are saved yet. Save one from the «Apply also to…» dialog',
  'skills.unavailable': 'This skill could not be read in full, so it is not run',
  'skills.opChanged': 'A step saved by an older version was checked again',
  'skills.notChecked': 'Not checked: nobody has seen yet how the look appears on the new clips',
  'skills.history': 'Skill',
  'skills.selector.chosen': 'The clips you chose', 'skills.selector.video': 'All video clips', 'skills.selector.picture': 'All pictures',
  'skills.selector.title': 'All titles', 'skills.selector.sound': 'All sound clips',
  'skills.nothingMatched': 'No clip in the project fits this skill. Choose clips and run it again',
  'skills.warn.name_taken': 'A skill with this name was saved already, so a number was added to the new name',
  'skills.warn.name_cleaned': 'Invisible or control characters were removed from the name',
  'skills.warn.cap': 'More clips matched than one run takes; the first ones in timeline order were used',
  'skills.warn.op_changed': 'A step of this skill was saved by an older version of the editor; it was checked again and kept, or skipped where it no longer fits',
  'skills.warn.already_saved': 'A skill with the same steps was saved already; its id is returned',
  'skills.warn.part_dropped_on_import': 'A part of the file did not pass the checks and was left out; the other parts were saved',
  'skills.warn.store_set_aside': 'The skills file could not be read; it was kept beside it under another name and a new one was started',
  'skills.warn.not_undoable': 'Saving or deleting a skill is not an edit of the project, so Undo does not bring it back; the answer holds its file',
};

/** The Hebrew of every REST refusal of the skills routes (core SKILL_API; the English is core's, fixed). */
export const HE_SKILLS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^saved skills are not built in this build yet$/, () => 'מיומנויות שמורות עוד לא נבנו בגרסה הזו של העורך. שום דבר לא שונה; החילו שיעור מחלון «החילו גם על…» או עדכנו את העורך'],
  [/^a skill is saved, imported or deleted by the owner's editor window, or by an editing agent when the server is in open mode$/, () => 'במצב שמור, מיומנות נשמרת, מיובאת או נמחקת רק מחלון העורך של הבעלים. עברו למצב פתוח בהגדרות › גישה, או עשו זאת מחלון הבעלים'],
  [/^this skill is not saved on this computer$/, () => 'המיומנות הזו לא שמורה במחשב הזה. בדקו ברשימת המיומנויות, או ייבאו אותה מהקובץ שלה'],
  [/^this saved skill could not be read in full, so it is not run$/, () => 'לא ניתן לקרוא את המיומנות השמורה הזו במלואה, ולכן היא לא מופעלת. מחקו אותה ושמרו שוב, או ייבאו שוב את הקובץ שלה'],
  [/^(\d+) skills are saved already$/, (m) => `כבר שמורות ${m[1]} מיומנויות. מחקו אחת כדי לשמור חדשה`],
  [/^nothing was learned from this clip, so there is no skill to save$/, () => 'לא נלמד כלום מהקליפ הזה, ולכן אין מיומנות לשמור. ערכו את הקליפ קודם (מראה, קול, דהייה, חיתוך, תנועה, סגנון כותרת); הרשימה «לא נלמד» אומרת למה'],
  [/^this skill runs on clips that are named$/, () => 'המיומנות הזו מופעלת על קליפים שבוחרים. בחרו קליפים, או שמרו אותה עם סוג קליפ'],
  [/^the file is not a valid skill, so nothing was saved$/, () => 'הקובץ אינו מיומנות תקינה, ולכן שום דבר לא נשמר. בדקו את רשימת הבעיות, או ייצאו את המיומנות שוב מהעורך שיצר אותה'],
];
