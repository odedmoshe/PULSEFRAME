/**
 * «הקלטה» — the dialog's and bars' own layout strings (wave 8 capture), Hebrew first, plural address, never gendered. LEAD seed of the
 * pre-pass; W3 owns this file after it and may add keys (both languages; capture.strings.test.ts keeps them in step). The shared lines
 * (names, honest states, the toast, the latency label, route errors) are i18n `capture.*` (packages/i18n/src/capture.ts). The transport
 * stays left to right; times and sizes are isolated (<bdi>) by the components. Nothing calls a take good or in sync.
 */
export interface CaptureStrings {
  menuItem: string; dialogTitle: string; close: string; cancel: string;
  modeHint: { screen: string; camera: string; 'screen-camera': string };
  modeLabel: string; soundLabel: string;
  rateLabel: string; rate(n: 30 | 60): string;
  countdownAria(n: number): string; escCancels: string;
  barLabel: string; voiceOverBarLabel: string;
  layoutCorner: string;
  /** the dialog's lines (W3 additions) */
  voiceOverTitle: string; voiceOverIntro: string; startVoiceOver: string; askingBrowser: string; preparing: string;
  previewLabel: string; previewOff: string; roomChecking: string;
  /** the bar and what follows the stop */
  barSaved: string; barTime: string; stopKeepsHint: string; stopAria: string; discardAria: string;
  stopping: string; waitingFiles: string; placing: string; placeFailed: string; importFailed: string; notPlaced: string; nothingToPlace: string;
  filmWhileLabel: string; echoOnce: string;
  /** a count of takes in the line that follows the stop: «שלוש הקלטות» is not needed, the line names the number */
  takesSaved(n: number): string;
}
const HE: CaptureStrings = {
  menuItem: 'הקלטה…', dialogTitle: 'הקלטה', close: 'סגירה', cancel: 'ביטול',
  modeHint: { screen: 'כל המסך, חלון או כרטיסייה', camera: 'המצלמה של המחשב', 'screen-camera': 'המסך, והמצלמה בחלון קטן בפינה' },
  modeLabel: 'מה מקליטים', soundLabel: 'קול',
  rateLabel: 'תמונות בשנייה (מסך)', rate: (n) => `${n} תמונות בשנייה`,
  countdownAria: (n) => `ההקלטה מתחילה בעוד ${n}`, escCancels: 'Esc מבטל',
  barLabel: 'הקלטה פעילה', voiceOverBarLabel: 'קריינות פעילה',
  layoutCorner: 'המצלמה בפינה השמאלית התחתונה; אפשר להזיז אחר כך',
  voiceOverTitle: 'קריינות על הסרט', voiceOverIntro: 'הסרט מתנגן מראש הסמן והקול נכנס לציר הזמן. כל קפיצה או עצירה של הניגון מסיימת את ההקלטה.',
  startVoiceOver: 'התחלה', askingBrowser: 'הדפדפן שואל לרשות; אפשר לאשר בחלון שנפתח', preparing: 'מכינים את ההקלטה…',
  previewLabel: 'תצוגה מקדימה של המצלמה', previewOff: 'התצוגה המקדימה תופיע אחרי שהדפדפן יקבל רשות למצלמה',
  roomChecking: 'בודקים כמה מקום יש בדיסק…',
  barSaved: 'נשמר', barTime: 'זמן', stopKeepsHint: 'Esc עוצר ושומר', stopAria: 'עצירה ושמירה של ההקלטה', discardAria: 'מחיקת ההקלטה ללא שמירה',
  stopping: 'עוצרים ושומרים את מה שהוקלט…', waitingFiles: 'ההקלטה נשמרת ומומרת בספרייה', placing: 'מניחים בציר הזמן…',
  placeFailed: 'ההקלטות שמורות בספרייה, אבל ההנחה בציר הזמן לא הצליחה. אפשר לגרור אותן מהספרייה', importFailed: 'אחת ההקלטות לא נכנסה לספרייה',
  notPlaced: 'ההקלטות שמורות בספרייה ולא הונחו בציר הזמן', nothingToPlace: 'לא הגיע מה להניח בציר הזמן',
  filmWhileLabel: 'הסרט בזמן ההקלטה', echoOnce: 'בלי אוזניות, קול הסרט ייכנס להקלטה',
  takesSaved: (n) => (n === 1 ? 'הקלטה אחת נשמרה' : `${n} הקלטות נשמרו`),
};
const EN: CaptureStrings = {
  menuItem: 'Record…', dialogTitle: 'Record', close: 'Close', cancel: 'Cancel',
  modeHint: { screen: 'The whole screen, a window or a tab', camera: 'This computer\'s camera', 'screen-camera': 'The screen, with the camera in a small corner window' },
  modeLabel: 'What to record', soundLabel: 'Sound',
  rateLabel: 'Frames per second (screen)', rate: (n) => `${n} frames per second`,
  countdownAria: (n) => `Recording starts in ${n}`, escCancels: 'Esc cancels',
  barLabel: 'Recording', voiceOverBarLabel: 'Voice-over recording',
  layoutCorner: 'The camera is in the bottom-right corner; you can move it later',
  voiceOverTitle: 'Voice-over', voiceOverIntro: 'The film plays from the playhead and your voice goes onto the timeline. Any jump or stop of playback ends the recording.',
  startVoiceOver: 'Start', askingBrowser: 'The browser is asking for permission; allow it in the window that opened', preparing: 'Preparing the recording…',
  previewLabel: 'Camera preview', previewOff: 'The preview appears once the browser allows the camera',
  roomChecking: 'Checking how much room the disk has…',
  barSaved: 'saved', barTime: 'time', stopKeepsHint: 'Esc stops and keeps', stopAria: 'Stop and keep the recording', discardAria: 'Discard the recording without keeping it',
  stopping: 'Stopping and saving what was recorded…', waitingFiles: 'The recording is being saved and converted in the library', placing: 'Placing on the timeline…',
  placeFailed: 'The recordings are in the library, but placing them on the timeline did not work. You can drag them from the library', importFailed: 'One of the recordings did not get into the library',
  notPlaced: 'The recordings are in the library and were not placed on the timeline', nothingToPlace: 'Nothing arrived to place on the timeline',
  filmWhileLabel: 'Film while recording', echoOnce: 'Without headphones, the film\'s sound will get into the recording',
  takesSaved: (n) => (n === 1 ? 'One recording saved' : `${n} recordings saved`),
};
export const captureStrings = (lang: 'he' | 'en'): CaptureStrings => (lang === 'he' ? HE : EN);
