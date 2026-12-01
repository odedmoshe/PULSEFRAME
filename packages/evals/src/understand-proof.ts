/**
 * proof:understand — «מה יש בקליפ» end to end (wave 8 understand). The checks are named here, in order, from understand-plan.md §5 as
 * corrected by understand-verify.md (C2 sourceTimeOfFrame, C3 the proxy's own start, C6 the import commit, C7 one batched «אוטומטי»
 * commit and undo by transaction id, C8 notes to agents in both modes, C9 «F1-210» and a year on screen, C10 pages, C12 resume by key
 * frames) and the lead's decisions (frames per span, minimum span, no auto re-describe). INTEGRATION: this aggregator runs
 * understand-proof.core.ts (W1: 2, 4, 9, 10, 11, 12; pure), then understand-proof.server.ts (W2) in its own SERVER_CHECK_ORDER (the
 * checks share one server and build on each other: 1, 1b, 3, 5, 6, 13, 8, 7, 14, 15, 16, 16b, 16c), then understand-proof.ui.ts (W3: 17).
 * Results are reported in the list order below. 16b and 16c are extra server rows (an automatic run with a cloud describer makes no
 * model call; the per-job spend limit stops the job honestly).
 * Fixtures are SYNTHETIC, made by ffmpeg at proof time and deleted at the end. The describer is the LABELLED test double
 * (TEST-DOUBLE-describer/1, every caption starting «כפיל בדיקה» / "TEST DOUBLE") placed in an agent provider's slot on port 0.
 * Nothing is claimed about any real model. Laptop rows L1–L11 choose the default model.
 * Exit 0 all pass, 1 a failure, 2 only blocked ones besides passes. Run through /home/user/PULSEFRAME/.artifacts/heavy (needs pnpm build
 * for check 17). Evidence: docs/evidence/understand-proof.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNDERSTAND_BUILT } from '@pulseframe/core';

export const UNDERSTAND_PROOF_CHECKS = [
  '1 importing U1 with auto on: analyses.scenes has cuts at exactly frames 150 and 270, committed by server:understand in one commit for the pass; U2\'s cuts measured on the proxy with the proxy\'s own start land on its real cut frames (C3)',
  '1b the same file imported into a second project is measured from the import commit (no derivative event, C6); a start while the job runs joins it',
  '2 with describer none: get_shots lists 3 shots; understandSpans at density 10 and minSpan 2 gives [0,150) [150,270) [270,510) [510,750), keys at their middles; the state is shots_only with the honest setup line',
  '3 with the test double (3 frames per span, one request each): every stored span\'s barcode-read frames equal its keys in order, for U1 and U2 (the exact frames reached the describer)',
  '4 span times from describe_clip (rational) equal sourceTimeOfFrame(asset, start) exactly, for U2 including the picture\'s start (C2)',
  '5 the photo gets one span (decoded from the original); the sound-only file is skipped no_picture and gets no pointer',
  '6 one job attaches all pointers in ONE revision by server:understand, shown «אוטומטי»; «ביטול התיאורים» (undo by that transaction id) restores the analyses exactly; after a hand edit of that file\'s scenes the undo is refused undo_conflict (C7)',
  '7 the server killed after 3 spans and restarted resumes; the double\'s counter shows at most the span in flight described twice and that call\'s first ledger row is unknown (C12)',
  '8 a double reply with an extra key / no caption / a non-Hebrew captionHe / finish length: failed invalid_reply, the field dropped, failed reply_cut; the stored notes hold none of the planted strings',
  '9 search «כחול» finds exactly the blue span (sources [seen]); «F1-210» finds the span holding frame 210 (onscreen); «2025» written on screen is found though it parses as a year (C9); a word in no span finds nothing in the notes section',
  '10 an agent\'s find_in_footage gets the notes section, in open and in guarded mode (C8)',
  '11 describe_clip: pages of 20, ended early at 16 KB with next; one caption language per row; said only with withSaid; get_shots paged with each shot\'s first caption (C10)',
  '12 another model (a new producer) makes the state stale_model; old notes are still found, labelled with the old model; nothing re-describes by itself',
  '13 hand-edited scene cuts make the state shots_changed; the job never overwrites them',
  '14 an export started during the job finishes while the job waits (no describe call during it)',
  '15 cancel stops at a span boundary; nothing is attached; the scratch rows stay and the next run sends no call for those key frames',
  '16 the settings round-trip and are backed up; a provider not connected is describer_not_connected; a cloud row without vision is describer_no_vision; the describe request has no tools and no temperature, max tokens 800, one ledger row per call',
  '17 UI (headless Chromium): «מה יש בקליפ» renders the spans in order with «תיאור של … · לא נבדק»; keyboard path; RTL; the search section «לפי מה שתואר»; Settings block; the activity row says «אוטומטי»',
] as const;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!(UNDERSTAND_BUILT.job && UNDERSTAND_BUILT.routes)) {
    for (const c of UNDERSTAND_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:understand — blocked: the describe job and the routes are not built in this build (${UNDERSTAND_PROOF_CHECKS.length} checks named)`);
    process.exit(2);
  }
  const { UNDERSTAND_PROOF_CORE } = await import('./understand-proof.core.ts');
  const { serverPart, serverPartCleanup, SERVER_CHECK_ORDER } = await import('./understand-proof.server.ts');
  const { UNDERSTAND_PROOF_UI } = await import('./understand-proof.ui.ts');
  const server = serverPart();
  type Run = { part: string; id: string; run: () => Promise<true | string> };
  const runs: Run[] = [
    ...Object.entries(UNDERSTAND_PROOF_CORE.checks).map(([id, run]) => ({ part: 'core', id, run })),
    ...SERVER_CHECK_ORDER.map((id) => ({ part: 'server', id, run: server.checks[id]! })),
    ...Object.entries(UNDERSTAND_PROOF_UI.checks).map(([id, run]) => ({ part: 'ui', id, run })),
  ];
  const say = (line: string) => { process.stdout.write(`${line}\n`); };
  const results: { check: string; part: string; verdict: 'PASS' | 'BLOCKED' | 'FAIL'; seconds: number; reason?: string }[] = [];
  try {
    for (const { part, id, run } of runs) {
      const t0 = Date.now();
      let r: true | string;
      try { r = await run(); } catch (e) { r = `threw: ${String((e as Error)?.stack ?? e).slice(0, 600)}`; }
      const verdict = r === true ? 'PASS' : r.startsWith('BLOCKED') ? 'BLOCKED' : 'FAIL';
      const seconds = Math.round((Date.now() - t0) / 100) / 10;
      say(`${verdict} ${id} (${part}, ${seconds} s)${r === true ? '' : `: ${r}`}`);
      results.push({ check: id, part, verdict, seconds, ...(r === true ? {} : { reason: r.slice(0, 2000) }) });
    }
  } finally { await serverPartCleanup(); }
  const named = UNDERSTAND_PROOF_CHECKS.map((c) => c.split(' ')[0]!);
  for (const id of named) if (!results.some((x) => x.check === id)) results.push({ check: id, part: 'none', verdict: 'FAIL', seconds: 0, reason: 'no part runs this check' });
  const order = [...named, ...results.map((x) => x.check).filter((id) => !named.includes(id))];
  results.sort((a, b) => order.indexOf(a.check) - order.indexOf(b.check));
  const count = (v: string) => results.filter((x) => x.verdict === v).length;
  const code = count('FAIL') ? 1 : count('BLOCKED') ? 2 : 0;
  const namedPass = named.filter((id) => results.some((x) => x.check === id && x.verdict === 'PASS')).length;
  say(`\nproof:understand: ${namedPass}/${named.length} named checks pass; ${count('PASS')} pass, ${count('BLOCKED')} blocked, ${count('FAIL')} fail of ${results.length} rows (exit ${code})`);
  fs.mkdirSync(path.join(ROOT, 'docs', 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'evidence', 'understand-proof.json'), JSON.stringify({
    when: new Date().toISOString(), exit: code, namedPass, named: named.length, results,
    evidence: { core: UNDERSTAND_PROOF_CORE.evidence, server: server.evidence, ui: UNDERSTAND_PROOF_UI.evidence },
    note: 'SYNTHETIC fixtures only (made by the proof); the describer is the labelled TEST-DOUBLE-describer/1 (plumbing and frame alignment, never quality); no real model was run; timings are one sample each on a shared machine',
  }, null, 1) + '\n');
  process.exit(code);
}
