/**
 * proof:skills — «מיומנויות» end to end (wave 8 skills), against the real server (startServer, port 0), in BOTH server modes like
 * proof:teach (PF_MODE; proof-mode.ts makes it guarded unless set; `PF_MODE=open pnpm proof:skills` runs the open entry). Plan §5 as
 * corrected by skills-verify C1–C11 and the lead's cuts (no consensus distiller, no run-view draft, no import/export interface).
 * Checks 1–15: skills-proof.server.ts (W2). Check 16: W3's skills-proof.ui.ts (loaded when it is there; else the check waits).
 * Fixtures made at proof time (ffmpeg testsrc2 + sine 2 s 320x180, a still, a tone, a 25 fps project, a second data folder), deleted
 * at the end. Model calls only through a LABELLED scripted adapter wrapped in a LABELLED spy; never a real model.
 * Exit 0 only when every check passes; 1 on a failure; 2 when none failed but a check is BLOCKED or waits (never counted as a pass).
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/skills-proof.json (one entry per server mode).
 */
import fs from 'node:fs';
import path from 'node:path';

export const SKILLS_PROOF_CHECKS = [
  '1 save from a clip: three owner edits (look, gain, fades) on A → POST /skills → skills.json holds one skill with 3 parts; a word planted in A\'s title, the project id and the asset ids are absent from the file bytes',
  '2 run in the 25 fps project on two clips over REST: one revision, label "Skill skl_…", values equal to a hand-made twin; rounded lists each one-time rounding',
  '3 a dry run\'s rows equal the commit\'s rows field by field',
  '4 one undo restores the document byte for byte',
  '5 zero model calls: with a LABELLED spy provider connected, run via REST and via MCP: 0 adapter.turn calls, 0 ledger rows',
  '6 selector kind video in a project with video (linked sound), still, title, drawn clip and audio-only clips gives exactly the video clips, one per link group, in timeline order; kind sound gives only the audio-only clip; chosen without targets → 422 needs_targets; no match → nothing_matched with the revision unchanged; explicit targets naming both halves of a pair apply relative trims and fades ONCE (C3)',
  '7 a part that does not fit (sound parts on a still) is skipped no_sound and the other parts apply; the still equals its state before',
  '8 op drift: a stored part whose step names version 0 is listed op_changed, rehearsed and kept; a part with a retired kind is dropped alone, the skill still runs (C8)',
  '9 import of untrusted files: (a) a literal clip id, (b) $assetHash, (c) update_text.text, (d) a font not in the catalogue, (e) add_clip as a step, (f) 70 KB, (g) Cc/Cf characters in the name (stripped, name_cleaned), (h) a preset id that does not exist (rehearsal); a fully invalid file writes nothing, a partly valid one keeps the valid parts',
  '10 export → import into the second data folder: the parts are byte-equal; the export holds no learnedFrom, project id or clip id',
  '11 save edits:"mine" (LABELLED scripted model): the run\'s own look and fades on a clip are saved by the run\'s agent; the owner\'s edits of that clip are not in it; saved, then run in the second project (C2)',
  '12 discovery: with 0 skills the scripted adapter\'s captured req.system and the core tool list are byte-identical to a snapshot of the head; with 1 skill the skill line (ids and part words only, no name) and run_skill are present; the line does not change within a run when save_skill runs in it (C5); a scripted run_skill call gives one tool step and one revision; «ביטול הכול» removes it',
  '13 idempotency through the loop\'s resume path: run_skill resent with the same step key returns the same revision and makes no second commit (C4)',
  '14 guarded mode: an agent\'s run_skill → 403 lesson_owner_only, save_skill → 403 owner_required; a propose credential is refused in both modes; the owner\'s session succeeds; open mode: the agent succeeds (C1)',
  '15 backup copies skills.json and a set-aside skills.unreadable-1.json; after the source deletes a skill the next backup no longer holds it; an unreadable skills.json is set aside and saving continues (C9)',
  '16 UI (headless Chromium): save by keyboard from the teach dialog «שמירה כמיומנות…»; palette «הפעלת מיומנות…» → run → undo toast; RTL; audit:a11y states skill-dialog, skill-list, skill-empty (both themes)',
] as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const { SKILLS_PROOF_SERVER, SKILLS_PROOF_SERVER_BUILT, stopSkillsProofServers } = await import('./skills-proof.server.ts');
  if (!SKILLS_PROOF_SERVER_BUILT) {
    for (const c of SKILLS_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:skills — blocked: saved skills are not built in this build (${SKILLS_PROOF_CHECKS.length} checks named)`);
    process.exit(2);
  }
  // check 16 is W3's (skills-proof.ui.ts); until it is merged the check waits, never a pass
  let ui: (() => Promise<true | string>) | null = null;
  const uiFile = path.join(import.meta.dirname, 'skills-proof.ui.ts');
  if (fs.existsSync(uiFile)) { const mod = await import(uiFile) as { runSkillsUiCheck?: () => Promise<true | string> }; ui = mod.runSkillsUiCheck ?? null; }
  const mode = process.env.PF_MODE === 'open' ? 'open' : 'guarded';
  const results: { id: string; status: 'pass' | 'fail' | 'blocked'; detail: string; check: string }[] = [];
  console.log(`proof:skills in ${mode} server mode`);
  for (const check of SKILLS_PROOF_CHECKS) {
    const id = check.split(' ')[0]!;
    const run = id === '16' ? ui : SKILLS_PROOF_SERVER[id];
    let r: true | string;
    try { r = run ? await run() : id === '16' ? 'waits for W3 (skills-proof.ui.ts is not in this build)' : 'error: this check has no implementation'; } catch (e) { r = `error: ${(e as Error).message}`; }
    const status = r === true ? 'pass' : /^(BLOCKED|waits)/.test(r) ? 'blocked' : 'fail';
    results.push({ id, status, detail: r === true ? '' : r, check });
    console.log(`${status.toUpperCase()} ${id}${r === true ? '' : `: ${r}`}`);
  }
  await stopSkillsProofServers();
  const count = (s: string) => results.filter((x) => x.status === s).length;
  console.log(`proof:skills (${mode}): ${count('pass')} passed, ${count('fail')} failed, ${count('blocked')} blocked or waiting, of ${results.length}`);
  const file = path.resolve(import.meta.dirname, '../../../docs/evidence/skills-proof.json');
  let prior: { modes?: Record<string, unknown> } = {};
  try { prior = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const modes = { ...(prior.modes ?? {}), [mode]: { passed: count('pass'), failed: count('fail'), blocked: count('blocked'), of: results.length, checks: results } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify({ proof: 'proof:skills', note: 'one entry per server mode (PF_MODE), each written by its own run; every model call is the LABELLED MOCK scripted model; check 13\'s crash point is simulated (labelled)', modes }, null, 2)}\n`);
  process.exit(count('fail') ? 1 : count('blocked') ? 2 : 0);
}
