/**
 * proof:interchange — «ייצוא לתוכנת עריכה אחרת» / «ייבוא ציר זמן» end to end (wave 8 interchange). PRE-PASS STUB: the checks are named
 * here, in order, from interchange-plan.md §5 as corrected by interchange-verify.md (C1 speed and C2 crossfade fixtures written BY
 * HAND, C3 centred transitions, C4 float-noise decimals, C6 JSON notes, C13 xmeml without speed/levels, C14 no fs/net spying across
 * processes, C15 hand-written fixtures instead of upstream samples) and the lead decisions of 2026-12-02 (EDL and drop-frame cut:
 * old checks 8–9 removed; the browser rows are W3's). W2 writes I1–I12 against the server (startServer({ port: 0 })); W3 writes I13.
 * Fixtures made at proof time and deleted after: barcode videos at 30000/1001 and 24000/1001 (frame index readable), a 1 kHz beep,
 * a still PNG; hand-written .otio fixtures under packages/fixtures/otio/ (W1). Until the reader, writer, planner, op body and runtime
 * are built it prints every check as todo and exits 2 (blocked: not built). Run through /home/user/PULSEFRAME/.artifacts/heavy.
 * Evidence: docs/evidence/interchange-proof.json.
 */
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = INTERCHANGE_PURE_BUILT && TIMELINE_IMPORT_OP_BUILT && XMEML_BUILT && INTERCHANGE_RUNTIME_BUILT;
  for (const c of INTERCHANGE_PROOF_CHECKS) console.log(`${built ? 'TODO-WRITE' : 'todo'} ${c}`);
  if (!built) { console.log(`\nproof:interchange — blocked: timeline interchange is not built in this build (${INTERCHANGE_PROOF_CHECKS.length} checks named)`); process.exit(2); }
  console.error('proof:interchange: the checks are named but not written yet (W2, W3)'); process.exit(1);
}
