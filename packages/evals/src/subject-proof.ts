/**
 * proof:subject — «עקבו אחרי הדמות» end to end (wave 8 subject, shape A). PRE-PASS STUB: the checks the lead kept (decisions 2026-12-02:
 * plan §5 checks 1–8 and 12–16; 9–11 and 17 belong to the cut detect job; check 12 keeps only "the plan route works with hand tracks and
 * the centre"). Runs against the REAL server (startServer({ port: 0 })) and, for 13–15, the BUILT editor in headless Chromium
 * (subject-proof.ui.ts, W3). W2 writes this file's server checks.
 *
 * Fixtures (verifier C9 — never widen a tolerance instead): made by ffmpeg at proof time, deleted after, under 2 MB in total.
 * (A) 1920×1080, 30 fps, 3 s: a white disc of radius 60 on a fixed noise texture, centre u 0.35 → 0.65 over 3 s (0.32 frame widths a
 * second in 9:16 cover, |target| ≤ 0.47 — inside the 0.6 limit and the 1.08 clamp). (C) 1080×1920 with v 0.35 → 0.65 for the y check.
 * The planner checks set the track EXACTLY with edit_motion_track (≤ 500 samples, MAX_SET_SAMPLES) from the known disc centres; the real
 * tracking job runs in its own check, so a tracker miss is never read as a planner failure.
 * One sample per run; nothing is called good or smooth; nobody has looked at it. Run through /home/user/PULSEFRAME/.artifacts/heavy.
 * Until the op, the planner and the interface are built it prints every check as todo and exits 2. Evidence: docs/evidence/subject-proof.json.
 */
import { SUBJECT_OPS_BUILT, SUBJECT_PLAN_BUILT } from '@pulseframe/core';
import { SUBJECT_UI_BUILT } from '../../../apps/web/src/editor/subject/subject.contract.ts';

export const SUBJECT_PROOF_CHECKS = [
  '1 set_variant_keyframes sets, clears (per property and keys null) and one undo restores exactly; the master document and the other formats are byte-unchanged',
  '2 a format without the field projects byte-identically to before (projectVariant over the phase12 fixtures, hashes recorded before the change)',
  '3 format x/y keys replace the master x/y keys in that format only; the master\'s scale keys still apply when the format does not key scale',
  '4 a split at a frame inside a keyed clip leaves the format\'s render_frame stills at 3 frames before and after the split byte-identical; the same for a start trim, insert_gap and cut_range',
  '5 (A) in a 9:16 format, the plan from the exact track: in 10 rendered stills after the first 0.5 s the disc centre found by threshold lies within (dead zone + 2 %) of the frame centre',
  '6 no rendered still of check 5 shows the project fill colour in its outer 2 px columns (the clamp holds)',
  '7 |Δx| between successive frames of the projected keys ≤ maxSpeed/fps + ε (the shorts planner\'s numbers)',
  '8 (C) in a 16:9 cover format follows on y (check 5 on the vertical axis)',
  '12 the plan route answers with hand tracks and with the centre (no motion track: clip_centred, centred stills); a rotated clip and a clip with follow are skipped with their warnings, the rest planned',
  '13 the paused editor preview of a keyed 9:16 frame equals render_frame byte for byte (the existing parity read)',
  '14 an exported 9:16 MP4: three frames within the existing export tolerance of their stills',
  '15 UI: «עקבו אחרי הדמות» commits ONE transaction and one Ctrl+Z restores; the key strip in the format view shows the format\'s keys (read-only); TWO successive drags of the picture at two playhead frames each add one key (C6: the planned keys survive both); «ביטול העקיבה» clears them; keyboard path Tab to the row, Enter; RTL row start on the right',
  '16 MCP: plan_format_reframe + apply_transaction give the same document as the UI path for the same body',
  'T the real tracking job on (A) from a click at frame 0, then the plan: reported (frames, usable samples), not gated on the tracker',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = SUBJECT_OPS_BUILT && SUBJECT_PLAN_BUILT && SUBJECT_UI_BUILT;
  for (const c of SUBJECT_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:subject — blocked: following the subject in a format is not built in this build (${SUBJECT_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:subject: the checks are named but not written yet (W2, W3)'); process.exit(1);
}

/** Checks 13 and 15 (headless Chromium; W3): the runner that W2 writes calls SUBJECT_PROOF_UI.checks[13|15]() and SUBJECT_PROOF_UI.teardown(). */
export { SUBJECT_PROOF_UI } from './subject-proof.ui.ts';
