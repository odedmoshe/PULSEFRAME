/**
 * proof:sounddesign — «הצעות סאונד» end to end (wave 8 sounddesign). PRE-PASS STUB: the checks are named here, in order, from
 * sounddesign-plan.md §5 as corrected by sounddesign-verify.md (C2 D5a–c, C3, C5, C6 D7 with loudness and limiter absent, C8, C10's
 * replacement of D10, C11 D9 by content hash, start sample and gain; the agent proposal half of D11 cut) and the re-decision of
 * 2026-12-02 (open mode: an edit-grant agent applies, unheard placed with a warning; guarded: the old rules). W2 writes D1, D3–D8, D10,
 * D11 against the server (startServer({ port: 0 })); W3 writes D9's browser half and D13. Fixtures made at proof time and deleted after:
 * six 2 s testsrc 320x180 clips at 25 fps with a 440 Hz sine, built-in music music.calm 8 bars seed 1, a typed transcript on clip 3,
 * one element, an owner-review file written by the proof (LABELLED synthetic answers: nobody listened). Nothing is called good.
 * Until the planner, the op, the runtime and the card are built it prints every check as todo and exits 2 (blocked: not built).
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/sounddesign-proof.json.
 */
import { SOUND_DESIGN_OPS_BUILT, SOUND_DESIGN_PLAN_BUILT } from '@pulseframe/core';
import { SOUND_DESIGN_RUNTIME_BUILT } from '../../../apps/server/src/soundDesign/runtime.ts';

export const SOUND_DESIGN_PROOF_CHECKS = [
  'D1 the ten ids exist in SFX with the pinned seconds and category; the sounds route answers their peak and contentSha256 measured on this server\'s render',
  'D2 on the fixture the plan has exactly the hand-derived keys, sounds and start frames (whip → whoosh-short peaking on switchFrame(n, beatSwitchFrame); flash → shutter; title → thud; closing title → chime; freeze → shutter; element → pop; riser ends on the peak section ±1 frame); dissolve and dip get nothing',
  'D3 a 20 s fixture with 40 transitions: no two starts < 1.5 s apart, no 10 s span with > 2, total ≤ 3; skipped reasons named',
  'D4 guarded: whoosh-short answered bad → never used, the owner sentence counts the dropped; unanswered → not offered, apply 409 sound_not_heard; ok with another played → unheard. Open: the unheard sound is placed «לא הושמע» with sound_unheard in GET /open-warnings; bad still never placed',
  'D5 «קבלו הכול»: revision +1, one history entry, one undo restores the document byte-identical (canonical JSON), redo equal; D5a an asset already in the project stays after undo; D5b a new asset is removed by undo and back on redo; D5c two applies of one sound → one asset',
  'D6 sound-only server export: each accepted sound\'s onset at its planned sample (cross-correlation with the stored bytes, ±1 sample); the effects track silent elsewhere',
  'D7 with loudness and limiter absent on the proof copy (said so): each placed sound\'s sample peak in an export of the effects track alone ≤ −10 dBFS',
  'D8 under the transcript phrase the effects track is 10 dB (±0.5) lower than outside it; a partly transcribed track is not a source and is named; with no transcript no ducking is set',
  'D9 the plan computed in headless Chromium deep-equals the Node plan; the listen-in-place ghost\'s audio plan equals the committed plan after acceptance by content hash, start sample and gain',
  'D10 after a family-film or story rebuild every sound whose anchor is gone is listed cue-gone with jump-to and select-all; the rebuild does not count them as its own edits; no new sound within minGap of an old one; a sound deleted by hand is listed removed-by-hand and not offered again',
  'D11 agents: guarded — get_sound_suggestions holds no heard, recipe or booth word, apply (REST and MCP) is 403 owner_required; open — an edit-grant agent applies over MCP as one undoable step logged as itself; a propose credential is 403 insufficient_scope; the generic propose of apply_sound_suggestions is forbidden_op',
  'D12 every refusal has its Hebrew row (sounddesign-wording.test.ts), plural address, one/other count forms',
  'D13 UI (headless): the card shows the ten-sound strip while answers are missing; after ten synthetic answers the list (and lane chips if built) match D2; Space unticks a row; «קבלו הכול» leaves one undo entry; RTL rows; test ids in audit:testids',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = SOUND_DESIGN_PLAN_BUILT && SOUND_DESIGN_OPS_BUILT && SOUND_DESIGN_RUNTIME_BUILT;
  for (const c of SOUND_DESIGN_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:sounddesign — blocked: sound suggestions are not built in this build (${SOUND_DESIGN_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:sounddesign: the checks are named but not written yet (W2, W3)'); process.exit(1);
}
