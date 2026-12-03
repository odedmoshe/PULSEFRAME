/**
 * pnpm proof:understand, part server (W2): checks 1, 1b, 3, 5, 6, 7, 8, 13, 14, 15, 16 of understand-proof.ts UNDERSTAND_PROOF_CHECKS,
 * plus 16b (an automatic run with a cloud describer spends nothing) and 16c (the per-job spend limit stops the job honestly).
 *
 * WHAT RUNS: the real server (startServer on port 0, the import queue, the derivatives that make the proxy, the describe job, the
 * agent providers and ledger) for 1–13 and 16; for 14 and 15 the real runtime composed in this process over its own Store and
 * FifoComputeLane, so the export flag is the lane's own `setExportActive`, the very call export.ts makes around a server export
 * (no browser export runs here). THE DESCRIBER is the LABELLED TEST-DOUBLE-describer/1 (understand/testDescriber.ts) placed in the
 * openai-chat family's slot; the llama.cpp preset is pointed at it with model "TEST-DOUBLE-describer/1" marked seeing — written into
 * the data directory by this proof in place of the owner's connect card (the owner's floor), never a key. For 16 and 16c a cloud
 * preset is given a LABELLED fake key «TEST-NOT-A-REAL-KEY» that never leaves this process (the double answers; no socket is opened).
 * It proves plumbing and frame alignment (the barcode of every frame the double was sent equals the span's key), never quality.
 * FIXTURES: understand-fixtures.ts (U1, U2 with the picture 0.5 s late, a PNG photo, a sound file), made here and deleted at the end.
 * Stand-alone: `tsx packages/evals/src/understand-proof.server.ts` (exit 0 all pass, 1 a failure). Run through the heavy queue.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import * as T from '@pulseframe/time';
import { cutFramesOf, UNDERSTAND_ACTOR, UNDERSTAND_BUILT, UNDERSTAND_JOB_TYPE, UNDERSTAND_SETTINGS_FILE, type FootageNotesData, type ProjectDocument } from '@pulseframe/core';
import { AGENT_MODEL_TABLE, type AgentModelAdapter } from '@pulseframe/providers';
import { startServer, type RunningServer } from '../../../apps/server/src/index.ts';
import { AgentKeyStore } from '../../../apps/server/src/agent/keys.ts';
import { createAgentProviders } from '../../../apps/server/src/agent/providers.ts';
import { NEVER_BACKED_UP } from '../../../apps/server/src/backup.ts';
import { loadConfig } from '../../../apps/server/src/config.ts';
import { Derivatives } from '../../../apps/server/src/derive.ts';
import { Governance } from '../../../apps/server/src/governance.ts';
import { ingestUpload } from '../../../apps/server/src/ingest.ts';
import { FifoComputeLane } from '../../../apps/server/src/lane.ts';
import { Store } from '../../../apps/server/src/store.ts';
import { getNotes, getNotesJson, getSpans } from '../../../apps/server/src/understand/notesDb.ts';
import { createUnderstandRuntime } from '../../../apps/server/src/understand/runtime.ts';
import { createTestDescriber, PLANTED, type TestDescriber } from '../../../apps/server/src/understand/testDescriber.ts';
import { makeUnderstandFixtures } from './understand-fixtures.ts';
import type { UnderstandProofPart } from './understand-proof.core.ts';

const MODEL = 'TEST-DOUBLE-describer/1';
const FAKE_KEY = 'TEST-NOT-A-REAL-KEY';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (what: string, got: unknown) => `${what}: ${JSON.stringify(got).slice(0, 700)}`;
const evidence: Record<string, unknown> = { describer: 'TEST-DOUBLE-describer/1 (labelled test double; no model was run)' };

/** The owner's connect card, stood in for on disk: llama.cpp pointed at the double's model name (no key; local preset). */
function connectDouble(dataDir: string): void {
  new AgentKeyStore(dataDir).writeSettings({ providerId: 'llamacpp', baseUrl: 'http://127.0.0.1:9931/v1', model: MODEL });
}
const adaptersOf = (d: TestDescriber) => new Map<'anthropic-messages' | 'openai-chat', AgentModelAdapter>([['openai-chat', d]]);

