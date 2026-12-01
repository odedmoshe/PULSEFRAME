/**
 * proof:engines — «מנועים» end to end (wave 8 engines, round 1). PRE-PASS STUB: the checks are named here, in order (engines-plan.md §5
 * as corrected by engines-verify.md C1–C18 and the cut list), as W2 writes them from the contract only (fixtures made by ffmpeg at proof
 * time, small, deleted after; the labelled stand-in packages/evals/fixtures/engines/standin.py from W1) and W1's runner makes them pass.
 * Until ENGINE_BUILT.runner and ENGINE_BUILT.routes it prints every check as todo and exits 2 (blocked: not built). Needs `pnpm build`.
 * The server starts on port 0 with PF_ENGINES_TEST=1 and PF_ENGINES_DIR under a folder whose path holds a space and Hebrew letters.
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/engines-proof.json; the stills of checks 2, 4 and 19 are
 * written for the integrator to look at (nothing is claimed about how they look).
 * Never downloads anything: check 22 (yt-dlp) runs only when PF_YTDLP_PATH names a binary, and is reported as skipped otherwise.
 */
import { ENGINE_BUILT } from '@pulseframe/core';

export const ENGINES_PROOF_CHECKS = [
  '1 list_engines: ffmpeg ready with its version and a 64-hex digest of the binary that runs (absolute path); yt-dlp not_installed with where the editor looks (unless PF_YTDLP_PATH); manim/blender/remotion/hyperframes planned; test.stand-in labelled «מנוע בדיקה — לא אמיתי» and present only with PF_ENGINES_TEST=1',
  '2 graph mode showwaves over the fixture\'s sound (recipe engines.waveform) → succeeded; VP9 with hasAlpha, frames = expect.frames, not empty; three stills written',
  '3 then.place as an AGENT credential (open mode) → one new transaction committed as that agent; undo removes asset, track and clip; redo restores them byte-identically',
  '4 the ASS recipe with a Hebrew ASS file and {font: Heebo} staged into fonts/ (ass=in/subs.ass:alpha=1:shaping=complex:fontsdir=fonts) → non-empty pixels in the text box region; the run folder path held Hebrew and a space',
  '5 argv mode hqdn3d copy (recipe engines.denoise) with then.replaceClipId on a camera clip with linked sound → the picture clip shows the new file, same place and length; its sound clip follows when the output has sound (C2)',
  '6 a command that exits 1 → failed engine_exit with the last 20 log lines; the log blob kept 7 days; nothing imported; revision unchanged',
  '7 declared output missing → engine_output_missing; junk bytes as .mp4 → engine_output_invalid; a fully transparent video → engine_output_empty; an opaque all-black plate and digital silence SUCCEED with engine_black / engine_silent and their numbers (C12)',
  '8 the stand-in sleeps 30 s with seconds 5 → engine_timeout within 8 s; its grandchild pid is gone (/proc/<pid>); pid and start time were in pid.json and the job row (C5)',
  '9 cancel during a run (REST /jobs/:id/cancel and MCP cancel_job) → canceled; process group gone; in/ out/ tmp/ home/ fonts/ removed; log kept; capabilities.cancel never called (C14c)',
  '10 environment: the stand-in\'s printed environment has no PF_ name and no token value; HOME/TMP/APPDATA inside the run folder; XDG_CACHE_HOME in the persistent cache (C10)',
  '11 the stand-in overwrites in/src.mp4 → the source blob\'s sha256 is unchanged (inputs are copies)',
  '12 a server restart during a run → engine_restarted; no process left (the recorded pid with its start time is killed); not re-run',
  '13 re-make: GET recipe, change the colour in the graph, run with then.replaceAssetId → both clips that showed the old file (one in a second sequence, one a camera clip with linked sound) show the new; one undo restores both',
  '14 made from (C1): showwaves over a synthetic library-recorded NC sound → the credit line and the non-commercial mark appear; a shared archive leaves the engine copy out; a cut by the recording\'s times names it untimed_copy',
  '15 input copies deleted on success (C6): the run folder holds only the log until it is stored; EXDEV (another drive) handled by copy-while-hashing into the data tmp then putBlob (unit test, named here)',
  '16 output and log routes (C14d): never text/html or SVG; nosniff; json as an attachment; a .html output declared as video answers application/octet-stream as an attachment',
  '17 guarded mode: an agent credential is refused 403 engines_guarded on run, link and apply; the owner runs; open mode: the agent runs and places, and the history entry\'s actor is the agent',
  '18 a strobing graph (black/white each frame) → succeeded with engine_flash and its rates over black and over white',
  '19 view_engine_run returns the report, the last log lines (which include the substituted argv) and the stills as images to the submitter; 403 engine_not_yours to another agent in guarded mode',
  '20 scan warnings: an argv naming /etc/hostname, a ../../blobs path, C:/x and a graph with movie= produce engine_path / engine_scan warnings with offsets and still run (C15)',
  '21 an argv output with variable frame rate is conformed inside the job before success (engine_conformed) or fails engine_output_needs_conform with the reasons (C13)',
  '22 yt-dlp (only with PF_YTDLP_PATH): detected version and digest; a link to 127.0.0.1 refused engine_link_address; NO network download is made by the proof',
  '23 script mode: the labelled stand-in writes its declared outputs through the same runner; extra files → engine_extra_files, not imported',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = ENGINE_BUILT.runner && ENGINE_BUILT.routes;
  for (const c of ENGINES_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:engines — blocked: the runner and the routes are not built in this build (${ENGINES_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:engines: the checks are named but not written yet (W2)'); process.exit(1);
}
