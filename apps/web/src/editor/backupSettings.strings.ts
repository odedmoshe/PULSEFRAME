/** Words of the backup block in Settings (kept here so the shared dictionaries stay untouched). Hebrew in the plural, no gendered forms. */
export type BackupErrorCode = 'folder_missing' | 'no_space' | 'no_permission' | 'damaged' | 'other';
const he = {
  title: 'גיבוי', folder: 'תיקיית הגיבוי', folderNone: 'עוד לא נבחרה תיקייה. כדי שהגיבוי יעבוד, הקלידו נתיב מלא של תיקייה בכונן אחר.',
  folderHint: 'עדיף כונן אחר, למשל E:\\PULSEFRAME-Backups', folderFromEnv: 'התיקייה נקבעה בהגדרות השרת. בחירה כאן תחליף אותה.', save: 'שמירה',
  schedule: 'תזמון', off: 'כבוי', daily: 'כל יום', weekly: 'כל שבוע', custom: 'לפי הגדרות השרת', keep: 'כמה גיבויים נשמרים',
  keepNote: 'הישן ביותר נמחק רק אחרי שהחדש נבדק ונפתח בהצלחה.',
  lastOk: 'הגיבוי האחרון שהצליח', size: 'גודל', never: 'עוד לא בוצע גיבוי', next: 'הגיבוי הבא', now: 'גיבוי עכשיו', running: 'מגבים…',
  waiting: 'ממתינים לסיום הייצוא, ואז הגיבוי יתחיל. העריכה ממשיכה כרגיל.',
  failedPrefix: 'הגיבוי האחרון נכשל. ',
  err: {
    folder_missing: 'אי אפשר להגיע לתיקייה. בדקו שהכונן מחובר ושהנתיב נכון. הגיבוי ינסה שוב במועד הבא, או אפשר ללחוץ על «גיבוי עכשיו».',
    no_space: 'אין מקום פנוי בכונן. פנו מקום או בחרו כונן אחר. הגיבויים הקודמים נשארו.',
    no_permission: 'אין הרשאה לכתוב בתיקייה. בחרו תיקייה אחרת או בדקו את ההרשאות שלה.',
    damaged: 'ההעתק לא עבר בדיקה, ולכן לא נשמר כגיבוי תקין. הגיבויים הקודמים נשארו. נסו שוב, ואם זה חוזר בדקו את הכונן.',
    other: 'משהו השתבש בדרך. הגיבויים הקודמים נשארו. נסו שוב.',
  } satisfies Record<BackupErrorCode, string>,
  saved: 'נשמר',
};
const en: typeof he = {
  title: 'Backup', folder: 'Backup folder', folderNone: 'No folder chosen yet. For backups to work, type the full path of a folder on another drive.',
  folderHint: 'Another drive is best, for example E:\\PULSEFRAME-Backups', folderFromEnv: 'The folder was set in the server settings. Choosing one here replaces it.', save: 'Save',
  schedule: 'Schedule', off: 'Off', daily: 'Every day', weekly: 'Every week', custom: 'As set in the server settings', keep: 'Backups kept',
  keepNote: 'The oldest is deleted only after the new one has been checked and opens correctly.',
  lastOk: 'Last successful backup', size: 'Size', never: 'No backup has run yet', next: 'Next backup', now: 'Back up now', running: 'Backing up…',
  waiting: 'Waiting for the export to finish, then the backup starts. Editing carries on as usual.',
  failedPrefix: 'The last backup failed. ',
  err: {
    folder_missing: 'The folder cannot be reached. Check that the drive is connected and the path is right. The backup tries again next time, or press «Back up now».',
    no_space: 'There is no free space on the drive. Free some or choose another drive. The earlier backups were kept.',
    no_permission: 'No permission to write to the folder. Choose another folder or check its permissions.',
    damaged: 'The copy did not pass its check, so it was not kept as a good backup. The earlier backups were kept. Try again, and if it repeats check the drive.',
    other: 'Something went wrong on the way. The earlier backups were kept. Try again.',
  },
  saved: 'Saved',
};
export const BACKUP_STRINGS = { he, en };

export const backupFailureText = (lang: 'he' | 'en', code: string | null): string => {
  const S = BACKUP_STRINGS[lang];
  return S.failedPrefix + (S.err[(code ?? 'other') as BackupErrorCode] ?? S.err.other);
};
export const formatSize = (bytes: number): string => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);