interface Ctx {
  root: string; files: Record<'u1' | 'u2' | 'photo' | 'sound', string>; dataDir: string;
  s: RunningServer; dbl: TestDescriber; ownerCookie: string;
  p1: string; ids: Record<string, string>;
}
let ctx: Ctx | null = null;

async function api(c: Ctx, method: string, p: string, body?: unknown, who: 'agent' | 'owner' = 'agent'): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = who === 'agent' ? { authorization: `Bearer ${c.s.auth.tokens.agent}` } : { origin: c.s.url, cookie: c.ownerCookie };
  const r = await fetch(`${c.s.url}/api/v1${p}`, { method, headers: { ...headers, connection: 'close', ...(body === undefined ? {} : { 'content-type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, body: (r.headers.get('content-type') ?? '').includes('json') ? await r.json() : null };
}
async function upload(c: Ctx, pid: string, file: string, name: string): Promise<string> {
  const r = await fetch(`${c.s.url}/api/v1/projects/${pid}/assets`, { method: 'POST', headers: { authorization: `Bearer ${c.s.auth.tokens.agent}`, 'x-filename': name, connection: 'close' }, body: fs.readFileSync(file) });
  const b = await r.json() as any;
  if (r.status !== 201) throw new Error(`upload ${name}: ${r.status} ${JSON.stringify(b).slice(0, 300)}`);
  return b.assetId;
}
async function jobDone(c: Ctx, jobId: string, ms = 240_000): Promise<any> {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const j = (await api(c, 'GET', `/jobs/${jobId}`)).body;
    if (['succeeded', 'failed', 'canceled'].includes(j.status)) return j;
    await sleep(200);
  }
  throw new Error(`job ${jobId} did not finish`);
}
const jobsOf = (s: RunningServer, pid: string) => (s.store.db.prepare('SELECT id FROM jobs WHERE project_id = ? AND type = ? ORDER BY created_at').all(pid, UNDERSTAND_JOB_TYPE) as { id: string }[]).map((r) => r.id);
async function lastJob(c: Ctx, pid: string, ms = 30_000): Promise<string> {
  for (const end = Date.now() + ms; Date.now() < end;) { const j = jobsOf(c.s, pid).at(-1); if (j) return j; await sleep(100); }
  throw new Error('no understand job was started');
}
const docOf = (c: Ctx, pid: string): ProjectDocument => c.s.store.wholeProject(pid).doc;
const notesOf = (c: Ctx, pid: string, assetId: string): FootageNotesData | null => {
  const a = docOf(c, pid).assets[assetId]!, p = docOf(c, pid).analyses?.[assetId]?.notes;
  if (!p) return null;
  const g = getNotes(c.s.store.db, a.contentHash, p.producer);
  return g && g.digest === p.data ? g.data : null;
};
const fmt = (v: number) => `F${v >> 12}-${v & 0xfff}`;

/** PF_UND_DEBUG=1: every understand job row change on stderr (progress of a long run). */
function watchJobs(s: RunningServer): void {
  if (!process.env.PF_UND_DEBUG) return;
  s.store.events.on('job', (j: { id: string; type: string; projectId: string; status: string; stage: string | null }) => { if (j.type === UNDERSTAND_JOB_TYPE) console.error(`[job] ${new Date().toISOString().slice(11, 23)} ${j.id} ${j.projectId} ${j.status} ${j.stage ?? ''}`); });
}
async function setup(): Promise<Ctx> {
  if (ctx) return ctx;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-und-proof-'));
  const files = await makeUnderstandFixtures(path.join(root, 'fx'));
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(dataDir);
  connectDouble(dataDir);
  const dbl = createTestDescriber();
  const s = await startServer({ port: 0, dataDir, backupDir: null }, { agent: { adapters: adaptersOf(dbl) } });
  const ownerCookie = s.auth.issueSession(new Request(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner } })).split(';')[0]!;
  ctx = { root, files, dataDir, s, dbl, ownerCookie, p1: '', ids: {} };
  watchJobs(s);
  const set = await api(ctx, 'PUT', '/understand/settings', { auto: true, density: 10, describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 3 } });
  if (set.status !== 200 || set.body.describer.state !== 'ready') throw new Error(fail('settings', set));
  ctx.p1 = (await api(ctx, 'POST', '/projects', { name: 'understand proof' })).body.project.id;
  return ctx;
}

