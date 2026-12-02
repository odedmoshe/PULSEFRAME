/**
 * «מאחורי הדמות» — the editor's own strings (wave 8 behind), Hebrew first, plural and ungendered («סמנו», «ציירו», «לחצו»).
 * LEAD seed of the pre-pass: the names, the Place tab block, the Mask tab block, the monitor's drawing mode «סמנו את הדמות», the
 * state lines, and the fixed shared sentences re-exported from packages/i18n/src/behind.ts (the honesty line «הקצוות הם הצורה
 * שציירתם, לא זיהוי של הדמות», the verifier's sentence that a shape only moves, and scales with a region track, never turns — C5 —
 * and the no-subject line of C16). W3 owns this file after the pre-pass and may add keys (both languages; behind.strings.test.ts keeps
 * them in step). Numbers are plain digits drawn in <bdi> by the components.
 */
import { BEHIND_EN, BEHIND_HE } from '@pulseframe/i18n';

export interface BehindStrings {
  // the shared lines (i18n behind.ts)
  name: string; front: string; subject: string; mark: string; edges: string; moves: string; noSubject: string; inTransition: string; notSeen: string;
  // the Place tab block (BehindSection): the toggle's state, the pictures it passes behind at the playhead, the state lines
  toggleOn: string; toggleOff: string; behindOf(n: number): string; covered: string; trackLost: string; masked: string;
  // the Mask tab block (SubjectSection)
  shape: string; ellipse: string; rect: string; polygon: string; follow: string; followNone: string; feather: string; featherPx(px: string): string;
  redraw: string; remove: string; lostFrames(n: number): string; notFollowed: string; stillNoFollow: string; multicamNo: string; cropNote: string;
  // the monitor's drawing mode «סמנו את הדמות» (SubjectPicker)
  pickerTitle: string; pickerPolygon: string; pickerDrag: string; pickerKeys: string; pointN(n: number): string; tooFew: string; done: string; cancel: string; drawnOn(frame: number): string;
  // added by W3: refusals said in place, the box estimate, labels
  pickLost: string; pickTrackGone: string; pickOutside: string; pickNoPicture: string; boxCompare(shape: string, mask: string): string; cursor: string; pointsCount(n: number, max: number): string; shapeKind: string; lostNote: string; behindHere: string;
}

const shared = (d: typeof BEHIND_HE | typeof BEHIND_EN) => ({
  name: d['behind.name'], front: d['behind.front'], subject: d['behind.subject'], mark: d['behind.mark'], edges: d['behind.edges'], moves: d['behind.moves'],
  noSubject: d['behind.noSubject'], inTransition: d['behind.inTransition'], notSeen: d['behind.notSeen'],
});

const HE: BehindStrings = {
  ...shared(BEHIND_HE),
  toggleOn: 'הכותרת מאחורי הדמות', toggleOff: 'הכותרת לפני הדמות', behindOf: (n) => (n === 1 ? 'עוברת מאחורי דמות אחת כאן' : `עוברת מאחורי ${n} דמויות כאן`),
  covered: 'בין הדמות לכותרת יש תמונה שקופה, עם מסכה או עם מצב מיזוג: האותיות נחתכות גם מתחתיה',
  trackLost: 'כאן המעקב אחרי הנקודה אבד, ולכן הכותרת מוצגת מלפנים',
  masked: 'הצורה יוצאת מהמסכה של התמונה; שם האותיות נחתכות מעל הרקע',
  shape: 'צורה', ellipse: 'אליפסה', rect: 'מלבן', polygon: 'צורה בנקודות', follow: 'לעקוב אחרי נקודה מסומנת', followNone: 'בלי מעקב (הצורה במקום קבוע)',
  feather: 'ריכוך קצוות', featherPx: (px) => `${px} פיקסלים בפריים של 1080`,
  redraw: 'ציירו מחדש', remove: 'הסירו את הדמות', lostFrames: (n) => (n === 1 ? 'בפריים אחד המעקב אבד' : `ב־${n} פריימים המעקב אבד`),
  notFollowed: 'הצורה לא עוקבת אחרי אפקטים שמזיזים את התמונה (עיוות, תנועה, זמן)',
  stillNoFollow: 'בתמונה סטטית הצורה נשארת במקום שבו ציירתם אותה',
  multicamNo: 'בקטע של צילום ממספר מצלמות אי אפשר לסמן דמות בגרסה הזו',
  cropNote: 'הצורה לא נחתכת לפי המסכה של התמונה',
  pickerTitle: 'סמנו את הדמות', pickerPolygon: 'לחצו נקודות סביב הדמות. Enter לסיום, Backspace מוחק את הנקודה האחרונה, Escape לביטול',
  pickerDrag: 'גררו אליפסה או מלבן סביב הדמות, ואז Enter', pickerKeys: 'במקלדת: החצים מזיזים את הסמן בפיקסל (עם Shift בעשרה), רווח מוסיף נקודה',
  pointN: (n) => `נקודה ${n}`, tooFew: 'צריך לפחות 3 נקודות', done: 'סיום', cancel: 'ביטול', drawnOn: (f) => `מצויר על פריים ${f} של הקובץ`,
  pickLost: 'בפריים הזה המעקב אחרי הנקודה אבד, ולכן אי אפשר לצייר עליו צורה שעוקבת. עברו לפריים אחר או בחרו בלי מעקב', pickTrackGone: 'הנקודה המסומנת כבר לא קיימת. בחרו בלי מעקב או נקודה אחרת', pickOutside: 'מרכז הצורה מחוץ לתמונה. גררו בתוך התמונה', pickNoPicture: 'התמונה לא מוצגת בפריים הזה', boxCompare: (shape, mask) => `הערכה בהשוואת מלבנים (לא החישוב עצמו): הצורה ${shape}, המסכה ${mask}`, cursor: 'מצביע', pointsCount: (n, max) => `${n} מתוך ${max} נקודות`, shapeKind: 'סוג הצורה', lostNote: 'הכותרת מוצגת מלפנים בפריימים האלה', behindHere: 'הכותרת עוברת מאחורי הצורה בפריים הזה',
};

