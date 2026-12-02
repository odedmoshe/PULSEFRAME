/**
 * Strings of «הקלטה» — recording the screen, the camera and the microphone into the editor, and «קריינות על הסרט» voice-over (wave 8
 * `capture`; core captureContract.ts). Spread into `he` and `en` (index.ts); Hebrew first, plural address («בחרו», «לחצו»), never
 * gendered; the English dictionary covers the same keys. «השהיה» would mean pause only and pause is cut in version 1; the delay is always
 * «עיכוב». Nothing calls a take good or in sync: the latency line says stated by the browser, not measured.
 * Namespaces: `op.place_recording`, `cmd.record` / `cmd.voiceOver`, `error.code.*` of the routes (disk_full is phoneDrop.ts's),
 * `capture.*` (the shared lines: names, honest states, toast; the dialog's and bar's own layout strings are W3's
 * apps/web/src/editor/capture/capture.strings.ts).
 * Also here: HE_CAPTURE, the Hebrew of every refusal of place_recording (core CAPTURE_REFUSALS) and of the recording routes
 * (RECORDING_API), each with the next step; packages/evals/src/capture-wording.test.ts keeps them in step.
 */
export const CAPTURE_HE = {
  'op.place_recording': 'הנחת הקלטה בציר הזמן', 'cmd.record': 'הקלטה…', 'cmd.voiceOver': 'קריינות על הסרט',
  'error.code.recording_not_built': 'ההקלטה לתוך העורך עוד לא נבנתה בגרסה הזו', 'error.code.not_a_recording': 'זו אינה הקלטה',
  'error.code.not_your_recording': 'את ההקלטה הזו התחיל מישהו אחר', 'error.code.recording_closed': 'ההקלטה כבר הסתיימה',
  'error.code.part_out_of_order': 'חלק של ההקלטה הגיע שלא לפי הסדר', 'error.code.part_busy': 'חלק קודם של ההקלטה עוד נשמר',
  'error.code.part_resend_differs': 'חלק של ההקלטה נשלח שוב עם תוכן אחר', 'error.code.part_too_large': 'חלק של ההקלטה גדול מדי',
  'error.code.recording_cap_reached': 'ההקלטה הגיעה לגודל המרבי שהשרת מקבל; מה שהוקלט נשמר',
  'error.code.recording_parts_missing': 'אף חלק של ההקלטה לא הגיע לשרת; שום דבר לא נשמר',
  'error.code.recording_empty': 'בהקלטה אין קול ואין תמונה; שום דבר לא יובא',
  'capture.name': 'הקלטה', 'capture.screen': 'מסך', 'capture.camera': 'מצלמה', 'capture.screenAndCamera': 'מסך ומצלמה',
  'capture.computerSound': 'קול המחשב', 'capture.microphone': 'מיקרופון', 'capture.countdown': 'ספירה לאחור', 'capture.start': 'התחלה',
  'capture.stop': 'עצירה', 'capture.discard': 'מחיקת ההקלטה', 'capture.voiceOver': 'קריינות על הסרט',
  'capture.filmWhile': 'הסרט בזמן ההקלטה', 'capture.filmNormal': 'רגיל', 'capture.filmMuted': 'מושתק',
  'capture.latencyStated': 'עיכוב לפי הדפדפן (לא נמדד): {ms} מ״ש',
  'capture.minutesFit': 'מקום לכ־{n} דקות הקלטה בדיסק הזה (הערכה)', 'capture.minutesUnknown': 'אי אפשר לדעת כמה מקום יש בדיסק הזה',
  'capture.recordingBar': 'מקליט {time} · נשמר {size}', 'capture.savedOnDisk': 'ההקלטה שמורה בדיסק; אפשר להמשיך לעבוד',
  'capture.remaining': 'נותרו כ־{n} דקות (לפי הקצב עד עכשיו)', 'capture.remainingShort': 'נותרה פחות מדקה (לפי הקצב עד עכשיו)',
  'capture.placed': 'הוקלט והונח בציר הזמן, מעל הסרט · ביטול',
  'capture.denied': 'הדפדפן לא קיבל רשות ל{what}. אפשר לאשר בסמל המנעול שליד הכתובת, ואז לנסות שוב.',
  'capture.busy': 'המצלמה תפוסה בתוכנה אחרת או חסומה בהגדרות הפרטיות של Windows.',
  'capture.noDevice': 'הדפדפן לא מצא התקן של {what}. חברו התקן או בחרו אותו בהגדרות של Windows, ואז נסו שוב.',
  'capture.noComputerSound': 'קול המחשב לא נכלל: בחלון השיתוף צריך לסמן שיתוף אודיו (במסך שלם או בכרטיסייה בלבד). ההקלטה נמשכת בלי קול המחשב.',
  'capture.noCodec': 'הדפדפן הזה לא יודע להקליט וידאו. אפשר להקליט בתוכנה אחרת ולייבא את הקובץ.',
  'capture.insecure': 'ההקלטה עובדת רק בכתובת localhost או 127.0.0.1 של המחשב הזה.',
  'capture.noApi': 'הדפדפן הזה לא תומך בהקלטת מסך.',
  'capture.interrupted': 'ההקלטה נקטעה; מה שהגיע עד {time} נשמר.',
  'capture.backlogWarn': 'השמירה למחשב מאחרת; ההקלטה נמשכת',
  'capture.backlogStop': 'השמירה למחשב לא עמדה בקצב, ולכן ההקלטה נעצרה; מה שהוקלט נשמר',
  'capture.capReached': 'ההקלטה הגיעה לגודל המרבי שהשרת מקבל ונעצרה; מה שהוקלט נשמר',
  'capture.diskFull': 'הדיסק התמלא; מה שהוקלט עד כאן נשמר',
  'capture.transportEnded': 'ההקלטה הסתיימה כי הניגון נעצר או קפץ',
  'capture.echo': 'בלי אוזניות, קול הסרט ייכנס להקלטה',
  'capture.notBuilt': 'ההקלטה לתוך העורך עוד לא נבנתה בגרסה הזו',
  'capture.nothingToPlay': 'אין עדיין מה לנגן: הוסיפו קטע לציר הזמן, ואז הקליטו קריינות', 'capture.noDocument': 'פתחו פרויקט קודם',
} as const;

