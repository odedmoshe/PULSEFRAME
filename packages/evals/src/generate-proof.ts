/**
 * proof:generate — «יצירה» end to end on LABELLED doubles only (wave 8 generate). The checks are named here, in order, from
 * generate-plan.md §5 as cut and corrected by generate-verify.md (version 1 keeps checks 1–6, 9–13, 16–18; 7, 8, 14, 15 are cut with video,
 * ElevenLabs and the local voice) and the lead decisions of 2026-12-02 (money C1–C3, keys C4, the sent line from the built body C5).
 * NO provider is contacted, here or anywhere: `double: gemini-gen` (packages/evals/src/doubles/generate/gemini.ts, W2) listens on 127.0.0.9
 * port 0 with the header `x-double` and the shapes "from documentation, not verified"; the server starts with startServer({ port: 0 }) and
 * the safe downloader's injected test policy. W2 wrote G1–G16 (server half, generate-proof.server.ts; it runs once W1's runtime is merged); W3 writes G17–G18
 * (generate-proof.ui.ts). Fixtures made at proof time: a 512×288 PNG with a 4×4 colour code, a still to edit. Until the adapter and the
 * runtime are built it prints every check as todo and exits 2 (blocked: not built). Run through /home/user/PULSEFRAME/.artifacts/heavy.
 * Evidence: docs/evidence/generate-proof.json.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { GEMINI_ADAPTER_BUILT } from '@pulseframe/providers';
import { GENERATE_RUNTIME_BUILT } from '../../../apps/server/src/generate/runtime.ts';

export const GENERATE_PROOF_CHECKS = [
  'G1 with no key GET /api/v1/generate says not_connected with the next step, and no request reaches the double (counter 0); with only the agent\'s gemini key it says ready, keySource agent',
  'G2 the estimate of 2 Gemini pictures at 2K is 2 × ceil(5.04) = 12 cents with the price read date; a model row without a price is refused generate_price_unknown and nothing is reserved or sent',
  'G3 a request from the owner\'s session reaches the double with exactly the typed words and no project data (body compared); for image-edit the double\'s received picture hash equals the job\'s attachments[0].sha256 and the sent line names that picture (C5)',
  'G4 the 2 candidates are held, hashed, probed as 512×288 images, listed with stills; the project revision is unchanged',
  'G5 «בחירה» of candidate 1 commits ONE revision of apply_generation; provenance.generation names service, model, the words, candidate 1 of 2, the cost and watermark synthid; one undo removes the clip and the import',
  'G6 «במקום הקליפ הנבחר» replaces a still clip; a picture offered for a sound clip is refused gen_then_kind in both languages',
  'G9 a 200 with no picture (a safety answer) is shown verbatim after «השירות סירב:»; no candidate, no retry (double counter 1), every ledger row released',
  'G10 lying outputs fail validation with their reason: text served as image/png, a zero-byte picture, a truncated PNG; the rows are settled (the service charged)',
  'G11 a per-request limit of 10 cents stops a 12-cent request spend_limit_reached before anything is sent (double counter 0); a monthly limit counts the owner\'s and the agents\' rows together',
  'G12 open mode: an editing agent runs generate over MCP with no approval step, spends from open-agents, and agent_generate (service, estimate, sent line) is in GET /api/v1/open-warnings; guarded mode refuses the same call generate_guarded',
  'G13 key walk: after every check no response body, job row, event, log line or error contains the stored key or the agent\'s key; a redirect from the double to another host carries no x-goog-api-key (C4)',
  'G16 export of a project with a generated still lists it in the export reminder line with the YouTube disclosure sentence',
  'G17 browser (Chromium, W3): the «יצירה» tab by keyboard — type, Ctrl+Enter, arrow to candidate 2, Enter places it; RTL; Esc focuses «ביטול»',
  'G18 audit:a11y with states generate-empty, generate-running, generate-candidates, generate-refused; audit:testids passes',
] as const;

type CheckResult = true | string;
type Part = { name: string; evidence: Record<string, unknown>; checks: Record<string, () => Promise<CheckResult>> };
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
/** W3's part (generate-proof.ui.ts): loaded when it exists; until then its checks answer BLOCKED, never a pass. */
async function uiPart(): Promise<Part | null> {
  const file = path.join(path.dirname(new URL(import.meta.url).pathname), 'generate-proof.ui.ts');
  if (!fs.existsSync(file)) return null;
  const m = (await import(/* @vite-ignore */ file)) as { GENERATE_PROOF_UI?: Part };
  return m.GENERATE_PROOF_UI ?? null;
}

/**
 * G18 reads the evidence of the two audits (they run on their own: `pnpm audit:a11y`, `pnpm audit:testids`; this proof does not start
 * them). Pass: the a11y report shows each of the four generate states shown with no finding in the dark AND the light theme runs (both
 * languages where the audit ran them), and the test-id inventory passed and lists the generate ids. Absent → BLOCKED (never a pass).
 */
