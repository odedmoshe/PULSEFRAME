/**
 * The words of «מנועים» in the interface (wave 8 engines, W3). The shared words live in packages/i18n/src/engines.ts (`engines.*`, read
 * only here); the interface words that file lacks are the `ui.*` rows below, Hebrew and English with the same keys (plural Hebrew
 * address, no gendered forms). Nothing here calls a result good, sharp or safe: nobody has watched an engine result.
 */
import { dictionaries, type Lang } from '@pulseframe/i18n';

export const ENGINES_UI_HE = {
  'ui.loading': 'טוענים את המנועים…',
  'ui.loadFailed': 'אי אפשר לטעון את המנועים. בדקו שהעורך מחובר לשרת ונסו שוב',
  'ui.notBuilt': 'המנועים עוד לא מחוברים בגרסה הזו של השרת. שום דבר לא שונה — עדכנו את העורך ונסו שוב',
  'ui.noEngines': 'אין מנועים ברשימה',
  'ui.retry': 'לנסות שוב',
  'ui.engineRow': 'מנוע {name}',
  'ui.problem': 'מה שהמנוע הדפיס: {text}',
  'ui.notFound': 'לא נמצא בנתיב: {path}',
  'ui.pathLabel': 'נתיב',
  'ui.licenceLine': 'רישיון: {name}',
  'ui.licenceRead': 'נקרא ב־{date}',
  'ui.invalid': 'הערך בשדה «{label}» לא תקין: {why}',
  'ui.invalidColour': 'צבע בצורת #rrggbb',
  'ui.invalidNumber': 'מספר בין {min} ל־{max}',
  'ui.invalidLong': 'עד {max} תווים',
  'ui.noProject': 'אין פרויקט פתוח. פתחו פרויקט ונסו שוב',
  'ui.recipesNone': 'אין מתכונים מוכנים בגרסה הזו. אפשר לכתוב פקודה משלכם בחלק «פקודה משלכם»',
  'ui.fields': 'שדות המתכון',
  'ui.inputSelected': 'קלט: {label}',
  'ui.inputText': 'טקסט: {label}',
  'ui.inputMissing': 'המתכון צריך את «{label}». בחרו קליפ בציר ופתחו שוב את החלון',
  'ui.customCommand': 'הפקודה',
  'ui.customKind': 'סוג הפלט',
  'ui.kindVideo': 'וידאו (mp4)', 'ui.kindAudio': 'צליל (wav)', 'ui.kindImage': 'תמונה (png)',
  'ui.customNeedsOut': 'כתבו בפקודה לפחות פלט אחד, למשל {out:main}',
  'ui.customEmpty': 'כתבו את הפקודה',
  'ui.customUsesClip': 'הקלט {in:clip} הוא הקליפ שבחרתם בציר',
  'ui.customNoClip': 'הפקודה מזכירה {in:clip} אבל לא נבחר קליפ בציר',
  'ui.customUnknownIn': 'הקלט {name} לא מוכר כאן. בחלון הזה רק {in:clip} קיים',
  'ui.customQuote': 'מרכאה שלא נסגרה בפקודה',
  'ui.customOverrides': 'כשיש כאן פקודה, היא רצה במקום המתכון שנבחר',
  'ui.seconds': 'מגבלת זמן (שניות)',
  'ui.starting': 'מתחילים…',
  'ui.queued': 'ממתין לתורו במחשב',
  'ui.stage.staging': 'מכינים קבצים',
  'ui.stage.checking': 'בודקים את התוצאה',
  'ui.stage.importing': 'מביאים לפרויקט',
  'ui.failedTitle': 'ההרצה לא הצליחה',
  'ui.canceled': 'ההרצה נעצרה',
  'ui.stopFailed': 'אי אפשר היה לעצור את ההרצה: {why}',
  'ui.stills': 'שלושה פריימים מהתוצאה: ראשון, אמצעי ואחרון',
  'ui.stillAlt': 'פריים {k} מתוך 3',
  'ui.outputs': 'פלטים',
  'ui.output': '{name} ({kind}, {bytes} בתים)',
  'ui.play': 'ניגון', 'ui.pause': 'השהיה',
  'ui.checks': 'מה נמדד',
  'ui.warnings': 'הערות',
  'ui.outputOne': 'הפלט', 'ui.outputN': 'פלט {n}',
  'ui.checkOutput': '{name}: {w}×{h}, {frames} פריימים',
  'ui.checkOutputAudio': '{name}: צליל, {sec} שניות',
  'ui.checkAlpha': 'שקיפות ב־{name}: {yes}',
  'ui.yes': 'יש', 'ui.no': 'אין',
  'ui.checkWaited': 'חיכה {s} שניות לתור',
  'ui.logTitle': 'יומן ההרצה',
  'ui.logLoading': 'טוענים את היומן…',
  'ui.logFailed': 'אי אפשר לטעון את היומן: {why}',
  'ui.logClose': 'סגירת היומן',
  'ui.logLabel': 'יומן ההרצה, טקסט בלבד. אפשר לגלול בחצים',
  'ui.applied': 'התוצאה הובאה לפרויקט',
  'ui.replaceNone': 'אין בציר קליפ שמראה את הקובץ הזה, ולכן אין מה להחליף',
  'ui.replaceKind': 'הקובץ שנוצר לא מתאים לקליפים שבציר (למשל תמונה במקום צליל), ולכן אין החלפה. אפשר להוסיף אותו לציר או לשמור בספרייה',
  'ui.recentNone': 'עוד לא הרצתם כאן שום דבר',
  'ui.recentRow': '{name} · {engine} · {status}',
  'ui.status.queued': 'בתור', 'ui.status.running': 'רץ', 'ui.status.succeeded': 'הסתיים', 'ui.status.failed': 'נכשל', 'ui.status.canceled': 'נעצר',
  'ui.recentOpen': 'פתיחה',
  'ui.recentAgent': 'התחיל {who}',
  'ui.linkTitle': 'ייבוא מאתר וידאו',
  'ui.linkLabel': 'כתובת דף הווידאו',
  'ui.linkPlace': 'להוסיף לציר במיקום הנגן',
  'ui.linkBad': 'כתבו כתובת שמתחילה ב־http:// או https://',
  'ui.linkStarted': 'הורדה התחילה. אפשר לעקוב אחריה ב«הרצות אחרונות»',
  'ui.linkTermsLine': 'מתנאי YouTube: {quote}',
  'ui.inspectorScript': 'הסקריפט (כתיבה משמאל לימין)',
  'ui.inspectorNone': 'אין סקריפט שמור להרצה הזו',
  'ui.inspectorMode': 'מצב: {mode}',
  'ui.inspectorEngine': 'מנוע {engine}, גרסה {v}',
  'ui.inspectorLoading': 'טוענים את המתכון…',
  'ui.inspectorFailed': 'אי אפשר לפתוח את המתכון: {why}',
  'ui.inspectorMissing': 'חסר קלט: {names}',
  'ui.inspectorStarted': 'ההרצה החדשה התחילה. כשהיא תסתיים התוצאה תחליף את הקובץ הזה בציר',
  'ui.inspectorReplaced': 'ההרצה הסתיימה והקובץ הוחלף בציר',
  'ui.inspectorWaiting': 'ההרצה רצה…',
  'ui.close': 'סגירה',
} as const;