const checks: Record<string, () => Promise<true | string>> = {
  async '1'() {
    const c = await setup();
    c.ids.u1 = await upload(c, c.p1, c.files.u1, 'u1.mp4');
    const job = await jobDone(c, await lastJob(c, c.p1));
    if (job.status !== 'succeeded' || job.actor !== UNDERSTAND_ACTOR) return fail('the automatic job', { status: job.status, actor: job.actor, error: job.error });
    const doc = docOf(c, c.p1);
    const cuts = cutFramesOf(doc, c.ids.u1);
    const sc = doc.analyses[c.ids.u1]?.scenes;
    if (JSON.stringify(cuts) !== '[150,270]' || sc?.origin.createdBy !== UNDERSTAND_ACTOR) return fail('U1 cuts', { cuts, by: sc?.origin.createdBy });
    if (job.output.shotsCommits.length !== 1) return fail('one shots commit for the pass', job.output.shotsCommits);
    // U2 (picture 0.5 s late), measured on the proxy with the proxy's own start: imported with auto OFF, then one requested job
    await api(c, 'PUT', '/understand/settings', { auto: false });
    c.ids.u2 = await upload(c, c.p1, c.files.u2, 'u2.mp4');
    c.ids.photo = await upload(c, c.p1, c.files.photo, 'photo.png');
    c.ids.sound = await upload(c, c.p1, c.files.sound, 'sound.wav');
    await sleep(300);
    if (jobsOf(c.s, c.p1).length !== 1) return fail('auto off started a job', jobsOf(c.s, c.p1));
    const st = await api(c, 'POST', `/projects/${c.p1}/understand`, {});
    if (st.status !== 202) return fail('start', st);
    const j2 = await jobDone(c, st.body.jobId);
    c.ids.job2 = j2.id;
    const d2 = docOf(c, c.p1);
    const u2 = d2.assets[c.ids.u2]!;
    const cuts2 = cutFramesOf(d2, c.ids.u2);
    evidence.u2 = { startTime: u2.video?.startTime, cutTimes: d2.analyses[c.ids.u2]?.scenes?.cuts, cutFrames: cuts2, method: d2.analyses[c.ids.u2]?.scenes?.origin.method };
    if (j2.status !== 'succeeded' || JSON.stringify(cuts2) !== '[150,270]') return fail('U2 cut frames on the proxy', evidence.u2);
    if (!/editing proxy/.test(d2.analyses[c.ids.u2]!.scenes!.origin.method)) return fail('U2 measured on the proxy', d2.analyses[c.ids.u2]!.scenes!.origin.method);
    return true;
  },
  async '1b'() {
    const c = await setup();
    const p2 = (await api(c, 'POST', '/projects', { name: 'understand proof 2' })).body.project.id;
    // another producer (2 frames a span), so project 2's run has spans to describe; slow calls keep it open when the start arrives
    await api(c, 'PUT', '/understand/settings', { auto: true, describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 2 } });
    c.dbl.gate = () => new Promise((r) => setTimeout(r, 400));
    const u2b = await upload(c, p2, c.files.u2, 'u2-again.mp4'); // same bytes: the proxy row exists, no derivative event
    const jobId = await lastJob(c, p2);
    const st = await api(c, 'POST', `/projects/${p2}/understand`, {});
    const job = await jobDone(c, jobId);
    c.dbl.gate = null;
    await api(c, 'PUT', '/understand/settings', { auto: false, describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 3 } });
    const cuts = cutFramesOf(docOf(c, p2), u2b);
    if (job.status !== 'succeeded' || JSON.stringify(cuts) !== '[150,270]' || docOf(c, p2).analyses[u2b]!.scenes!.origin.createdBy !== UNDERSTAND_ACTOR) return fail('second project', { status: job.status, cuts });
    if (st.status !== 202 || st.body.jobId !== jobId || st.body.joined !== true) return fail('a start while it runs joins it', st);
    if (!docOf(c, p2).analyses[u2b]?.notes) return fail('the shared file got its pointer in project 2', docOf(c, p2).analyses[u2b]);
    return true;
  },
  async '3'() {
    const c = await setup();
    for (const id of [c.ids.u1!, c.ids.u2!]) {
      const n = notesOf(c, c.p1, id);
      if (!n || n.spans.length !== 4) return fail('notes of a clip', n?.spans.length);
      for (const s of n.spans) if (s.state !== 'described' || s.keys.length !== 3) return fail('a span', s);
    }
    // every call's frames, read by barcode, are the span's keys in order (clip 1 = U1, clip 2 = U2)
    const want = new Set<string>();
    for (const [id, clip] of [[c.ids.u1!, 1], [c.ids.u2!, 2]] as const) for (const s of notesOf(c, c.p1, id)!.spans) want.add(s.keys.map((k) => `F${clip}-${k}`).join(','));
    const seen = new Set(c.dbl.seen.map((v) => v.map(fmt).join(',')));
    for (const w of want) if (!seen.has(w)) return fail('a span\'s keys never reached the describer', { want: w, seen: [...seen].slice(0, 12) });
    // the on-screen text the double read is the keys too (what the notes store came from the frames)
    for (const s of notesOf(c, c.p1, c.ids.u1!)!.spans) if (JSON.stringify(s.text) !== JSON.stringify(s.keys.map((k) => `F1-${k}`))) return fail('stored on-screen text', s);
    evidence.keys = { u1: notesOf(c, c.p1, c.ids.u1!)!.spans.map((s) => s.keys), u2: notesOf(c, c.p1, c.ids.u2!)!.spans.map((s) => s.keys) };
    return true;
  },
  async '5'() {
    const c = await setup();
    const n = notesOf(c, c.p1, c.ids.photo!);
    if (!n || n.spans.length !== 1 || n.rate !== null || JSON.stringify(n.spans[0]!.keys) !== '[0]' || JSON.stringify(n.spans[0]!.text) !== '["F3-0"]') return fail('the photo', n);
    if (docOf(c, c.p1).analyses[c.ids.sound!]?.notes) return fail('the sound file got a pointer', docOf(c, c.p1).analyses[c.ids.sound!]);
    const j = (await api(c, 'GET', `/jobs/${c.ids.job2}`)).body;
    if (j.output.files.skipped.no_picture !== 1) return fail('skipped no_picture', j.output.files);
    return true;
  },
  async '6'() {
    const c = await setup();
    const j = (await api(c, 'GET', `/jobs/${c.ids.job2}`)).body;
    if (j.output.notesCommits.length !== 1 || j.output.notesCommits[0].assets !== 2) return fail('one notes revision for U2 and the photo', j.output.notesCommits);
    const tx = j.output.notesCommits[0].transactionId as string;
    const row = c.s.store.db.prepare('SELECT actor, revision FROM transactions WHERE id = ?').get(tx) as { actor: string; revision: number };
    if (row.actor !== UNDERSTAND_ACTOR && row.actor !== j.actor) return fail('actor', row);
    const status = (await api(c, 'GET', `/projects/${c.p1}/understand`)).body;
    const rowU2 = status.assets.find((a: any) => a.assetId === c.ids.u2);
    if (rowU2?.transactionId !== tx || rowU2.state !== 'described') return fail('status row', rowU2);
    const before = c.s.store.replay(c.p1, row.revision - 1).doc.analyses;
    const undo = await api(c, 'POST', `/projects/${c.p1}/undo`, { transactionId: tx }, 'owner');
    if (undo.status !== 200) return fail('undo by transaction id', undo);
    const after = docOf(c, c.p1).analyses;
    if (JSON.stringify(after[c.ids.u2!]) !== JSON.stringify(before[c.ids.u2!]) || JSON.stringify(after[c.ids.photo!]) !== JSON.stringify(before[c.ids.photo!])) return fail('the analyses are restored exactly', { after: after[c.ids.u2!], before: before[c.ids.u2!] });
    // attach again (no call: the notes exist), hand-edit U2's scenes, then the undo of that notes revision is refused
    const calls = c.dbl.calls;
    const again = await jobDone(c, (await api(c, 'POST', `/projects/${c.p1}/understand`, {})).body.jobId);
    if (c.dbl.calls !== calls || again.output.notesCommits.length !== 1) return fail('re-attached without calls', { calls: c.dbl.calls - calls, commits: again.output.notesCommits });
    c.ids.notesTx2 = again.output.notesCommits[0].transactionId;
    const edit = await api(c, 'POST', `/projects/${c.p1}/transactions`, { ops: [{ op: 'edit_analysis', args: { assetId: c.ids.u2, kind: 'scenes', add: [T.normalize(T.frameTime(15 + 600, { num: 30, den: 1 }))] } }] });
    if (edit.status !== 200) return fail('hand edit', edit);
    const refused = await api(c, 'POST', `/projects/${c.p1}/undo`, { transactionId: c.ids.notesTx2 }, 'owner');
    if (refused.status !== 409 || refused.body.error.code !== 'undo_conflict') return fail('undo after a hand edit', refused);
    return true;
  },
  async '13'() {
    const c = await setup();
    const status = (await api(c, 'GET', `/projects/${c.p1}/understand`)).body;
    const r = status.assets.find((a: any) => a.assetId === c.ids.u2);
    if (r?.state !== 'shots_changed') return fail('state after the hand edit', r);
    const cutsBefore = JSON.stringify(docOf(c, c.p1).analyses[c.ids.u2!]!.scenes);
    await jobDone(c, (await api(c, 'POST', `/projects/${c.p1}/understand`, { assetIds: [c.ids.u2] })).body.jobId);
    if (JSON.stringify(docOf(c, c.p1).analyses[c.ids.u2!]!.scenes) !== cutsBefore || !docOf(c, c.p1).analyses[c.ids.u2!]!.scenes!.origin.edited) return fail('the hand-edited cuts were changed', docOf(c, c.p1).analyses[c.ids.u2!]!.scenes);
    return true;
  },
  async '8'() {
    const c = await setup();
    const rows = ['extra_key', 'no_caption', 'english_he', 'length'] as const;
    const first = c.dbl.calls;
    c.dbl.failure = (n) => rows[n - first] ?? null;
    const job = await jobDone(c, (await api(c, 'POST', `/projects/${c.p1}/understand`, { assetIds: [c.ids.u1], redescribe: true })).body.jobId);
    c.dbl.failure = null;
    if (job.status !== 'succeeded' || c.dbl.calls - first !== 4) return fail('the redescribe', { status: job.status, calls: c.dbl.calls - first, error: job.error });
    const n = notesOf(c, c.p1, c.ids.u1!)!;
    const got = n.spans.map((s) => [s.state, s.why ?? null, !!s.caption?.he, !!s.caption?.en]);
    const want = [['failed', 'invalid_reply', false, false], ['failed', 'invalid_reply', false, false], ['described', null, false, true], ['failed', 'reply_cut', false, false]];
    if (JSON.stringify(got) !== JSON.stringify(want)) return fail('failure rows', got);
    const a = docOf(c, c.p1).assets[c.ids.u1!]!;
    const text = getNotesJson(c.s.store.db, a.contentHash, n.producer.id)!.json;
    for (const p of Object.values(PLANTED)) if (text.includes(p)) return fail('a planted string was stored', p);
    const ptr = docOf(c, c.p1).analyses[c.ids.u1!]!.notes!;
    if (ptr.described !== 1 || ptr.failed !== 3) return fail('pointer counts', ptr);
    return true;
  },
  async '7'() {
    const c = await setup();
    // redescribe U1 again; hold the 4th call open, stop the server under it, restart with a fresh double
    const first = c.dbl.calls;
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    c.dbl.gate = (n) => (n - first === 3 ? held : Promise.resolve());
    setTimeout(() => release(), 120_000); // never left holding a call if the check fails early
    const jobId = (await api(c, 'POST', `/projects/${c.p1}/understand`, { assetIds: [c.ids.u1], redescribe: true })).body.jobId;
    for (let i = 0; i < 600 && c.dbl.calls - first < 4; i++) await sleep(100);
    if (c.dbl.calls - first !== 4) return fail('calls before the stop', c.dbl.calls - first);
    c.dbl.gate = null;
    const closing = c.s.close();
    setTimeout(release, 100);
    await closing;
    const dbl2 = createTestDescriber();
    c.s = await startServer({ port: 0, dataDir: c.dataDir, backupDir: null }, { agent: { adapters: adaptersOf(dbl2) } });
    c.ownerCookie = c.s.auth.issueSession(new Request(`${c.s.url}/api/v1/session`, { headers: { origin: c.s.url, 'x-pf-owner-key': c.s.auth.tokens.owner } })).split(';')[0]!;
    c.dbl = dbl2;
    watchJobs(c.s);
    const job = await jobDone(c, jobId);
    const unknown = c.s.store.db.prepare("SELECT job_id AS id, state FROM budget_ledger WHERE job_id LIKE ? ORDER BY created_at").all(`${jobId}:%`) as { id: string; state: string }[];
    evidence.resume = { callsAfterRestart: dbl2.calls, ledger: unknown };
    if (job.status !== 'succeeded' || dbl2.calls !== 1) return fail('resume sent only the span in flight', evidence.resume);
    if (unknown.length !== 5 || unknown.filter((r) => r.state === 'unknown').length !== 1 || unknown[3]!.state !== 'unknown') return fail('the call in flight is recorded unknown', unknown);
    return true;
  },
  async '16'() {
    const c = await setup();
    const g = await api(c, 'GET', '/understand/settings');
    const disk = JSON.parse(fs.readFileSync(path.join(c.dataDir, UNDERSTAND_SETTINGS_FILE), 'utf8'));
    if (JSON.stringify(g.body.settings) !== JSON.stringify(disk) || (fs.statSync(path.join(c.dataDir, UNDERSTAND_SETTINGS_FILE)).mode & 0o777) !== 0o600) return fail('settings round trip', { api: g.body.settings, disk });
    if ((NEVER_BACKED_UP as readonly string[]).includes(UNDERSTAND_SETTINGS_FILE)) return 'the settings file is excluded from backups';
    if (g.body.describer.spendLimitCents !== 25 || !g.body.describer.estimate?.heuristic) return fail('estimate and spend limit shown', g.body.describer);
    const nc = await api(c, 'PUT', '/understand/settings', { describer: { providerId: 'openai', model: 'gpt-6-luna' } });
    if (nc.status !== 409 || nc.body.error.code !== 'describer_not_connected') return fail('not connected', nc);
    const nv = await api(c, 'PUT', '/understand/settings', { describer: { providerId: 'ollama', model: 'some-text-model' } });
    if (nv.status !== 409 || nv.body.error.code !== 'describer_no_vision') return fail('no vision', nv);
    const req = c.dbl.requests.at(-1) ?? null;
    const all = c.s.store.db.prepare("SELECT COUNT(*) AS n FROM budget_ledger WHERE job_id LIKE 'job_%:%'").get() as { n: number };
    evidence.request = req;
    if (!req || req.tools.length !== 0 || 'temperature' in req || req.maxOutputTokens !== 800 || req.cache !== false || req.images !== 3) return fail('describe request', req);
    // one ledger row per call: the rows of every job equal the calls of both doubles of this proof (the first was replaced at the restart)
    if (all.n < c.dbl.calls) return fail('ledger rows', { rows: all.n, calls: c.dbl.calls });
    return true;
  },
  async '16b'() {
    // an automatic run with a CLOUD describer measures shots and spends nothing (owner, 2026-12-01)
    const c = await setup();
    const keys = new AgentKeyStore(c.dataDir);
    keys.writeKey('openai', FAKE_KEY);
    keys.writeSettings({ providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6-luna' });
    const set = await api(c, 'PUT', '/understand/settings', { auto: true, describer: { providerId: 'openai', model: 'gpt-6-luna' } });
    if (set.status !== 200 || set.body.describer.state !== 'ready' || set.body.describer.local !== false) return fail('cloud describer', set);
    const p3 = (await api(c, 'POST', '/projects', { name: 'cloud auto' })).body.project.id;
    const calls = c.dbl.calls;
    await upload(c, p3, c.files.u1, 'u1-cloud.mp4');
    const job = await jobDone(c, await lastJob(c, p3));
    if (job.output.state !== 'needs_request' || c.dbl.calls !== calls) return fail('automatic run with a cloud describer', { state: job.output.state, calls: c.dbl.calls - calls });
    c.ids.p3 = p3;
    return true;
  },
  async '16c'() {
    // the spend limit: a priced row whose one call would pass 25 cents stops the job before any call, honestly
    const c = await setup();
    const keys = new AgentKeyStore(c.dataDir);
    const luna = AGENT_MODEL_TABLE.find((r) => r.providerId === 'openai' && r.id === 'gpt-6-luna')!;
    keys.writeOwnerModels([{ ...luna, priceInPerMTok: 500, priceOutPerMTok: 5000, note: 'TEST row of the proof: prices raised to reach the spend limit' }]);
    const calls = c.dbl.calls;
    const job = await jobDone(c, (await api(c, 'POST', `/projects/${c.ids.p3}/understand`, {})).body.jobId);
    keys.writeOwnerModels([]);
    if (job.status !== 'failed' || job.error?.code !== 'spend_limit_reached' || c.dbl.calls !== calls || !job.error.details?.nextCallBoundCents) return fail('spend limit', { status: job.status, error: job.error, calls: c.dbl.calls - calls });
    evidence.spendLimit = job.error;
    await api(c, 'PUT', '/understand/settings', { auto: false, describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 3 } });
    return true;
  },
};

