/**
 * proof:sounddesign — «הצעות סאונד» end to end (wave 8 sounddesign). The checks are named here, in order, from
 * sounddesign-plan.md §5 as corrected by sounddesign-verify.md (C2 D5a–c, C3, C5, C6 D7 with loudness and limiter absent, C8, C10's
 * replacement of D10, C11 D9 by content hash, start sample and gain; the agent proposal half of D11 cut) and the re-decision of
 * 2026-12-02 (open mode: an edit-grant agent applies, unheard placed with a warning; guarded: the old rules). W2 writes D1, D3–D8, D10,
 * D11 against the server (startServer({ port: 0 })); W3 writes D9's browser half and D13. Fixtures made at proof time and deleted after:
 * six 2 s testsrc 320x180 clips at 25 fps with a 440 Hz sine, built-in music music.calm 8 bars seed 1, a typed transcript on clip 3,
 * one element, an owner-review file written by the proof (LABELLED synthetic answers: nobody listened). Nothing is called good.
 * Until the planner, the op and the runtime are built it prints every check as todo and exits 2 (blocked: not built).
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

/**
 * The run (W2): D1, D3–D8, D10, D11 from sounddesign-proof.server.ts; D9 and D13 from W3's sounddesign-proof.ui.ts when it is in this
 * build (BLOCKED otherwise); D2 and D12 through their own unit tests (D2: W1's hand-derived plan on the core fixture at four frame rates,
 * packages/core/src/soundDesignPlan.test.ts -t D2; D12: packages/evals/src/sounddesign-wording.test.ts). Exit 0 all pass, 1 a failure,
 * 2 when only blocked checks remain besides passes. Evidence: docs/evidence/sounddesign-proof.json.
 */
type Part = { checks: Record<string, () => Promise<true | string>>; evidence: Record<string, unknown> };
const vitestCheck = (file: string, name?: string) => async (): Promise<true | string> => {
  const { execFileSync } = await import('node:child_process');
  try {
    execFileSync('npx', ['vitest', 'run', file, ...(name ? ['-t', name] : [])], { stdio: 'pipe', maxBuffer: 1 << 26 });
    return true;
  } catch (e) { return `the unit test ${file}${name ? ` -t ${name}` : ''} failed: ${String((e as { stdout?: Buffer }).stdout ?? e).slice(-600)}`; }
};

if (import.meta.url === `file://${process.argv[1]}`) {
  (async () => {
    const built = SOUND_DESIGN_PLAN_BUILT && SOUND_DESIGN_OPS_BUILT && SOUND_DESIGN_RUNTIME_BUILT;
    if (!built) {
      for (const c of SOUND_DESIGN_PROOF_CHECKS) console.log(`todo ${c}`);
      console.log(`\nproof:sounddesign — blocked: sound suggestions are not built in this build (${SOUND_DESIGN_PROOF_CHECKS.length} checks named)`);
      process.exit(2);
    }
    const fs = await import('node:fs');
    const path = await import('node:path');
    const server = await import('./sounddesign-proof.server.ts');
    // the browser half (W3): D9 and D13 run together, once, on the fixture the server half makes (no sound answered before it)
    const uiMod = await import('./sounddesign-proof.ui.ts');
    let uiRows: Promise<Record<string, true | string>> | null = null;
    const uiEvidence: Record<string, unknown> = {};
    const uiRun = () => (uiRows ??= (async () => {
      const fx = await server.soundDesignUiFixture();
      const rows = await uiMod.runSoundDesignUiProof(typeof fx === 'string' ? null : fx);
      uiEvidence.UI = rows;
      return Object.fromEntries(rows.map((r) => [r.id, r.status === 'pass' ? true : r.status === 'blocked' ? `BLOCKED: ${r.detail}` : r.detail]));
    })());
    const ui: Part = { checks: { D9: async () => (await uiRun()).D9 ?? 'no D9 row', D13: async () => (await uiRun()).D13 ?? 'no D13 row' }, evidence: uiEvidence };
    const runs: Record<string, () => Promise<true | string>> = {
      ...server.SOUND_DESIGN_PROOF_SERVER.checks,
      D2: vitestCheck('packages/core/src/soundDesignPlan.test.ts', 'D2'),
      D12: vitestCheck('packages/evals/src/sounddesign-wording.test.ts'),
      D9: ui.checks.D9!,
      D13: ui.checks.D13!,
    };
    const results: { id: string; tag: string; seconds: number; detail?: string }[] = [];
    let failed = 0, blocked = 0;
    try {
      for (const c of SOUND_DESIGN_PROOF_CHECKS) {
        const id = c.split(' ')[0]!;
        const t0 = Date.now();
        const r = await (runs[id] ?? (async () => `no runner for ${id}`))();
        const tag = r === true ? 'PASS' : r.startsWith('BLOCKED') ? 'BLOCKED' : 'FAIL';
        if (tag === 'FAIL') failed++; if (tag === 'BLOCKED') blocked++;
        const seconds = Number(((Date.now() - t0) / 1000).toFixed(1));
        results.push({ id, tag, seconds, ...(r === true ? {} : { detail: r }) });
        console.log(`${tag}  ${c}  (${seconds} s)${r === true ? '' : `\n      ${r}`}`);
      }
    } finally { await server.closeSoundDesignProofServer(); }
    const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../docs/evidence/sounddesign-proof.json');
    fs.writeFileSync(out, `${JSON.stringify({ at: new Date().toISOString(), note: 'synthetic fixtures; nobody listened or looked; one run', results, evidence: { ...server.SOUND_DESIGN_PROOF_SERVER.evidence, ...ui.evidence } }, null, 1)}\n`);
    console.log(`\nproof:sounddesign — ${results.filter((r) => r.tag === 'PASS').length} pass, ${failed} fail, ${blocked} blocked of ${results.length}`);
    process.exit(failed ? 1 : blocked ? 2 : 0);
  })();
}