export const ENGINES_UI_EN: Record<keyof typeof ENGINES_UI_HE, string> = {
  'ui.loading': 'Loading the engines…',
  'ui.loadFailed': 'The engines could not be loaded. Check that the editor is connected to the server and try again',
  'ui.notBuilt': 'Engines are not connected in this version of the server yet. Nothing was changed. Update the editor and try again',
  'ui.noEngines': 'There are no engines in the list',
  'ui.retry': 'Try again',
  'ui.engineRow': 'Engine {name}',
  'ui.problem': 'What the engine printed: {text}',
  'ui.notFound': 'Not found at: {path}',
  'ui.pathLabel': 'Path',
  'ui.licenceLine': 'Licence: {name}',
  'ui.licenceRead': 'read on {date}',
  'ui.invalid': 'The value in "{label}" is not valid: {why}',
  'ui.invalidColour': 'a colour like #rrggbb',
  'ui.invalidNumber': 'a number from {min} to {max}',
  'ui.invalidLong': 'up to {max} characters',
  'ui.noProject': 'No project is open. Open a project and try again',
  'ui.recipesNone': 'There are no ready recipes in this version. You can write your own command under "Your own command"',
  'ui.fields': 'Recipe fields',
  'ui.inputSelected': 'Input: {label}',
  'ui.inputText': 'Text: {label}',
  'ui.inputMissing': 'The recipe needs "{label}". Select a clip on the timeline and open this window again',
  'ui.customCommand': 'The command',
  'ui.customKind': 'Output type',
  'ui.kindVideo': 'Video (mp4)', 'ui.kindAudio': 'Sound (wav)', 'ui.kindImage': 'Picture (png)',
  'ui.customNeedsOut': 'Write at least one output in the command, for example {out:main}',
  'ui.customEmpty': 'Write the command',
  'ui.customUsesClip': 'The input {in:clip} is the clip you selected on the timeline',
  'ui.customNoClip': 'The command names {in:clip} but no clip is selected on the timeline',
  'ui.customUnknownIn': 'The input {name} is not known here. In this window only {in:clip} exists',
  'ui.customQuote': 'A quotation mark in the command is not closed',
  'ui.customOverrides': 'When a command is here, it runs instead of the recipe you chose',
  'ui.seconds': 'Time limit (seconds)',
  'ui.starting': 'Starting…',
  'ui.queued': 'Waiting its turn on this computer',
  'ui.stage.staging': 'Preparing files',
  'ui.stage.checking': 'Checking the result',
  'ui.stage.importing': 'Bringing it into the project',
  'ui.failedTitle': 'The run did not succeed',
  'ui.canceled': 'The run was stopped',
  'ui.stopFailed': 'The run could not be stopped: {why}',
  'ui.stills': 'Three frames from the result: first, middle and last',
  'ui.stillAlt': 'Frame {k} of 3',
  'ui.outputs': 'Outputs',
  'ui.output': '{name} ({kind}, {bytes} bytes)',
  'ui.play': 'Play', 'ui.pause': 'Pause',
  'ui.checks': 'What was measured',
  'ui.warnings': 'Notes',
  'ui.outputOne': 'The result', 'ui.outputN': 'Output {n}',
  'ui.checkOutput': '{name}: {w}×{h}, {frames} frames',
  'ui.checkOutputAudio': '{name}: sound, {sec} seconds',
  'ui.checkAlpha': 'Transparency in {name}: {yes}',
  'ui.yes': 'yes', 'ui.no': 'no',
  'ui.checkWaited': 'Waited {s} seconds for its turn',
  'ui.logTitle': 'Run log',
  'ui.logLoading': 'Loading the log…',
  'ui.logFailed': 'The log could not be loaded: {why}',
  'ui.logClose': 'Close the log',
  'ui.logLabel': 'The run log, plain text. Scroll with the arrow keys',
  'ui.applied': 'The result was brought into the project',
  'ui.replaceNone': 'No clip on the timeline shows this file, so there is nothing to replace',
  'ui.replaceKind': 'The new file does not fit the clips on the timeline (for example a picture in place of a sound), so there is no replace. It can be added to the timeline or kept in the library',
  'ui.recentNone': 'Nothing has been run here yet',
  'ui.recentRow': '{name} · {engine} · {status}',
  'ui.status.queued': 'queued', 'ui.status.running': 'running', 'ui.status.succeeded': 'finished', 'ui.status.failed': 'failed', 'ui.status.canceled': 'stopped',
  'ui.recentOpen': 'Open',
  'ui.recentAgent': 'started by {who}',
  'ui.linkTitle': 'Import from a video site',
  'ui.linkLabel': 'Address of the video page',
  'ui.linkPlace': 'Add to the timeline at the playhead',
  'ui.linkBad': 'Write an address that starts with http:// or https://',
  'ui.linkStarted': 'The download started. You can follow it under "Recent runs"',
  'ui.linkTermsLine': 'From the YouTube terms: {quote}',
  'ui.inspectorScript': 'The script (written left to right)',
  'ui.inspectorNone': 'No script is kept for this run',
  'ui.inspectorMode': 'Mode: {mode}',
  'ui.inspectorEngine': 'Engine {engine}, version {v}',
  'ui.inspectorLoading': 'Loading the recipe…',
  'ui.inspectorFailed': 'The recipe could not be opened: {why}',
  'ui.inspectorMissing': 'Missing input: {names}',
  'ui.inspectorStarted': 'The new run started. When it finishes, its result will replace this file on the timeline',
  'ui.inspectorReplaced': 'The run finished and the file was replaced on the timeline',
  'ui.inspectorWaiting': 'The run is going…',
  'ui.close': 'Close',
};