/** 14 and 15: the runtime composed in this process with its own lane (the export flag is the lane's). */
async function laneChecks(): Promise<Record<'14' | '15', true | string>> {
  const c = await setup();
  const dir = fs.mkdtempSync(path.join(c.root, 'lane-'));
  connectDouble(dir);
  const cfg = { ...loadConfig({}), dataDir: dir, port: 0, backupDir: null };
  const store = new Store(dir);
  const gov = new Governance(store);
  const lane = new FifoComputeLane();
  const derivatives = new Derivatives(store);
  const dbl = createTestDescriber();
  const providers = createAgentProviders(dir, adaptersOf(dbl));
  const rt = createUnderstandRuntime({ cfg, store, gov, lane, derivatives, providers });
  const out: Record<'14' | '15', true | string> = { '14': 'not run', '15': 'not run' };
  try {
    rt.setSettings({ actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] }, { auto: false, describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 1 } });
    const pid = store.createProject({ name: 'lane' }).doc.id;
    const asset = await ingestUpload(store, Readable.toWeb(fs.createReadStream(c.files.u1)) as never, 'u1.mp4', 'user:local', 1 << 30);
    const assetId = store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset } }] }).results[0]!.output!.assetId as string;
    derivatives.ensure(store.getProject(pid).doc.assets[assetId]!);
    const owner = { actor: 'user:local', kind: 'user' as const, scopes: ['observe', 'edit'] as ('observe' | 'edit')[] };
    // 14: the export flag is up before the first call: no call starts until it is down
    lane.setExportActive(true);
    const j1 = await rt.start(owner, pid, {});
    for (let i = 0; i < 400 && !(store.wholeProject(pid).doc.analyses[assetId]?.scenes); i++) await sleep(100);
    await sleep(1500);
    const during = dbl.calls;
    lane.setExportActive(false);
    await rt.jobs.settled(j1.jobId);
    out['14'] = during === 0 && dbl.calls === 4 && store.getJob(j1.jobId).status === 'succeeded' ? true : fail('calls during the export', { during, after: dbl.calls, status: store.getJob(j1.jobId).status });
    evidence.exportWait = { callsWhileExportActive: during, callsAfter: dbl.calls };
    // 15: cancel while the 2nd call is in flight; it finishes (span boundary), nothing is attached, the next run reuses the rows
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    const first = dbl.calls;
    dbl.gate = (n) => (n - first === 1 ? held : Promise.resolve());
    // a new producer (2 frames per span): no complete notes exist for it, so every span is to be described
    rt.setSettings(owner, { describer: { providerId: 'llamacpp', model: MODEL, seeing: true, framesPerSpan: 2 } });
    const j2 = await rt.start(owner, pid, {});
    for (let i = 0; i < 300 && dbl.calls - first < 2; i++) await sleep(100);
    rt.cancel(owner, j2.jobId);
    release();
    await rt.jobs.settled(j2.jobId);
    const st = store.getJob(j2.jobId);
    const hash = store.wholeProject(pid).doc.assets[assetId]!.contentHash;
    const producer = st.output?.producer as string;
    const rows = getSpans(store.db, hash, producer).size;
    if (st.status !== 'canceled' || (st.output?.notesCommits ?? []).length !== 0 || rows !== 2 || store.wholeProject(pid).doc.analyses[assetId]?.notes?.producer === producer) { out['15'] = fail('cancel', { status: st.status, rows, commits: st.output?.notesCommits }); return out; }
    dbl.gate = null;
    const before = dbl.calls;
    const j3 = await rt.start(owner, pid, {});
    await rt.jobs.settled(j3.jobId);
    out['15'] = store.getJob(j3.jobId).status === 'succeeded' && dbl.calls - before === 2 ? true : fail('the next run', { calls: dbl.calls - before, status: store.getJob(j3.jobId).status });
    return out;
  } finally {
    await rt.stop(); await derivatives.stop(); store.close();
  }
}

