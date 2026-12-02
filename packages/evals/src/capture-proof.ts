/**
 * proof:capture — «הקלטה» end to end (wave 8 capture). PRE-PASS STUB: the twelve checks the lead kept (decisions 2026-12-02; plan §5 as
 * corrected by verify C7 and C9; checks 8, 9, 12, 13 and 14 cut or moved to unit tests). Runs against the REAL server (startServer({
 * port: 0, … }), recordingsTest.idleMs 3000 — labelled proof-only) and the BUILT editor in headless Chromium launched with
 * --use-fake-ui-for-media-stream --use-fake-device-for-media-stream --auto-select-desktop-capture-source=Entire\ screen. Fixtures made at
 * proof time and deleted after (a VFR testsrc2 WebM with flash frames at known source times, a click WAV; in the page a STAND-IN screen
 * — a canvas captureStream flashing white at chosen performance times — and a STAND-IN mic clicking at the same times, both labelled).
 * W3 writes it (capture-proof.ts + capture-proof.ui.ts). One sample per run; nothing is called good or in sync; stated latency is reported,
 * never gated. Until the runtime, the op body, the engines and the interface are built it prints every check as todo and exits 2.
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/capture-proof.json.
 */
import { CAPTURE_OPS_BUILT, CAPTURE_PLACE_BUILT } from '@pulseframe/core';
import { RECORDINGS_RUNTIME_BUILT } from '../../../apps/server/src/recordings/runtime.ts';
import { CAPTURE_ENGINE_BUILT } from '../../../apps/web/src/editor/capture/capture.contract.ts';
import { CAPTURE_UI_BUILT } from '../../../apps/web/src/editor/capture/CaptureDialog.tsx';

export const CAPTURE_PROOF_CHECKS = [
  '1 the unit suites pass: capturePlace properties, place_recording (exact undo, every refusal and its wording), the recording routes (order, idempotent resend by sha256, part_busy, cap finishes and keeps, 507 keeps, discard deletes, idle limit, restart continues, adopt without a copy), the import recording branch (conform-rec-1, camera rate, need estimate, gridFit), the uploader with fakes (backlog warn/stop, retry order), the story engine endOnHidden/onBlock',
  '2 the ffmpeg VFR fixture imported with recording.rate 30/1 gives exactly round(4·30) frames and each flash on the frame the fps rule predicts; the control without the branch is NOT forced (the branch is what does it)',
  '3 fake camera 4 s take: the asset exists, conform.reasons has variable-frame-rate, the recipe is conform-rec-1, the rate is the nearest standard to the camera\'s measured rate (not the panel\'s), duration within ±0.5 s of the proof\'s wall time (reported), gridFit recorded in the import job output',
  '4 real getDisplayMedia under the flags: a screen take arrives with surface recorded; the record\'s mime is what the recorder reported (x-matroska accepted)',
  '5 sync (C9): stand-in screen + stand-in mic with the SCREEN recorder (the one carrying the flash) started 700 ms late on purpose; after place_recording the flash frame vs the click sample within ±67 ms (±2 frames at 30 fps); the control with startOffsetUs zeroed fails by ≈700 ms',
  '6 chunks survive a crash: the page closed without stop 6 s into a take; after the proof idle limit the asset exists with interrupted: true and duration ≥ 6 − 2 − 1 s',
  '7 a server restart mid-take (C7): the server process stopped and started while the page keeps recording; later parts are accepted and the take finishes COMPLETE (not interrupted), imported once',
  '10 refusal: getUserMedia overridden to throw NotAllowedError → the denied text is shown, no recording job row exists, no track is open',
  '11 release: after stop, discard and dialog close, every screen, camera and mic track has readyState ended (screen, camera, mic, voice-over)',
  '15 picture-in-picture: the render_frame still has the camera colour inside the layout window and the screen colour outside; the camera lane is directly above the screen lane; the paused preview equals render_frame (ADR-0005 parity helper)',
  '16 one Ctrl+Z removes every placed clip and the new lanes; the assets remain',
  '17 keyboard path: palette → «הקלטה…» → arrows → Enter starts → Esc during the countdown cancels with every track released; no pointer',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = CAPTURE_PLACE_BUILT && CAPTURE_OPS_BUILT && RECORDINGS_RUNTIME_BUILT && CAPTURE_ENGINE_BUILT && CAPTURE_UI_BUILT;
  for (const c of CAPTURE_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:capture — blocked: recording into the editor is not built in this build (${CAPTURE_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:capture: the checks are named but not written yet (W3)'); process.exit(1);
}