export const CAPTURE_EN: Record<keyof typeof CAPTURE_HE, string> = {
  'op.place_recording': 'Placed recording on the timeline', 'cmd.record': 'Record…', 'cmd.voiceOver': 'Voice-over',
  'error.code.recording_not_built': 'Recording into the editor is not built in this build yet', 'error.code.not_a_recording': 'This is not a recording',
  'error.code.not_your_recording': 'Someone else started this recording', 'error.code.recording_closed': 'The recording has already ended',
  'error.code.part_out_of_order': 'A part of the recording arrived out of order', 'error.code.part_busy': 'An earlier part of the recording is still being saved',
  'error.code.part_resend_differs': 'A part of the recording was sent again with other content', 'error.code.part_too_large': 'A part of the recording is too large',
  'error.code.recording_cap_reached': 'The recording reached the largest size this server accepts; what was recorded is kept',
  'error.code.recording_parts_missing': 'No part of the recording reached the server; nothing was kept',
  'error.code.recording_empty': 'The recording holds no sound or picture; nothing was imported',
  'capture.name': 'Record', 'capture.screen': 'Screen', 'capture.camera': 'Camera', 'capture.screenAndCamera': 'Screen and camera',
  'capture.computerSound': 'Computer sound', 'capture.microphone': 'Microphone', 'capture.countdown': 'Countdown', 'capture.start': 'Start',
  'capture.stop': 'Stop', 'capture.discard': 'Discard recording', 'capture.voiceOver': 'Voice-over',
  'capture.filmWhile': 'Film while recording', 'capture.filmNormal': 'Normal', 'capture.filmMuted': 'Muted',
  'capture.latencyStated': 'Delay as the browser states it (not measured): {ms} ms',
  'capture.minutesFit': 'Room for about {n} minutes of recording on this disk (estimate)', 'capture.minutesUnknown': 'The free space on this disk cannot be read',
  'capture.recordingBar': 'Recording {time} · saved {size}', 'capture.savedOnDisk': 'The recording is saved on disk; you can keep working',
  'capture.remaining': 'About {n} minutes left (at the pace so far)', 'capture.remainingShort': 'Less than a minute left (at the pace so far)',
  'capture.placed': 'Recorded and placed on the timeline, above the film · Undo',
  'capture.denied': 'The browser was not allowed to use the {what}. Allow it from the lock icon beside the address, then try again.',
  'capture.busy': 'The camera is in use by another program or blocked in Windows privacy settings.',
  'capture.noDevice': 'The browser found no {what} device. Connect one or choose it in the Windows settings, then try again.',
  'capture.noComputerSound': 'Computer sound was not included: tick "Share audio" in the sharing window (a whole screen or a tab only). Recording continues without computer sound.',
  'capture.noCodec': 'This browser cannot record video. Record in another program and import the file.',
  'capture.insecure': 'Recording works only at this computer\'s localhost or 127.0.0.1 address.',
  'capture.noApi': 'This browser does not support screen recording.',
  'capture.interrupted': 'The recording was cut off; what arrived up to {time} was kept.',
  'capture.backlogWarn': 'Saving to the computer is falling behind; recording continues',
  'capture.backlogStop': 'Saving to the computer could not keep up, so recording stopped; what was recorded is kept',
  'capture.capReached': 'The recording reached the largest size this server accepts and stopped; what was recorded is kept',
  'capture.diskFull': 'The disk is full; what was recorded up to here is kept',
  'capture.transportEnded': 'The recording ended because playback stopped or jumped',
  'capture.echo': 'Without headphones, the film\'s sound will get into the recording',
  'capture.notBuilt': 'Recording into the editor is not built in this build yet',
  'capture.nothingToPlay': 'Nothing to play yet: add a clip to the timeline, then record a voice-over', 'capture.noDocument': 'Open a project first',
};

