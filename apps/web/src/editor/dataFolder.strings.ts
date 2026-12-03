/** Words of the data folder row in Settings › storage (kept here so the shared dictionaries stay untouched). Hebrew in the plural, no gendered forms. */
import { formatSize } from './backupSettings.strings.ts';

export type VolumeReason = 'no_journal' | 'network' | 'memory' | 'removable';
const he = {
  title: 'תיקיית הנתונים',
  path: 'מיקום', free: 'פנוי בכונן', tmp: 'קבצים זמניים', exports: 'ייצואים שהסתיימו',
  files: (n: number) => (n === 1 ? 'קובץ אחד' : `${n} קבצים`),
  olderThan: 'אילו ייצואים', days: (n: number) => (n === 0 ? 'כל הייצואים שהסתיימו' : n === 1 ? 'בני יום ומעלה' : `בני ${n} ימים ומעלה`),
  cleanTmp: 'קבצים זמניים שנשארו', cleanExports: 'ייצואים ישנים',
  plan: (n: number, bytes: number) => (n === 0 ? 'אין כרגע מה לנקות לפי הבחירה הזאת.' : `ינוקו ${n === 1 ? 'פריט אחד' : `${n} פריטים`}, בערך ${formatSize(bytes)}.`),
  planNote: 'קובצי המדיה של הפרויקטים לא נמחקים כאן. גם עבודה שעדיין רצה, ייצוא שעדיין נכתב, וקבצים זמניים מהשעות האחרונות נשארים.',
  clean: 'ניקוי', cleaning: 'מנקים…',
  done: (bytes: number, free: number | null) => `פונו ${formatSize(bytes)}.${free === null ? '' : ` פנוי עכשיו: ${formatSize(free)}.`}`,
  unknownFree: 'לא ידוע',
  warn: {
    no_journal: 'הכונן של תיקיית הנתונים מאורגן במערכת קבצים בלי יומן (exFAT או FAT). הפסקת חשמל או ניתוק באמצע כתיבה עלולים לפגוע בקבצים. עדיף להעביר את תיקיית הנתונים לכונן NTFS פנימי.',
    network: 'תיקיית הנתונים נמצאת בתיקיית רשת. ניתוק הרשת באמצע עבודה עלול לפגוע בפרויקטים, והכול יהיה איטי יותר. עדיף כונן מקומי.',
    memory: 'תיקיית הנתונים נמצאת בזיכרון בלבד, והיא תימחק בהפעלה מחדש של המחשב. עדיף כונן מקומי.',
    removable: 'תיקיית הנתונים נמצאת בכונן נשלף. ניתוק באמצע עבודה עלול לפגוע בפרויקטים.',
  } satisfies Record<VolumeReason, string>,
  fsKind: (fs: string) => `מערכת הקבצים: ${fs}`,
  fsUnknown: 'לא ניתן לדעת מכאן איזו מערכת קבצים יש בכונן הזה.',
};
const en: typeof he = {
  title: 'Data folder',
  path: 'Location', free: 'Free on the drive', tmp: 'Temporary files', exports: 'Finished exports',
  files: (n: number) => (n === 1 ? 'one file' : `${n} files`),
  olderThan: 'Which exports', days: (n: number) => (n === 0 ? 'All finished exports' : n === 1 ? 'One day old or more' : `${n} days old or more`),
  cleanTmp: 'Leftover temporary files', cleanExports: 'Old exports',
  plan: (n: number, bytes: number) => (n === 0 ? 'Nothing to clean with this choice right now.' : `${n === 1 ? 'One item' : `${n} items`} will be cleaned, about ${formatSize(bytes)}.`),
  planNote: 'The projects\' media files are never deleted here. Work still running, an export still being written and temporary files from the last few hours stay too.',
  clean: 'Clean', cleaning: 'Cleaning…',
  done: (bytes: number, free: number | null) => `Freed ${formatSize(bytes)}.${free === null ? '' : ` Free now: ${formatSize(free)}.`}`,
  unknownFree: 'unknown',
  warn: {
    no_journal: 'The data folder\'s drive uses a file system without a journal (exFAT or FAT). A power cut or unplugging during a write can damage files. An internal NTFS drive is better for the data folder.',
    network: 'The data folder is on a network folder. If the network drops during work, projects can be damaged, and everything is slower. A local drive is better.',
    memory: 'The data folder is in memory only and is erased when the computer restarts. A local drive is better.',
    removable: 'The data folder is on a removable drive. Unplugging it during work can damage projects.',
  },
  fsKind: (fs: string) => `File system: ${fs}`,
  fsUnknown: 'Which file system this drive has cannot be told from here.',
};
export const DATA_FOLDER_STRINGS = { he, en } as const;
export const DATA_FOLDER_AGES = [0, 1, 7, 30, 90] as const;
