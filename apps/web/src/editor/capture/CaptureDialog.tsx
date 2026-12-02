/**
 * «הקלטה» — the dialog, the countdown and the recording bar (wave 8 capture). Mounted by ONE pre-pass line in Transport.tsx (CaptureHost,
 * the stage) and one ImportMenu item, both only once CAPTURE_UI_BUILT, so no dead control is shown. BUILDER W3 owns this file (and the
 * other files of this folder except capture.contract.ts, captureApi.ts, capture.testids.ts and capture.open.ts, which are frozen, and the
 * engines, which are W2's) after the pre-pass. What W3 builds: plan §3.6 as cut by the lead (no pause, no «שקט יותר», no latency
 * measurement): a modal dialog (focus trap; Esc closes and releases) with three radio cards (arrows), «קול המחשב» and «מיקרופון», the
 * screen rate 30/60, «ספירה לאחור», the minutes-that-fit line from GET …/imports room (core recordingMinutesThatFit, an estimate; never
 * blocks), «התחלה» (Enter); the 3-2-1 overlay (Esc cancels with tracks released); the bar in the stage header (role status: time, saved,
 * warnings, «עצירה», «מחיקת ההקלטה»; Esc = stop and keep); placement through Editor.commit(place_recording) when every import job of the
 * session succeeds (story.logic.ts savedJob pattern), layout by UI language (he: layout.pip-bottom-left, en: layout.pip-bottom-right),
 * laneNames in the UI language, the toast i18n capture.placed; honest states (i18n capture.*).
 */
import type { ReactElement } from 'react';

/** True once W3 has built the interface (the mounts, the test ids test and the proof read it). */
export const CAPTURE_UI_BUILT: boolean = false;

/** Everything of «הקלטה» that lives on the stage: the dialog, the countdown and the bars. Listens to capture.open.ts. */
export function CaptureHost(): ReactElement | null {
  return null;
}
