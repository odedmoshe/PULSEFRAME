/**
 * «הקלטה» — the dialog's and bars' own layout strings (wave 8 capture), Hebrew first, plural address, never gendered. LEAD seed of the
 * pre-pass; W3 owns this file after it and may add keys (both languages; capture.strings.test.ts keeps them in step). The shared lines
 * (names, honest states, the toast, the latency label, route errors) are i18n `capture.*` (packages/i18n/src/capture.ts). The transport
 * stays left to right; times and sizes are isolated (<bdi>) by the components. Nothing calls a take good or in sync.
 */
export interface CaptureStrings {
  menuItem: string; dialogTitle: string; close: string; cancel: string;
  modeHint: { screen: string; camera: string; 'screen-camera': string };
  rateLabel: string; rate(n: 30 | 60): string;
  countdownAria(n: number): string; escCancels: string;
  barLabel: string; voiceOverBarLabel: string;
  layoutCorner: string;
}
const HE: CaptureStrings = {
  menuItem: 'הקלטה…', dialogTitle: 'הקלטה', close: 'סגירה', cancel: 'ביטול',
  modeHint: { screen: 'כל המסך, חלון או כרטיסייה', camera: 'המצלמה של המחשב', 'screen-camera': 'המסך, והמצלמה בחלון קטן בפינה' },
  rateLabel: 'תמונות בשנייה (מסך)', rate: (n) => `${n} תמונות בשנייה`,
  countdownAria: (n) => `ההקלטה מתחילה בעוד ${n}`, escCancels: 'Esc מבטל',
  barLabel: 'הקלטה פעילה', voiceOverBarLabel: 'קריינות פעילה',
  layoutCorner: 'המצלמה בפינה השמאלית התחתונה; אפשר להזיז אחר כך',
};
const EN: CaptureStrings = {
  menuItem: 'Record…', dialogTitle: 'Record', close: 'Close', cancel: 'Cancel',
  modeHint: { screen: 'The whole screen, a window or a tab', camera: 'This computer\'s camera', 'screen-camera': 'The screen, with the camera in a small corner window' },
  rateLabel: 'Frames per second (screen)', rate: (n) => `${n} frames per second`,
  countdownAria: (n) => `Recording starts in ${n}`, escCancels: 'Esc cancels',
  barLabel: 'Recording', voiceOverBarLabel: 'Voice-over recording',
  layoutCorner: 'The camera is in the bottom-right corner; you can move it later',
};
export const captureStrings = (lang: 'he' | 'en'): CaptureStrings => (lang === 'he' ? HE : EN);