export type EnginesVars = Record<string, string | number>;
export type EnginesT = (key: string, vars?: EnginesVars) => string;

const table = (lang: Lang): Record<string, string> => ({ ...(dictionaries[lang] as Record<string, string>), ...((lang === 'he' ? ENGINES_UI_HE : ENGINES_UI_EN) as Record<string, string>) });
const fill = (tpl: string, vars: EnginesVars): string => tpl.replace(/\{(\w+)(?::(\w+))?\}/g, (m, k: string, sub?: string) => (sub ? m : String(vars[k] ?? m)));

/**
 * The `engines.*` words of the shared dictionary plus the `ui.*` rows above; `{name}` placeholders are filled from `vars`, while
 * `{in:name}` and `{out:name}` (command syntax, written with a colon) are left as they are.
 */
export function enginesT(lang: Lang): EnginesT {
  const d = table(lang);
  return (key, vars = {}) => fill(d[key.startsWith('ui.') ? key : `engines.${key}`] ?? d[key] ?? key, vars);
}

/** A template split into text and value parts so a component can draw each value in <bdi dir="ltr">. */
export type Part = { text: string } | { num: string };
export function enginesParts(lang: Lang, key: string, vars: EnginesVars): Part[] {
  const d = table(lang);
  const tpl = d[key.startsWith('ui.') ? key : `engines.${key}`] ?? d[key] ?? key;
  const out: Part[] = [];
  let last = 0;
  for (const m of tpl.matchAll(/\{(\w+)\}/g)) {
    if (m.index > last) out.push({ text: tpl.slice(last, m.index) });
    out.push({ num: String(vars[m[1]!] ?? m[0]) });
    last = m.index + m[0].length;
  }
  if (last < tpl.length) out.push({ text: tpl.slice(last) });
  return out;
}
export const partsText = (p: Part[]): string => p.map((x) => ('text' in x ? x.text : x.num)).join('');
