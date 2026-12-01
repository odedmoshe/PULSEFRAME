/**
 * pnpm proof:teach — «למדו אותי פעם אחת» (wave 8 teach track; .artifacts/wave8/teach-plan.md §5 as corrected by teach-verify.md and
 * the lead's cuts in decisions.md). LEAD: the entry point and the list of checks. Checks 2 and 7 are the verifier's corrected ones
 * (C15): gain and fades are their own parts, so check 2 counts 4 parts; check 7 uses 3-frame trims at 30 fps applied at 25 fps (5
 * merged, 6 unmerged), and since saved lessons are cut it sends the derived arguments from the owner's session to a second project.
 * The plan's check 8 (LUT by hash), check 12 (ripple), the frame route of check 6, propose_lesson and the saved-lesson rows of check
 * 11 are CUT with their features; checks 8 and 12 here are the replacements the verifier's corrections ask for (C5, C1/C2).
 * Built in parts by W2 (teach-proof.server.ts: 1–12, 13) and W3 (the browser rows in proof:editor-interactions, the a11y states);
 * the integration step imports them here and sets TEACH_PROOF_BUILT (done: it runs teach-proof.server.ts checks 1–14 in order and
 * writes docs/evidence/teach-proof.json, one entry per server mode, so `pnpm proof:teach` and `PF_MODE=open pnpm proof:teach` keep
 * both). Check 14 is the integrator's: an agent's derive_lesson then apply_lesson over MCP (the seed of saved skills), in both modes.
 * Exit 0 every check passed; 1 a check failed; 2 none failed but one is BLOCKED or waits (never counted as a pass).
 * Fixtures are SYNTHETIC only, made at proof time: three 2 s and one 7 s 320×180 testsrc2 clips with a 1 kHz tone, one 320×180 PNG still, a
 * 25 fps twin project; under 2 MB, deleted at the end. Check 6 renders a look: it needs the software WebGPU launch proof:gpu uses
 * (C13) and is reported blocked, never passed, without it. Nobody here looks at pictures: every check is a measurement.
 */
import fs from 'node:fs';
import path from 'node:path';
import { TEACH_PROOF_SERVER, stopTeachProofServer } from './teach-proof.server.ts';