type Say = [RegExp, (m: RegExpExecArray) => string][];
/** Hebrew of every refusal of place_recording and of the recording routes, recognised by the fixed English; each with the next step. */
export const HE_CAPTURE: Say = [
  // the op (core CAPTURE_REFUSALS)
  [/^place_recording: placing recordings is not built in this build yet$/, () => 'הנחת הקלטות עוד לא נבנתה בגרסה הזו. שום דבר לא השתנה; הקבצים שהוקלטו נמצאים במגירת המדיה ואפשר להניח אותם ביד'],
  [/^the role (screen|camera|voice) is listed twice \(screen, camera or voice\)$/, () => 'אותו תפקיד הופיע פעמיים (מסך, מצלמה או קול). תנו כל תפקיד פעם אחת'],
  [/^the file (\S+) does not fit the role (screen|camera|voice): screen and camera need a picture, voice needs sound$/, () => 'הקובץ הזה אינו מתאים לתפקיד: מסך ומצלמה צריכים תמונה, קול צריך צליל. בחרו קובץ וידאו למסך או למצלמה וקובץ קול לקריינות'],
  [/^picture-in-picture needs exactly one screen and one camera$/, () => 'תמונה בתמונה צריכה בדיוק מסך אחד ומצלמה אחת. הניחו בלי פריסה, או הניחו מסך ומצלמה יחד'],
  // the recording routes (core RECORDING_API)
  [/^recording into the editor is not built in this build yet$/, () => 'ההקלטה לתוך העורך עוד לא נבנתה בגרסה הזו. שום דבר לא הוקלט; אפשר להקליט בתוכנה אחרת ולייבא את הקובץ'],
  [/^job (\S+) is not a recording$/, () => 'העבודה הזו אינה הקלטה. השתמשו במזהה ההקלטה שהתקבל בפתיחתה'],
  [/^this recording was started by another credential$/, () => 'את ההקלטה הזו התחיל מישהו אחר. רק מי שהתחיל אותה (או הבעלים) שולח, מסיים או מוחק אותה'],
  [/^the recording is already (\S+)$/, () => 'ההקלטה כבר הסתיימה. התחילו הקלטה חדשה; מה שהגיע עד אז נשמר'],
  [/^parts arrive in order; the next one expected is (\d+)$/, (m) => `חלקי ההקלטה מגיעים לפי הסדר; החלק הבא שמחכים לו הוא ${m[1]}. שלחו חלק אחד בכל פעם, לפי הסדר`],
  [/^another part of this recording is still being written$/, () => 'חלק קודם של ההקלטה עוד נשמר. חכו לתשובה עליו ושלחו שוב'],
  [/^part (\d+) was already written with other bytes$/, () => 'החלק הזה כבר נשמר עם תוכן אחר. שלחו את החלק הבא'],
  [/^a part is at most (\d+) bytes$/, () => 'חלק של ההקלטה גדול מדי. שלחו קטעים קצרים יותר (הדף מקליט קטעים של שתי שניות)'],
  [/^the recording reached this server's upload limit of (\d+) bytes; what was recorded up to here is kept$/, () => 'ההקלטה הגיעה לגודל המרבי שהשרת מקבל; מה שהוקלט עד כאן נשמר ומיובא. הקליטו את ההמשך כהקלטה חדשה, או הגדילו את PF_MAX_UPLOAD_BYTES'],
  [/^the disk is full; what was recorded up to here is kept$/, () => 'הדיסק התמלא; מה שהוקלט עד כאן נשמר ומיובא. פנו מקום בדיסק לפני שמקליטים שוב'],
  [/^the recording holds no sound or picture; nothing was imported$/, () => 'בהקלטה אין קול ואין תמונה, ולכן שום דבר לא יובא. בדקו שהמיקרופון, המסך או המצלמה נבחרו ומעבירים אות, והקליטו שוב'],
  [/^the page sent (\d+) parts but none reached the server; nothing was kept$/, (m) => `הדף שלח ${m[1]} חלקים אבל אף אחד מהם לא הגיע לשרת, ולכן שום דבר לא נשמר. הקליטו שוב`],
];