const EN: BehindStrings = {
  ...shared(BEHIND_EN),
  toggleOn: 'The title is behind the subject', toggleOff: 'The title is in front of the subject', behindOf: (n) => (n === 1 ? 'Passes behind one subject here' : `Passes behind ${n} subjects here`),
  covered: 'A see-through, masked or blended picture lies between the subject and the title: the letters are cut under it too',
  trackLost: 'The tracked point is lost here, so the title is shown in front',
  masked: 'The shape reaches past the picture\'s mask; there the letters are cut over the background',
  shape: 'Shape', ellipse: 'Ellipse', rect: 'Rectangle', polygon: 'Shape by points', follow: 'Follow a tracked point', followNone: 'No tracking (the shape stays in place)',
  feather: 'Soft edges', featherPx: (px) => `${px} px in a 1080 frame`,
  redraw: 'Draw again', remove: 'Remove the subject', lostFrames: (n) => (n === 1 ? 'The tracking is lost on one frame' : `The tracking is lost on ${n} frames`),
  notFollowed: 'The shape does not follow effects that move the picture (distort, motion, time)',
  stillNoFollow: 'On a still picture the shape stays where you drew it',
  multicamNo: 'A subject cannot be marked on a multicam segment in this version',
  cropNote: 'The shape is not cut to the picture\'s mask',
  pickerTitle: 'Mark the subject', pickerPolygon: 'Click points around the subject. Enter to finish, Backspace removes the last point, Escape to cancel',
  pickerDrag: 'Drag an ellipse or a rectangle around the subject, then Enter', pickerKeys: 'Keyboard: the arrows move the cursor one pixel (ten with Shift), Space adds a point',
  pointN: (n) => `Point ${n}`, tooFew: 'At least 3 points are needed', done: 'Done', cancel: 'Cancel', drawnOn: (f) => `Drawn on frame ${f} of the file`,
  pickLost: 'The tracked point is lost on this frame, so a following shape cannot be drawn on it. Go to another frame or choose no tracking', pickTrackGone: 'The tracked point no longer exists. Choose no tracking or another point', pickOutside: 'The centre of the shape is outside the picture. Drag inside the picture', pickNoPicture: 'The picture is not shown on this frame', boxCompare: (shape, mask) => `Estimate by comparing boxes (not the coverage itself): shape ${shape}, mask ${mask}`, cursor: 'Cursor', pointsCount: (n, max) => `${n} of ${max} points`, shapeKind: 'Kind of shape', lostNote: 'The title is shown in front on those frames', behindHere: 'The title passes behind the shape on this frame',
};

export const behindStrings = (lang: 'he' | 'en'): BehindStrings => (lang === 'he' ? HE : EN);