const GEN_STATES = ['generate-empty', 'generate-running', 'generate-candidates', 'generate-refused'] as const;
const evidencePart: Part = {
  name: 'audit evidence', evidence: {},
  checks: {
    async G18() {
      const read = (f: string): any => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'evidence', f), 'utf8')); } catch { return null; } };
      const a11y = read('a11y-audit.json'), ids = read('testid-inventory.json');
      if (!a11y || !ids) return 'BLOCKED: run `pnpm audit:a11y` and `pnpm audit:testids` (their evidence files are absent)';
      const rows: Record<string, unknown>[] = [];
      for (const run of (a11y.runs ?? []) as any[]) for (const st of (run.states ?? []) as any[]) if ((GEN_STATES as readonly string[]).includes(st.state)) rows.push({ lang: run.uiLanguage, theme: run.theme ?? 'dark', state: st.state, shown: st.shown, findings: ['unnamed', 'lowContrast', 'tabIssues', 'noFocusRing'].reduce((n, k) => n + ((st[k] as unknown[] | undefined)?.length ?? 0), 0) });
      if (!rows.length) return 'BLOCKED: the a11y report has no generate state: run `pnpm audit:a11y` with this build';
      for (const theme of ['dark', 'light']) for (const id of GEN_STATES) if (!rows.some((r) => r.theme === theme && r.state === id)) return `the a11y report lacks ${id} in the ${theme} theme`;
      const bad = rows.filter((r) => r.shown !== true || r.findings !== 0);
      if (bad.length) return `a11y: ${JSON.stringify(bad).slice(0, 400)}`;
      if (ids.result !== 'PASS') return `audit:testids: ${ids.result}`;
      const genIds = ((ids.ids ?? []) as any[]).filter((x) => /^generate-/.test(String(x.id)));
      if (!genIds.length) return 'the test-id inventory lists no generate id';
      evidencePart.evidence = { a11yRanAt: a11y.ranAt, a11yRows: rows, testidsRanAt: ids.ranAt, generateIds: genIds.length };
      return true;
    },
  },
};

if (import.meta.url === `file://${process.argv[1]}`) {
  const built = GEMINI_ADAPTER_BUILT && GENERATE_RUNTIME_BUILT;
  if (!built) {
    for (const c of GENERATE_PROOF_CHECKS) console.log(`todo ${c}`);
    console.log(`\nproof:generate — blocked: «יצירה» is not built in this build (${GENERATE_PROOF_CHECKS.length} checks named)`); process.exit(2);
  }
  const { GENERATE_PROOF_SERVER, closeGenerateProofServer } = await import('./generate-proof.server.ts');
  const ui = await uiPart();
  const results: { id: string; part: string; result: 'pass' | 'fail' | 'blocked'; detail: string | null; ms: number }[] = [];
  try {
    for (const named of GENERATE_PROOF_CHECKS) {
      const id = named.split(' ')[0]!;
      const part: Part | null = id in GENERATE_PROOF_SERVER.checks ? GENERATE_PROOF_SERVER : ui && id in ui.checks ? ui : id in evidencePart.checks ? evidencePart : null;
      const t = Date.now();
      let out: CheckResult;
      if (!part) out = `BLOCKED: no part runs ${id} in this build (${id === 'G17' || id === 'G18' ? 'W3\'s generate-proof.ui.ts' : 'unknown check'})`;
      else { try { out = await part.checks[id]!(); } catch (e) { out = `threw: ${String((e as Error)?.stack ?? e).slice(0, 600)}`; } }
      const result = out === true ? 'pass' : out.startsWith('BLOCKED') ? 'blocked' : 'fail';
      results.push({ id, part: part?.name ?? 'none', result, detail: out === true ? null : out, ms: Date.now() - t });
      console.log(`${result.toUpperCase()} ${named}${out === true ? '' : `\n    ${out}`}`);
    }
  } finally { await closeGenerateProofServer(); }
  const pass = results.filter((r) => r.result === 'pass').length, fail = results.filter((r) => r.result === 'fail').length, blocked = results.filter((r) => r.result === 'blocked').length;
  fs.mkdirSync(path.join(ROOT, 'docs', 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'evidence', 'generate-proof.json'), `${JSON.stringify({
    proof: 'proof:generate', at: new Date().toISOString(), host: { cpus: os.cpus().length, load: os.loadavg()[0] },
    note: 'labelled double gemini-gen only; no provider was contacted; every wire shape is from documentation or W2\'s reading, not verified',
    summary: { pass, fail, blocked, total: results.length }, results,
    evidence: { server: GENERATE_PROOF_SERVER.evidence, ui: ui?.evidence ?? null, audits: evidencePart.evidence },
  }, null, 2)}\n`);
  console.log(`\nproof:generate — ${pass}/${results.length} pass, ${fail} fail, ${blocked} blocked (evidence docs/evidence/generate-proof.json)`);
  process.exit(fail ? 1 : blocked ? 2 : 0);
}
