/**
 * pnpm proof:generate, part server (builder W2): checks G1–G6, G9–G13 and G16 of generate-proof.ts over the real server
 * (startServer({ port: 0 })) and the LABELLED double `double: gemini-gen` (packages/evals/src/doubles/generate/gemini.ts) on 127.0.0.9
 * port 0, its redirect target on 127.0.0.10. NO provider is contacted; the keys are labelled stand-ins. Every wire shape the double
 * speaks is "from documentation, not verified" or W2's reading (the double's header): a pass here proves the editor's own path, never
 * the service (laptop rows G1/G5 of generate-plan §5).
 *
 * How the server reaches the double: the TEST/PROOF seam `generateTest` of startServer (labelled, never from the environment):
 * `{ adapters: { gemini: createGeminiAdapter({ baseUrl: double.url }) }, addressPolicy: doublePolicy(defaultAddressPolicy) }`, which
 * W1's runtime passes on as GenerateDeps.adapters / addressPolicy (the policy to transport.send). W1's index.ts builds the runtime;
 * the seam is named in the W2 report for the integrator. Until W1's runtime is merged (GENERATE_RUNTIME_BUILT false) every check
 * answers "BLOCKED: …", never a pass.
 *
 * Synthetic fixtures only, made here by ffmpeg and deleted at the end: 512×288 PNGs with a 4×4 colour code (media.ts) — the double's
 * candidates and the still the owner changes by words. Nobody here looks at a picture: codes are read back by sampling cells.
 * Run alone: `tsx packages/evals/src/generate-proof.server.ts` (exit 0 all pass, 1 a failure, 2 only blocked ones besides passes).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGeminiAdapter, geminiRequestBody, GEMINI_ADAPTER_BUILT } from '@pulseframe/providers';
import { startServer, type RunningServer } from '@pulseframe/server';
import { defaultAddressPolicy } from '@pulseframe/server/connectors/fetch.ts';
import { GENERATE_RUNTIME_BUILT } from '../../../apps/server/src/generate/runtime.ts';
import { DOUBLE_PRIVATE_HOST, doublePolicy, GEMINI_DOUBLE_KEY, startGeminiDouble, type GeminiDouble } from './doubles/generate/gemini.ts';
import { codedPng, codeOf, lyingPictures } from './doubles/generate/media.ts';
import { client, filesContaining } from './doubles/sources/harness.ts';
import { translateRefusal } from '../../i18n/src/index.ts';
import { settleImports } from './settle-understand.ts';

export type CheckResult = true | string;
export type GenerateServerCheck = 'G1' | 'G2' | 'G3' | 'G4' | 'G5' | 'G6' | 'G9' | 'G10' | 'G11' | 'G12' | 'G13' | 'G16';
const MODEL = 'gemini-3.1-flash-image';
const SIZE = '2048x2048';
/** A labelled stand-in of the in-editor agent's Gemini key (G1 read-through; never sent to the double, which wants its own). */
export const AGENT_DOUBLE_KEY = 'agentkey-double-55e1b07f';
const PROMPT = 'a paper boat on a blue pond, morning light — «סירת נייר»';
const evidence: Record<string, unknown> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const short = (v: unknown) => JSON.stringify(v).slice(0, 600);
const NOT_BUILT = 'BLOCKED: «יצירה» is not built in this build (W1\'s runtime GENERATE_RUNTIME_BUILT or W2\'s adapter flag is false), so no generation can run';
const built = () => GEMINI_ADAPTER_BUILT && GENERATE_RUNTIME_BUILT;

// ---------- the world: the doubles, the fixtures, one server, one project ----------
interface World {
  s: RunningServer; root: string; dbl: GeminiDouble; target: GeminiDouble; pid: string;
  api: ReturnType<typeof client>['api']; rpc: ReturnType<typeof client>['rpc']; toolJson: ReturnType<typeof client>['toolJson'];
  pics: { a: Buffer; b: Buffer; c: Buffer; still: Buffer };
  stillId: string; seenAtBoot: number;
  /** every answer body of every check (G13 walks them) */ bodies: string[];
}
let worldP: Promise<World | string> | null = null;
const world = () => (worldP ??= makeWorld().catch((e) => `the fixture could not be built: ${String((e as Error)?.stack ?? e).slice(0, 600)}`));