/** The order the checks must run in (they share one server; an object's integer-like keys would sort first). */
export const SERVER_CHECK_ORDER = ['1', '1b', '3', '5', '6', '13', '8', '7', '14', '15', '16', '16b', '16c'] as const;
export function serverPart(): UnderstandProofPart {
  const lane: { r: Promise<Record<'14' | '15', true | string>> | null } = { r: null };
  const wrap = (fn: () => Promise<true | string>) => async () => { try { return await fn(); } catch (e) { return `threw: ${String((e as Error)?.stack ?? e).slice(0, 700)}`; } };
  const all: Record<string, () => Promise<true | string>> = {};
  for (const k of ['1', '1b', '3', '5', '6', '13', '8', '7']) all[k] = wrap(checks[k]!);
  all['14'] = wrap(async () => (await (lane.r ??= laneChecks()))['14']);
  all['15'] = wrap(async () => (await (lane.r ??= laneChecks()))['15']);
  for (const k of ['16', '16b', '16c']) all[k] = wrap(checks[k]!);
  return { built: UNDERSTAND_BUILT.job && UNDERSTAND_BUILT.routes, checks: all, evidence };
}
/** Stop the server and delete the fixtures and data. */
export async function serverPartCleanup(): Promise<void> {
  if (!ctx) return;
  try { await ctx.s.close(); } catch (e) { console.error('understand proof: closing the server', (e as Error).message); }
  await sleep(200);
  fs.rmSync(ctx.root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (fs.existsSync(ctx.root)) console.error(`understand proof: could not delete ${ctx.root}`);
  ctx = null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const part = serverPart();
  let failed = 0;
  try {
    for (const [k, fn] of SERVER_CHECK_ORDER.map((k) => [k, part.checks[k]!] as const)) { console.error(`[check] ${k} …`); const r = await fn(); if (r !== true) failed++; console.log(`${r === true ? 'ok  ' : 'FAIL'} ${k}${r === true ? '' : ` — ${r}`}`); }
  } finally { await serverPartCleanup(); }
  console.log(JSON.stringify(evidence, null, 1).slice(0, 4000));
  console.log(`\nunderstand server part: ${Object.keys(part.checks).length - failed}/${Object.keys(part.checks).length}`);
  process.exit(failed ? 1 : 0);
}
