/**
 * proof:interchange — «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» end to end (wave 8 interchange). The checks are named
 * here, in order, from interchange-plan.md §5 as corrected by interchange-verify.md (C1 speed and C2 crossfade fixtures written BY
 * HAND, C3 centred transitions, C4 float-noise decimals, C6 JSON notes, C13 xmeml without speed/levels, C14 no fs/net spying across
 * processes, C15 hand-written fixtures instead of upstream samples) and the lead decisions of 2026-12-02 (EDL and drop-frame cut:
 * old checks 8–9 removed; the browser rows are W3's). W2 writes I1–I12 against the server (startServer({ port: 0 })); W3 writes I13.
 * Fixtures made at proof time and deleted after: barcode videos at 30000/1001 and 24000/1001 (frame index readable), a 1 kHz beep,
 * a still PNG; hand-written .otio fixtures under packages/fixtures/otio/ (W1). Until the reader, writer, planner, op body and runtime
 * are built it prints every check as todo and exits 2 (blocked: not built). Built: I1–I12 run from interchange-proof.server.ts (W2);
 * exit 0 all pass, 1 a failure, 2 a blocked check (I4 needs `pnpm build`). Run through /home/user/PULSEFRAME/.artifacts/heavy.
 * Evidence: docs/evidence/interchange-proof.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { INTERCHANGE_PURE_BUILT, TIMELINE_IMPORT_OP_BUILT, XMEML_BUILT } from '@pulseframe/core';
import { INTERCHANGE_RUNTIME_BUILT } from '../../../apps/server/src/interchange/runtime.ts';

export const INTERCHANGE_PROOF_CHECKS = [
  'I1 OTIO export parses as JSON; every clip\'s source_range ({start: sourceIn, duration: RECORD duration}, C1) and record position read back as rationals equal to the document (exact eq)',
  'I2 round trip with metadata: export → plan → import with the suggested bindings; every picture and sound clip bound by hash; start, duration, sourceIn, speed, reverse, freeze, gain, track index, link group and crossfades (C2) equal the original\'s',
  'I3 round trip with metadata STRIPPED (a foreign-looking file): bound by name; the same facts except gain (ix_gain_metadata) and links (inferred, ix_link_inferred; equal on this fixture)',
  'I4 rendered equality: frames of the imported sequence byte-identical to the original\'s at 12 frames where only kept features act (inside the dissolve and the crossfade included); differs at the title and adjustment frames as the notes say',
  'I5 the notes are exactly the expected set: title dropped at its time, adjustment lane dropped, push-left approximated as a dissolve, the caption track pointed to SRT, the crossfade kept as a transition',
  'I6 one undo removes the import: the document hash equals the one before',
  'I7 rate change: the 29.97 export imported into a 30 fps project moves each edge to the nearest frame; the largest shift reported equals a recomputation from the exact times; a 240-clip 4-minute timeline drifts by at most 1 frame at its end (no accumulation)',
  'I8 hand-written fixtures (C15): a 2× clip followed by a clip lands at the positions OTIO\'s summing rule gives (C1); a centred transition keeps its cut with frames = in+out and ix_transition_shifted (C3); 86400.00000000001, 3.0030030030030033 and 1e-7 read without RangeError, rounded with ix_source_rounded (C4); a clip marker maps through source_range; Track enabled:false imports hidden/muted',
  'I9 xmeml: Chromium\'s DOMParser reads it with no parsererror; each clipitem\'s start, end, in and out, timebase 30 and ntsc TRUE equal the expected frame counts; <link> pairs equal the linked pairs; speed and levels absent with their notes (C13)',
  'I10 untrusted input: a 9 MiB body → 413; depth 65, Infinity, NaN → ix_unreadable; OTIO_SCHEMA Python.1 → a note; target_url http://127.0.0.1:1/x and ../../etc/passwd → no new file in the data dir and the name used only to compare (C14); Hebrew and bidi-override names cleaned (C12)',
  'I11 a clip whose source lies past its bound file, a dissolve without handle and a link of unequal clips are skipped or left off with notes; the rest of the file is imported (C10)',
  'I12 agents: MCP export_timeline equals the REST text; plan_timeline_import then import_timeline gives the same sequence as I2; an observe-only credential and a propose-mode grant are refused the import; an edit grant in open mode imports like the owner',
  'I13 editor (browser rows in proof:editor-interactions, W3): File › «ייצוא לתוכנת עריכה אחרת…» downloads a file equal to the REST answer; «ייבוא ציר זמן…» with the stripped file shows «לפי שם — לבדוק» on every row and the import opens the new sequence; Escape returns focus',
] as const;

/** I13 is W3's browser rows (packages/evals/src/interchange-ui.rows.ts), run inside proof:editor-interactions, not here. */
export const INTERCHANGE_PROOF_ELSEWHERE = { I13: 'run in proof:editor-interactions (W3 interchange-ui.rows.ts, wired by the integrator)' } as const;

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = INTERCHANGE_PURE_BUILT && TIMELINE_IMPORT_OP_BUILT && XMEML_BUILT && INTERCHANGE_RUNTIME_BUILT;
  if (!built) {
    for (const c of INTERCHANGE_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:interchange — blocked: timeline interchange is not built in this build (${INTERCHANGE_PROOF_CHECKS.length} checks named)`);
    process.exit(2);
  }
  const { INTERCHANGE_PROOF_SERVER, closeInterchangeProof, evidence } = await import('./interchange-proof.server.ts');
  const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  /** `pnpm proof:interchange I4 I9` runs only those checks; no argument runs I1–I12 once, in order, and writes the evidence */
  const only = process.argv.slice(2).filter((a) => /^I\d+$/.test(a));
  const results: { id: string; status: string; seconds: number; load1: number; note: string | null }[] = [];
  let failed = 0, blocked = 0;
  try {
    for (const label of INTERCHANGE_PROOF_CHECKS) {
      const id = label.split(' ')[0]!;
      if (only.length && !only.includes(id)) continue;
      const run = INTERCHANGE_PROOF_SERVER[id];
      if (!run) { results.push({ id, status: 'ELSEWHERE', seconds: 0, load1: 0, note: (INTERCHANGE_PROOF_ELSEWHERE as Record<string, string>)[id] ?? 'no part' }); console.log(`ELSEWHERE ${id}  ${(INTERCHANGE_PROOF_ELSEWHERE as Record<string, string>)[id] ?? ''}`); continue; }
      const t0 = Date.now(), load1 = Number(os.loadavg()[0]!.toFixed(2));
      let out: true | string;
      try { out = await run(); } catch (e) { out = `threw: ${String((e as Error)?.stack ?? e).slice(0, 700)}`; }
      const status = out === true ? 'PASS' : out.startsWith('BLOCKED') ? 'BLOCKED' : 'FAIL';
      if (status === 'FAIL') failed++;
      if (status === 'BLOCKED') blocked++;
      const seconds = Number(((Date.now() - t0) / 1000).toFixed(1));
      results.push({ id, status, seconds, load1, note: out === true ? null : out });
      console.log(`${status.padEnd(9)} ${id.padEnd(4)} (${seconds} s, load ${load1})  ${label.slice(id.length + 1, 160)}${out === true ? '' : `\n          ${out}`}`);
    }
  } finally { await closeInterchangeProof(); }
  if (!only.length) {
    fs.mkdirSync(path.join(ROOT, 'docs', 'evidence'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'docs', 'evidence', 'interchange-proof.json'), `${JSON.stringify({
      proof: 'interchange', when: new Date().toISOString(), cpus: os.cpus().length,
      note: 'one sample of each check; every check is a measurement; nobody has looked at a frame; no file was opened in DaVinci Resolve or Premiere (not checked yet); fixtures are synthetic or hand-written and the synthetic ones are deleted',
      results, evidence,
    }, null, 1)}\n`);
  }
  const n = (s: string) => results.filter((r) => r.status === s).length;
  console.log(`proof:interchange: ${n('PASS')} pass, ${failed} fail, ${blocked} blocked, ${n('ELSEWHERE')} elsewhere (of ${results.length})`);
  process.exit(failed ? 1 : blocked ? 2 : 0);
}