async function makeWorld(): Promise<World> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gen-proof-'));
  const pics = { a: codedPng(0x0a01, root), b: codedPng(0x0a02, root), c: codedPng(0x0a03, root), still: codedPng(0x0b00, root) };
  const dbl = await startGeminiDouble({ fallback: { kind: 'pictures', pngs: [pics.a] } });
  const target = await startGeminiDouble({ host: DOUBLE_PRIVATE_HOST, requireKey: false, fallback: { kind: 'pictures', pngs: [pics.c] } });
  const seenAtBoot = dbl.seen.length;
  const s = await startServer({ port: 0, dataDir: path.join(root, 'data'), importReserveBytes: 1024 ** 2, speechPython: null, voicePython: null, backupDir: null }, {
    // TEST/PROOF seam (labelled): the adapter against the double and the policy that lets the downloader reach 127.0.0.9 / 127.0.0.10
    generateTest: { adapters: { gemini: createGeminiAdapter({ baseUrl: dbl.url }) }, addressPolicy: doublePolicy(defaultAddressPolicy) },
  } as Parameters<typeof startServer>[1]);
  const c = client(() => s);
  const bodies: string[] = [];
  const api: World['api'] = async (...a) => { const r = await c.api(...a); bodies.push(r.raw.toString('latin1')); return r; };
  const rpc: World['rpc'] = async (...a) => { const r = await c.rpc(...a); bodies.push(JSON.stringify(r)); return r; };
  const pid = (await api('owner', 'POST', '/api/v1/projects', { name: 'gen proof' })).body.project.id as string;
  const up = await fetch(`${s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${s.auth.tokens.agent}`, 'x-filename': 'pond-still.png', connection: 'close' }, body: new Uint8Array(pics.still) }); await settleImports({ origin: s.url, headers: { authorization: `Bearer ${s.auth.tokens.agent}` } }, pid);
  const stillId = ((await up.json()) as { assetId: string }).assetId;
  return { s, root, dbl, target, pid, api, rpc, toolJson: c.toolJson, pics, stillId, seenAtBoot, bodies };
}
export async function closeGenerateProofServer(): Promise<void> {
  if (!worldP) return;
  const w = await worldP; worldP = null;
  if (typeof w === 'string') return;
  await w.s.close?.(); await w.dbl.close(); await w.target.close();
  fs.rmSync(w.root, { recursive: true, force: true });
}

const TERMINAL = new Set(['held', 'refused', 'failed', 'canceled']);
async function waitJob(w: World, jobId: string, who: 'owner' | 'agent' = 'owner', ms = 30_000): Promise<any> {
  const t = Date.now();
  for (;;) {
    const r = await w.api(who, 'GET', `/api/v1/projects/${w.pid}/generate/${jobId}`);
    if (r.status !== 200) throw new Error(`GET job ${r.status} ${short(r.body)}`);
    if (TERMINAL.has(r.body.state)) return r.body;
    if (Date.now() - t > ms) throw new Error(`job ${jobId} still ${r.body.state}`);
    await sleep(60);
  }
}
const start = async (w: World, body: Record<string, unknown>, who: 'owner' | 'agent' = 'owner') => w.api(who, 'POST', `/api/v1/projects/${w.pid}/generate`, { service: 'gemini', model: MODEL, size: SIZE, ...body });
const revision = (w: World) => w.s.store.getProject(w.pid).revision;
const geminiOf = (list: any[]) => list.find((g: any) => g.id === 'gemini');
async function setMode(w: World, mode: 'open' | 'guarded') { const r = await w.api('owner', 'PUT', '/api/v1/autonomy', { mode }); if (r.status !== 200) throw new Error(`mode ${mode}: ${r.status} ${short(r.body)}`); }