export const TEACH_PROOF_BUILT = TEACH_PROOF_SERVER.built;
export const TEACH_CHECKS: Readonly<Record<string, string>> = {
  1: 'the classification covers every registered op and every argument key, and every string and frame parameter of the effect and sound-effect catalogues (lessonContracts.test.ts run inside the proof); nothing learnable is internal, a person, marked-range, privacy or motion-track op',
  2: 'the owner trims A\'s start by 10 frames, applies the look «שמש חמה», sets gain 0.7, fades the sound in 0.5 s, moves A and types a title word: the derived lesson has exactly 4 parts — trim-start, look, gain, fades — in the fixed part order; move_clip is listed `placement`, the word `words`; the planted word «נועה» appears nowhere in the derive answer (C15 fixed: gain and fades are their own parts)',
  3: 'applying it to B, C and the still makes revision +1 with one transaction: B\'s and C\'s starts exactly 10 frames later with source in-points advanced equally (rational equality); the grade params equal A\'s; gain 0.7 and fadeIn 0.5 s on the sound clips; the still\'s gain and fades are skipped `no_sound` and its look applied',
  4: 'planApplyLesson\'s rows (the dialog\'s) equal the commit\'s applied + skipped + rounded, field for field',
  5: 'undo returns the canonical document byte-equal to before; redo equals the apply; replay from the op log equals the stored document',
  6: 'render_frame of B after the lesson equals, pixel for pixel, render_frame of a twin B′ given the same ops by hand (one compositor, ADR-0005); with no graphics adapter the look check is BLOCKED (422 render_blocked), never passed (C13)',
  7: 'trim-twice merge (C15 fixed): two start trims of 3 frames at 30 fps derive one part with by = 1/5 s; those arguments, sent by the owner\'s session to the 25 fps twin project, move the start by exactly 5 frames with ZERO `rounded` rows (1/5 s is exactly 5 frames at 25 fps; unmerged, 3/30 s = 2.5 frames would round to 3, twice = 6). A time that does round (one frame at 30 fps applied at 25 fps) is lessonContracts.test.ts\'s case, run in check 1',
  8: 'never carried (C5): a date stamp\'s typed text, color.lut\'s table id, a denoise profile and a free font family are not learned (each with its reason), and a crafted lesson carrying any of them is refused by validation; the derive answer holds no asset id',
  9: 'a target on a locked track has its parts skipped `track_locked` and the others applied; the whole op is refused (`nothing`) only when no pair applied anywhere',
  10: 'a crafted lesson (labelled: the log cannot hold one) with a strobe at rate 4 is refused per pair by the effect\'s own schema, and the pair is put back exactly (diff empty for that pair)',
  11: 'governance as the server\'s mode promises (ADR-0036): GUARDED — an agent token\'s apply_lesson is 403 lesson_owner_only on REST commit, dry run, nested apply_transaction, proposals and the MCP op tool, with nothing committed or stored, and an agent\'s derive is 403 owner_required; OPEN (the default) — the built-in agent derives (REST and MCP) and applies (one revision). In both modes a propose grant\'s apply_lesson is 403 lesson_owner_only, the observer\'s derive 403 owner_required, no proposal is stored, and a hand-written add_person step inside the owner\'s apply_lesson is 403 forbidden_op',
  12: 'the window (C1, C2, C14): after a version restore, a paste of attributes, a template run and an accepted agent proposal, the earlier edits of the clip are not learned and the window names its stop; undone rows are never learned; the route read at most the newest 400 rows and says `scan_limit` when the clip\'s creation lies beyond them',
  13: 'one timing sample on this CPU (never generalised): derive over 400 rows, plan and commit of 200 targets × 4 parts',
  14: 'an agent over MCP (the seed of saved skills): OPEN — the built-in agent\'s derive_lesson on a clip the owner edited (scale 1.25, sound gain 0.6) gives transform → gain, its apply_lesson op tool on two other clips makes one revision with 4 pairs applied and those exact values, the source unchanged, and its own MCP undo gives back the document byte-equal; GUARDED — derive_lesson is owner_required, apply_lesson (of the owner\'s derived arguments) lesson_owner_only, nothing changes',
};

if (!TEACH_PROOF_BUILT) {
  console.error(`teach-proof: not built yet; ${Object.keys(TEACH_CHECKS).length} checks pending (${Object.keys(TEACH_CHECKS).join(', ')}); nothing was measured`);
  process.exit(2);
}

const mode = process.env.PF_MODE === 'open' ? 'open' : 'guarded';
const ids = Object.keys(TEACH_CHECKS);
const missing = ids.filter((id) => !TEACH_PROOF_SERVER.checks[id]);
const results: { id: string; status: 'pass' | 'fail' | 'blocked'; detail: string; check: string }[] = [];
console.log(`proof:teach in ${mode} server mode`);
for (const id of ids) {
  const run = TEACH_PROOF_SERVER.checks[id];
  const r = run ? await run() : 'error: this check has no implementation';
  const status = r === true ? 'pass' : /^(BLOCKED|waits)/.test(r) ? 'blocked' : 'fail';
  results.push({ id, status, detail: r === true ? '' : r, check: TEACH_CHECKS[id]! });
  console.log(`${status.toUpperCase()} ${id}${r === true ? '' : `: ${r}`}`);
}
await stopTeachProofServer();
const count = (s: string) => results.filter((x) => x.status === s).length;
console.log(`proof:teach (${mode}): ${count('pass')} passed, ${count('fail')} failed, ${count('blocked')} blocked or waiting, of ${ids.length}${missing.length ? `; no implementation: ${missing.join(', ')}` : ''}`);
const root = path.resolve(import.meta.dirname, '../../..');
const file = path.join(root, 'docs/evidence/teach-proof.json');
let prior: { modes?: Record<string, unknown> } = {};
try { prior = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
const modes = { ...(prior.modes ?? {}), [mode]: { passed: count('pass'), failed: count('fail'), blocked: count('blocked'), of: ids.length, checks: results } };
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, `${JSON.stringify({ proof: 'proof:teach', note: 'one entry per server mode (PF_MODE); each written by its own run; check 13 is one timing sample on that machine', modes }, null, 2)}\n`);
process.exit(count('fail') ? 1 : count('blocked') ? 2 : 0);
