/**
 * Fixed data-testids of «הקלטה» (wave 8 capture), shared by the interface (W3) and the proof (capture-proof.ui.ts; audit:testids and the
 * a11y rows the lead adds at integration). Lead contract: W3 puts exactly these on the elements named here.
 */
export const CAPTURE_TESTIDS = {
  /** the ImportMenu item «הקלטה…» (mounted only once CAPTURE_UI_BUILT) and the transport's mic button «קריינות על הסרט» */
  menuItem: 'capture-menu-item', voiceOverButton: 'capture-voiceover-button',
  /** the dialog: the three mode cards (`capture-mode-<mode>`), the two switches, the rate control, the countdown switch, the minutes-that-fit line, «התחלה», the camera preview, the problem line */
  dialog: 'capture-dialog', mode: (mode: string) => `capture-mode-${mode}`, computerSound: 'capture-computer-sound', microphone: 'capture-microphone',
  rate: 'capture-rate', countdownSwitch: 'capture-countdown-switch', minutesFit: 'capture-minutes-fit', start: 'capture-start', preview: 'capture-preview', problem: 'capture-problem',
  /** the 3-2-1 overlay */
  countdown: 'capture-countdown',
  /** the recording bar in the stage header: time, saved bytes, warnings, «עצירה», «מחיקת ההקלטה» */
  bar: 'capture-bar', barTime: 'capture-bar-time', barSaved: 'capture-bar-saved', barWarning: 'capture-bar-warning', stop: 'capture-stop', discard: 'capture-discard',
  /** the voice-over bar: «הסרט בזמן ההקלטה» (normal / muted) and the stated latency line */
  filmWhile: 'capture-film-while', latency: 'capture-latency',
} as const;