// ---------- the checks ----------
type Check = (w: World) => Promise<CheckResult>;
const CHECKS: Record<GenerateServerCheck, Check> = {
  async G1(w) {
    const none = await w.api('owner', 'GET', '/api/v1/generate');
    const g = geminiOf(none.body);
    if (g?.state !== 'not_connected' || !g.next?.he || !g.next?.en) return `with no key: ${short(g)}`;
    if (w.dbl.seen.length !== w.seenAtBoot) return `the double was reached with no key (${w.dbl.seen.length - w.seenAtBoot} requests)`;
    const ak = await w.api('owner', 'PUT', '/api/v1/agent/providers/gemini/key', { key: AGENT_DOUBLE_KEY });
    if (ak.status !== 200) return `agent key: ${ak.status} ${short(ak.body)}`;
    const viaAgent = geminiOf((await w.api('owner', 'GET', '/api/v1/generate')).body);
    if (viaAgent?.state !== 'ready' || viaAgent.keySource !== 'agent') return `with only the agent's key: ${short(viaAgent)}`;
    const k = await w.api('owner', 'PUT', '/api/v1/generate/gemini/credentials', { key: GEMINI_DOUBLE_KEY });
    if (k.status !== 200) return `generate key: ${k.status} ${short(k.body)}`;
    const own = geminiOf((await w.api('owner', 'GET', '/api/v1/generate')).body);
    if (own?.state !== 'ready' || own.keySource !== 'generate') return `with a stored generate key: ${short(own)}`;
    if (w.dbl.seen.length !== w.seenAtBoot) return 'listing reached the double';
    evidence.G1 = { noKey: g.state, next: g.next, agentOnly: viaAgent.keySource, stored: own.keySource, doubleRequests: 0 };
    return true;
  },
  async G2(w) {
    const e = await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/generate/estimate`, { service: 'gemini', model: MODEL, task: 'image', prompt: PROMPT, candidates: 2, size: SIZE });
    if (e.status !== 200) return `estimate: ${e.status} ${short(e.body)}`;
    if (e.body.cents !== 12 || e.body.basis !== 'price-table' || e.body.priceReadAt !== '2026-11-26') return `the estimate of 2 pictures at 2K: ${short({ cents: e.body.cents, basis: e.body.basis, readAt: e.body.priceReadAt })}`;
    if (e.body.sent?.length !== 0) return `words only, yet sent: ${short(e.body.sent)}`;
    if (w.dbl.seen.length !== w.seenAtBoot) return 'the estimate reached the double';
    // the price-unknown half: the catalog has no row without a price; it needs W1's owner price override (prices.ts) — W1's unit test
    evidence.G2 = { cents: e.body.cents, basis: e.body.basis, priceReadAt: e.body.priceReadAt, sentLine: e.body.sentLine, priceUnknownHalf: 'not run here: no priceless catalog row; W1 unit test' };
    return true;
  },
  async G3(w) {
    const before = w.dbl.seen.length;
    w.dbl.answers.push({ kind: 'pictures', pngs: [w.pics.a] }, { kind: 'pictures', pngs: [w.pics.b] });
    const r = await start(w, { task: 'image', prompt: PROMPT, candidates: 2 });
    if (r.status !== 202) return `start: ${r.status} ${short(r.body)}`;
    const job = await waitJob(w, r.body.jobId);
    if (job.state !== 'held') return `the job ended ${job.state}: ${short(job.failure ?? job.refused)}`;
    const got = w.dbl.seen.slice(before);
    if (got.length !== 2) return `the double got ${got.length} requests for 2 candidates`;
    const expected = JSON.stringify(geminiRequestBody({ prompt: PROMPT, input: null }, SIZE));
    for (const s of got) {
      if (JSON.stringify(JSON.parse(s.body)) !== expected) return `the body differs from the typed words alone: ${s.body.slice(0, 300)}`;
      if (s.body.includes(w.pid) || s.body.includes('gen proof')) return 'project data in the body';
    }
    (evidence as any).G3 = { jobId: job.jobId, requests: got.length, sentLine: job.sentLine };
    (w as any).wordsJob = job;
    // image-edit (C5): the picture the double received is the one the job says it sent
    const b2 = w.dbl.seen.length;
    w.dbl.answers.push({ kind: 'pictures', pngs: [w.pics.c] });
    const e = await start(w, { task: 'image-edit', prompt: 'make the pond green', candidates: 1, inputAssetId: w.stillId });
    if (e.status !== 202) return `image-edit start: ${e.status} ${short(e.body)}`;
    const ej = await waitJob(w, e.body.jobId);
    const recv = w.dbl.seen.slice(b2)[0];
    if (!recv?.pictureSha256 || ej.sent?.[0]?.sha256 !== recv.pictureSha256) return `received ${recv?.pictureSha256} vs sent ${short(ej.sent)}`;
    if (!/pond-still|picture/.test(`${ej.sentLine?.en}`) || !ej.sentLine?.he) return `the sent line does not name the picture: ${short(ej.sentLine)}`;
    (evidence as any).G3.edit = { received: recv.pictureSha256, sent: ej.sent[0].sha256, sentLine: ej.sentLine };
    return true;
  },
  async G4(w) {
    const job = (w as any).wordsJob;
    if (!job) return 'G3 did not leave a held job';
    const rev = revision(w);
    if (job.candidates?.length !== 2) return `candidates: ${short(job.candidates)}`;
    const codes: (number | null)[] = [];
    for (const c of job.candidates) {
      if (c.kind !== 'image' || c.w !== 512 || c.h !== 288 || !/^sha256:[0-9a-f]{64}$/.test(c.contentHash) || !c.url) return `candidate ${c.index}: ${short(c)}`;
      const r = await w.api('owner', 'GET', `/api/v1/projects/${w.pid}/generate/${job.jobId}/candidates/${c.index}`);
      if (r.status !== 200) return `candidate ${c.index} bytes: ${r.status}`;
      codes.push(codeOf(r.raw));
    }
    if (codes.join() !== [0x0a01, 0x0a02].join()) return `the candidates read back ${short(codes)}`;
    if (revision(w) !== rev) return 'the revision moved while holding';
    evidence.G4 = { codes, revision: rev };
    return true;
  },
  async G5(w) {
    const job = (w as any).wordsJob;
    const rev = revision(w);
    const a = await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/generate/${job.jobId}/apply`, { candidate: 0, place: { start: { value: '0', timescale: 1 } } });
    if (a.status !== 200) return `apply: ${a.status} ${short(a.body)}`;
    if (revision(w) !== rev + 1) return `apply made ${revision(w) - rev} revisions`;
    const asset = w.s.store.getProject(w.pid).doc.assets[a.body.assetId] as any;
    const g = asset?.provenance?.generation;
    if (!g || g.service !== 'gemini' || g.model !== MODEL || g.prompt !== PROMPT || g.candidate?.index !== 0 || g.candidate?.of !== 2 || g.watermark !== 'synthid' || g.cost?.estimatedCents == null) return `the record: ${short(g)}`;
    (w as any).appliedClip = a.body.clipId;
    const u = await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/undo`, {});
    const after = w.s.store.getProject(w.pid).doc;
    if (u.status !== 200 || after.assets[a.body.assetId] || JSON.stringify(after).includes(a.body.clipId)) return `one undo left ${short({ status: u.status, asset: !!after.assets[a.body.assetId] })}`;
    await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/redo`, {});
    evidence.G5 = { assetId: a.body.assetId, record: g };
    return true;
  },
  async G6(w) {
    const job = (w as any).wordsJob, clip = (w as any).appliedClip;
    if (!clip) return 'G5 left no clip';
    const r = await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/generate/${job.jobId}/apply`, { candidate: 1, replaceClipId: clip });
    if (r.status !== 200) return `replace: ${r.status} ${short(r.body)}`;
    // a sound clip: a synthetic 1 s tone, uploaded and placed
    const wav = path.join(w.root, 'tone.wav');
    execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=1', wav]);
    const up = await fetch(`${w.s.url}/api/v1/projects/${w.pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${w.s.auth.tokens.agent}`, 'x-filename': 'tone.wav', connection: 'close' }, body: new Uint8Array(fs.readFileSync(wav)) }); await settleImports({ origin: w.s.url, headers: { authorization: `Bearer ${w.s.auth.tokens.agent}` } }, w.pid);
    const soundId = ((await up.json()) as { assetId: string }).assetId;
    const tx = await w.api('agent', 'POST', `/api/v1/projects/${w.pid}/transactions`, { ops: [{ op: 'add_clip', args: { assetId: soundId, start: { value: '5', timescale: 1 } } }] });
    const soundClip = tx.body?.results?.[0]?.output?.clipId;
    if (!soundClip) return `the sound clip: ${short(tx.body)}`;
    const rev = revision(w);
    const bad = await w.api('owner', 'POST', `/api/v1/projects/${w.pid}/generate/${job.jobId}/apply`, { candidate: 1, replaceClipId: soundClip });
    const why = (b: any) => b?.error?.details?.why ?? b?.details?.why ?? b?.code;
    if (bad.status < 400 || why(bad.body) !== 'gen_then_kind') return `a picture for a sound clip: ${bad.status} ${short(bad.body)}`;
    // the Hebrew is the interface's, from the shared refusal table (i18n translateRefusal; the server answers English like every route)
    const heLine = translateRefusal('he', String(bad.body?.error?.message ?? ''));
    if (!heLine || !/[֐-׿]/.test(heLine)) return `no Hebrew wording for the refusal in the shared table: ${short(bad.body)}`;
    const he = { body: heLine };
    if (revision(w) !== rev) return 'the refusal changed the project';
    evidence.G6 = { replaced: r.body, refusedEn: bad.body, refusedHe: he.body };
    return true;
  },
  async G9(w) {
    const before = w.dbl.seen.length;
    w.dbl.answers.push({ kind: 'refusal', via: 'finish', code: 'IMAGE_SAFETY', text: 'double: this picture was not made (stand-in safety answer)' });
    const r = await start(w, { task: 'image', prompt: 'a stand-in request the double refuses', candidates: 1 });
    if (r.status !== 202) return `start: ${r.status} ${short(r.body)}`;
    const job = await waitJob(w, r.body.jobId);
    await sleep(300);
    if (job.state !== 'refused' || job.refused?.providerCode !== 'IMAGE_SAFETY' || job.refused?.providerText !== 'double: this picture was not made (stand-in safety answer)') return `refusal: ${short({ state: job.state, refused: job.refused })}`;
    if (job.candidates?.length) return 'a refused job holds candidates';
    if (w.dbl.seen.length - before !== 1) return `the double was called ${w.dbl.seen.length - before} times (a retry?)`;
    if (!job.cost?.ledger?.length || job.cost.ledger.some((l: any) => l.state !== 'released')) return `ledger: ${short(job.cost?.ledger)}`;
    evidence.G9 = { refused: job.refused, ledger: job.cost.ledger };
    return true;
  },
  async G10(w) {
    const lie = lyingPictures(w.pics.a);
    const out: Record<string, unknown> = {};
    for (const [name, png] of Object.entries(lie)) {
      w.dbl.answers.push({ kind: 'pictures', pngs: [png] });
      const r = await start(w, { task: 'image', prompt: `stand-in lying output: ${name}`, candidates: 1 });
      if (r.status !== 202) return `${name} start: ${r.status} ${short(r.body)}`;
      const job = await waitJob(w, r.body.jobId);
      if (job.state !== 'failed' || job.failure?.code !== 'output_invalid' || !job.failure?.message) return `${name}: ${short({ state: job.state, failure: job.failure })}`;
      if (!job.cost?.ledger?.length || job.cost.ledger.some((l: any) => l.state !== 'settled')) return `${name} ledger: ${short(job.cost?.ledger)}`;
      out[name] = { failure: job.failure, ledger: job.cost.ledger };
    }
    evidence.G10 = out;
    return true;
  },
  async G11(w) {
    const lim = await w.api('owner', 'PUT', '/api/v1/generate/limits', { perRequestCents: 10 });
    if (lim.status !== 200) return `limits: ${lim.status} ${short(lim.body)}`;
    const before = w.dbl.seen.length;
    const r = await start(w, { task: 'image', prompt: PROMPT, candidates: 2 });
    const job = r.status === 202 ? await waitJob(w, r.body.jobId) : null;
    const code = r.status === 202 ? job?.failure?.code : r.body?.error?.code ?? r.body?.code;
    if (code !== 'spend_limit_reached') return `a 12-cent request under a 10-cent limit: ${r.status} ${short(job ?? r.body)}`;
    if (w.dbl.seen.length !== before) return 'the double was reached past the limit';
    const view = await w.api('owner', 'GET', '/api/v1/generate/limits');
    await w.api('owner', 'PUT', '/api/v1/generate/limits', { perRequestCents: 100 });
    evidence.G11 = { refused: code, monthView: { spentCents: view.body.spentCents, heldCents: view.body.heldCents, limits: view.body.limits } };
    if (typeof view.body.spentCents !== 'number' || view.body.spentCents <= 0) return `the month view counts no spending after G3–G10: ${short(view.body)}`;
    return true;
  },
  async G12(w) {
    try {
      await setMode(w, 'open');
      const before = w.dbl.seen.length;
      w.dbl.answers.push({ kind: 'pictures', pngs: [w.pics.b] });
      const m = await w.rpc('agent', 'tools/call', { name: 'generate', arguments: { projectId: w.pid, service: 'gemini', model: MODEL, task: 'image', prompt: 'an agent\'s stand-in request', candidates: 1, size: SIZE } });
      const ans = w.toolJson(m);
      if (m.error || m.result?.isError || !ans.jobId) return `MCP generate in open mode: ${short(m)}`;
      const job = await waitJob(w, ans.jobId, 'agent');
      if (job.state !== 'held' || w.dbl.seen.length - before !== 1) return `open-mode job: ${short({ state: job.state, failure: job.failure })}`;
      const ow = await w.api('owner', 'GET', '/api/v1/open-warnings');
      const row = (ow.body.entries ?? []).find((e: any) => e.warning?.code === 'agent_generate' && e.jobId === ans.jobId);
      if (!row) return `no agent_generate row: ${short(ow.body.entries?.slice(0, 3))}`;
      await setMode(w, 'guarded');
      const g = await w.rpc('agent', 'tools/call', { name: 'generate', arguments: { projectId: w.pid, service: 'gemini', model: MODEL, task: 'image', prompt: 'refused in guarded mode', candidates: 1, size: SIZE } });
      if (!JSON.stringify(g).includes('generate_guarded')) return `guarded mode: ${short(g)}`;
      evidence.G12 = { openJob: ans.jobId, warning: row.warning, guarded: 'generate_guarded' };
      return true;
    } finally { await setMode(w, 'guarded').catch(() => undefined); }
  },
  async G13(w) {
    // the redirect half (C4): a stand-in API host list of both doubles would be needed for the server to follow it; with the real
    // apiHosts (the double's host only) the redirect is refused before any byte reaches the target, which carries no key either way
    const tBefore = w.target.seen.length;
    w.dbl.answers.push({ kind: 'redirect', to: `${w.target.url}/v1beta/models/${MODEL}:generateContent`, status: 307 });
    const r = await start(w, { task: 'image', prompt: 'stand-in request the double redirects', candidates: 1 });
    const job = r.status === 202 ? await waitJob(w, r.body.jobId) : null;
    const leaked = w.target.seen.slice(tBefore).filter((s) => Object.keys(s.headers).some((h) => h.toLowerCase() === 'x-goog-api-key'));
    if (leaked.length) return 'the redirect target received x-goog-api-key';
    // the walk: answers, job rows, events, log lines, files of the data folder
    const keys = [GEMINI_DOUBLE_KEY, AGENT_DOUBLE_KEY];
    const rows = JSON.stringify(w.s.store.db.prepare('SELECT * FROM jobs').all());
    const ledger = JSON.stringify(w.s.store.db.prepare('SELECT * FROM budget_ledger').all());
    for (const k of keys) {
      if (w.bodies.some((b) => b.includes(k))) return `an answer body carries a key (${k.slice(0, 8)}…)`;
      if (rows.includes(k) || ledger.includes(k)) return `a job or ledger row carries a key (${k.slice(0, 8)}…)`;
      const files = filesContaining(w.s.cfg.dataDir, k).filter((f) => !/^agent[\\/]keys[\\/]/.test(f));
      if (files.length) return `files carry a key: ${files.join(', ')}`;
    }
    evidence.G13 = { redirectJob: job?.state ?? r.status, redirectFailure: job?.failure?.code ?? null, targetRequests: w.target.seen.length - tBefore, keysWalked: 2, bodies: w.bodies.length };
    return true;
  },
  async G16(w) {
    const pf = await w.api('owner', 'GET', `/api/v1/projects/${w.pid}/preflight`);
    const issues: any[] = pf.body?.issues ?? [];
    const line = issues.find((i) => /Gemini/.test(i.message ?? '') && /YouTube/.test(i.message ?? ''));
    if (!line) return `no export reminder names Gemini with the YouTube sentence: ${short(issues.map((i) => i.code))}`;
    evidence.G16 = line;
    return true;
  },
};

export const GENERATE_PROOF_SERVER = {
  name: 'server (W2)',
  evidence,
  checks: Object.fromEntries(Object.entries(CHECKS).map(([id, run]) => [id, async (): Promise<CheckResult> => {
    if (!built()) return NOT_BUILT;
    const w = await world();
    if (typeof w === 'string') return w;
    try { return await run(w); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 600)}`; }
  }])) as Record<GenerateServerCheck, () => Promise<CheckResult>>,
};

if (import.meta.url === `file://${process.argv[1]}`) {
  let failed = 0, blocked = 0;
  for (const [id, run] of Object.entries(GENERATE_PROOF_SERVER.checks)) {
    const r = await run();
    if (r === true) console.log(`PASS ${id}`); else if (r.startsWith('BLOCKED')) { blocked++; console.log(`BLOCKED ${id} ${r}`); } else { failed++; console.log(`FAIL ${id} ${r}`); }
  }
  await closeGenerateProofServer();
  process.exit(failed ? 1 : blocked ? 2 : 0);
}
