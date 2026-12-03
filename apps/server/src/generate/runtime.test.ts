/**
 * The «יצירה» runtime end to end in the server (wave 8 generate, W1): the routes' checks → runtime.ts → job.ts → limits.ts ledger rows
 * → validate.ts → storage.ts pins → apply_generation. NO provider is contacted: the adapter and the transport are the LABELLED test
 * stand-in (testStandin.ts, an invented wire), recording every send; no socket is opened (app.fetch / the MCP handler in process).
 * Pictures are synthetic (ffmpeg testsrc / color, made here, deleted after). Every terminal path is read against the ledger rows
 * (verify "Most likely to go wrong" 1). The keys used here are invented strings.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { GENERATE_API, GENERATE_JOB_TYPE, GEN_LIMITS, GenerationRecordSchema, generationLedgerId, type GenerationJobView } from '@pulseframe/core';
import { GEMINI_GENERATOR, type GeneratorDescriptor } from '@pulseframe/providers';
import { AgentKeyStore } from '../agent/keys.ts';
import { Auth } from '../auth.ts';
import type { ServerMode } from '../autonomy-mode.ts';
import { Capabilities } from '../capabilities.ts';
import { loadConfig, type Config } from '../config.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { Derivatives } from '../derive.ts';
import { Exporter, generatedExportWarnings, GENERATED_EXPORT_CODE } from '../export.ts';
import { Governance, type Principal } from '../governance.ts';
import { createApp } from '../http.ts';
import { ingestUpload } from '../ingest.ts';
import { createMcp } from '../mcp.ts';
import { Presence } from '../presence.ts';
import { jobPins } from '../storage.ts';
import { Store } from '../store.ts';
import { GENERATE_OWNER_LEDGER } from './contract.ts';
import { generationLedger, generationMonthSpend, writeGenerateLimits } from './limits.ts';
import { writeGeneratePrice } from './prices.ts';
import { createGenerateRuntime, GENERATE_RUNTIME_BUILT, type GenerateRuntimeImpl } from './runtime.ts';
import { STANDIN_LABEL, standinAdapter, standinTransport, type StandinStep } from './testStandin.ts';

const OWN_KEY = 'AIza-owner-own-key-5551';
const AGENT_KEY = 'AIza-agent-shared-key-7772';
let dir = '', cfg: Config, store: Store, auth: Auth, gov: Governance, app: ReturnType<typeof createApp>, mcp: ReturnType<typeof createMcp>, capabilities: Capabilities;
let runtime: GenerateRuntimeImpl, adapter: ReturnType<typeof standinAdapter>, transport: ReturnType<typeof standinTransport>;
let pid = '', ownerCookie = '', mode: ServerMode = 'open', photoId = '', photoHash = '';
let pngA: Buffer, pngB: Buffer, pngC: Buffer, pngSmall: Buffer;
const said: string[] = []; // every body answered, for the key walk
const base = () => `http://127.0.0.1:${cfg.port}`;
type Who = () => Record<string, string>;
const owner: Who = () => ({ host: `127.0.0.1:${cfg.port}`, origin: base(), cookie: ownerCookie, 'content-type': 'application/json' });
const agent: Who = () => ({ host: `127.0.0.1:${cfg.port}`, authorization: `Bearer ${auth.tokens.agent}`, 'content-type': 'application/json' });
const rest = async (who: Who, method: string, p: string, body?: unknown) => {
  const r = await app.fetch(new Request(`${base()}${p}`, { method, headers: who(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) }));
  const ct = r.headers.get('content-type') ?? '';
  const text = ct.includes('json') ? await r.text() : null;
  if (text) said.push(text);
  return { status: r.status, body: text ? JSON.parse(text) as any : null, raw: r };
};
let rpcId = 0;
async function rpc(who: Who, method: string, params: unknown): Promise<any> {
  const r = await mcp(new Request(`${base()}/mcp`, { method: 'POST', headers: { ...who(), accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }) }));
  const text = await r.text();
  said.push(text);
  return JSON.parse((r.headers.get('content-type') ?? '').includes('text/event-stream') ? text.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('') : text);
}
const ff = (...args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', ...args], { stdio: 'ignore' });
const b64 = (b: Buffer) => b.toString('base64');
const P = () => `/api/v1/projects/${pid}/generate`;
const BODY = { service: 'gemini', task: 'image' as const, prompt: 'צלחת שקשוקה על שולחן עץ, אור בוקר', candidates: 2 };
const OWNER_P: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const FINAL = new Set(['succeeded', 'failed', 'canceled']);
async function settled(jobId: string, ms = 20_000): Promise<GenerationJobView> {
  const t = Date.now();
  for (;;) {
    const j = store.getJob(jobId);
    if (FINAL.has(j.status)) return runtime.get(OWNER_P, pid, jobId);
    if (Date.now() - t > ms) throw new Error(`job ${jobId} stayed ${j.status}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}
const rows = (jobId: string) => generationLedger(store, jobId).map((r) => [r.n, r.state, r.reservedCents, r.state === 'settled' ? r.actualCents : null]);
const revision = () => store.getProject(pid).revision;
const script = (...steps: StandinStep[]) => { transport.script.length = 0; transport.script.push(...steps); };
const pics = (...bs: Buffer[]): StandinStep => ({ pictures: bs.map((b) => ({ b64: b64(b), mime: 'image/png' })) });
/** TEST (labelled): run `f` with the stand-in adapter's descriptor carrying these outputHosts (Gemini's own list is empty: it answers inline) */
async function withOutputHosts<T>(hosts: string[], f: () => Promise<T>): Promise<T> {
  const a = adapter as { descriptor: GeneratorDescriptor };
  const was = a.descriptor;
  a.descriptor = { ...was, outputHosts: hosts };
  try { return await f(); } finally { a.descriptor = was; }
}

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-generate-runtime-'));
  cfg = { ...loadConfig({}), dataDir: path.join(dir, 'data'), port: 31, speechPython: null, voicePython: null, backupDir: null };
  fs.mkdirSync(cfg.dataDir, { recursive: true });
  store = new Store(cfg.dataDir);
  auth = new Auth(cfg);
  auth.serverMode = () => mode;
  const exporter = new Exporter(store, null as never, () => '', path.join(dir, 'no-web-dist'));
  capabilities = new Capabilities(store, cfg);
  const presence = new Presence();
  gov = new Governance(store);
  auth.resolveGrant = (token) => gov.principalForToken(token);
  adapter = standinAdapter();
  transport = standinTransport();
  runtime = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: adapter }, transport });
  mcp = createMcp(store, auth, exporter, capabilities, presence, gov, undefined, undefined, { generate: runtime });
  app = createApp(cfg, store, auth, exporter, capabilities, new Derivatives(store), presence, mcp, gov, undefined, undefined, { generate: runtime });
  ownerCookie = auth.issueSession(new Request(`${base()}/api/v1/session`, { headers: { origin: base(), 'x-pf-owner-key': auth.tokens.owner } })).split(';')[0]!;
  pid = store.createProject({ name: 'generate runtime', width: 640, height: 360, frameRate: { num: 25, den: 1 } }).doc.id;
  const media = path.join(dir, 'media'); fs.mkdirSync(media);
  ff('-f', 'lavfi', '-i', 'testsrc=s=64x48', '-frames:v', '1', path.join(media, 'a.png'));
  ff('-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', path.join(media, 'b.png'));
  ff('-f', 'lavfi', '-i', 'color=c=blue:s=64x48', '-frames:v', '1', path.join(media, 'c.png'));
  ff('-f', 'lavfi', '-i', 'color=c=green:s=8x8', '-frames:v', '1', path.join(media, 'small.png'));
  ff('-f', 'lavfi', '-i', 'testsrc=s=96x64', '-frames:v', '1', path.join(media, 'beach.png'));
  [pngA, pngB, pngC, pngSmall] = ['a', 'b', 'c', 'small'].map((n) => fs.readFileSync(path.join(media, `${n}.png`))) as [Buffer, Buffer, Buffer, Buffer];
  const asset = await ingestUpload(store, Readable.toWeb(fs.createReadStream(path.join(media, 'beach.png'))) as never, 'beach.png', 'test', 1 << 30);
  photoId = store.commit({ projectId: pid, actor: 'test', allowInternal: true, ops: [{ op: 'import_asset', args: { asset: { ...asset, name: 'חוף' } } }] }).results[0]!.output!.assetId as string;
  photoHash = asset.contentHash;
  writeGenerateLimits(cfg.dataDir, { monthlyCents: null });
});
afterAll(async () => { await runtime.stop(); await mcp.close(); await capabilities.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { mode = 'open'; script(pics(pngA), pics(pngB)); });
const connectOwnKey = () => new ConnectorKeyStore(cfg.dataDir).write('generate.gemini', OWN_KEY);

describe('list and estimate (no network call)', () => {
  it('W1 check 1: with no key GET /api/v1/generate says not_connected with the next step; the agent\'s key is read through; nothing is sent', async () => {
    expect(GENERATE_RUNTIME_BUILT).toBe(true);
    const sends = transport.sends.length;
    const r = await rest(owner, 'GET', '/api/v1/generate');
    const g = r.body.find((x: { id: string }) => x.id === 'gemini');
    expect([g.state, g.keySource, g.next.en, g.next.he]).toEqual(['not_connected', null, expect.stringContaining('not connected'), expect.stringContaining('לא מחובר')]);
    expect(g.models[0]).toMatchObject({ id: 'gemini-3.1-flash-image', price: { usd: 0.0504, unit: 'image', readAt: '2026-11-26' } });
    expect(typeof g.models[0].price.stale).toBe('boolean');
    expect(g.wireStatus).toBe('documented-unverified');
    new AgentKeyStore(cfg.dataDir).writeKey('gemini', AGENT_KEY);
    const a = (await rest(owner, 'GET', '/api/v1/generate')).body.find((x: { id: string }) => x.id === 'gemini');
    expect([a.state, a.keySource]).toEqual(['ready', 'agent']);
    expect(a.keyAddedAt).toEqual(expect.any(String));
    connectOwnKey();
    const o = (await rest(owner, 'GET', '/api/v1/generate')).body.find((x: { id: string }) => x.id === 'gemini');
    expect([o.state, o.keySource]).toEqual(['ready', 'generate']);
    expect(transport.sends.length).toBe(sends);
  });
  it('W1 check 2: 2 Gemini pictures at 2K are estimated at 12 cents (6 per request, one ledger row each); an owner price row wins with its read date', async () => {
    const e = await rest(owner, 'POST', `${P()}/estimate`, BODY);
    expect(e.body).toMatchObject({ service: 'gemini', model: 'gemini-3.1-flash-image', candidates: 2, cents: 12, basis: 'price-table', priceReadAt: '2026-11-26', overLimit: null, sent: [], wireStatus: 'documented-unverified' });
    expect(e.body.sentLine).toEqual({ he: 'נשלח ל־Google Gemini: הטקסט בלבד', en: 'Sent to Google Gemini: the words only' });
    expect(e.body.lines.map((l: { en: string }) => l.en)).toEqual(expect.arrayContaining([expect.stringMatching(/12/), expect.stringMatching(/not been tried|not tried/i)]));
    writeGeneratePrice(cfg.dataDir, { service: 'gemini', model: 'gemini-3.1-flash-image', variant: '2K' }, 0.08, '2026-12-01');
    const o = await rest(owner, 'POST', `${P()}/estimate`, BODY);
    expect([o.body.cents, o.body.priceReadAt]).toEqual([16, '2026-12-01']);
    expect((await rest(owner, 'GET', '/api/v1/generate')).body[0].models[0].price).toMatchObject({ usd: 0.08, readAt: '2026-12-01', confirmed: true });
    writeGeneratePrice(cfg.dataDir, { service: 'gemini', model: 'gemini-3.1-flash-image', variant: '2K' }, null);
    expect((await rest(owner, 'POST', `${P()}/estimate`, { ...BODY, size: '1024x1024' })).body.error.code).toBe(GENERATE_API.badSize.code);
    expect((await rest(owner, 'POST', `${P()}/estimate`, { ...BODY, model: 'imagen-0' })).body.error.code).toBe(GENERATE_API.unknownModel.code);
    expect((await rest(owner, 'POST', `${P()}/estimate`, { ...BODY, task: 'image-edit', inputAssetId: 'asset_none' })).body.error.code).toBe(GENERATE_API.inputNotImage.code);
  });
  it('W1 check 2: a model row without a price is refused generate_price_unknown and nothing is reserved or sent', async () => {
    const unpriced: GeneratorDescriptor = { ...GEMINI_GENERATOR, id: 'standin-unpriced', models: [{ ...GEMINI_GENERATOR.models[0]!, id: 'm-unpriced', price: { '2K': { unit: 'image', usd: null, readAt: '2026-12-02', source: 'W1 test stand-in', confirmed: false } } }] };
    const rt = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { 'standin-unpriced': standinAdapter(unpriced) }, transport });
    const body = { ...BODY, service: 'standin-unpriced' };
    const e = await rt.estimate(OWNER_P, pid, body);
    expect([e.cents, e.basis, e.lines[0]!.en]).toEqual([null, 'unknown', expect.stringMatching(/price is not known/i)]);
    const ledgerBefore = (store.db.prepare('SELECT COUNT(*) AS n FROM budget_ledger').get() as { n: number }).n;
    const jobsBefore = store.db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE type = ?').get(GENERATE_JOB_TYPE) as { n: number };
    const sends = transport.sends.length;
    await expect(rt.start(OWNER_P, pid, body)).rejects.toMatchObject({ status: 409, code: GENERATE_API.priceUnknown.code });
    expect((store.db.prepare('SELECT COUNT(*) AS n FROM budget_ledger').get() as { n: number }).n).toBe(ledgerBefore);
    expect(store.db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE type = ?').get(GENERATE_JOB_TYPE)).toEqual(jobsBefore);
    expect(transport.sends.length).toBe(sends);
  });
});

describe('the adapter\'s and the transport\'s typed refusals (W2: GeminiBuildRefused, GenerateOutputError, read by reason / code)', () => {
  it('a build refusal is a 4xx before any job or reservation exists; nothing is sent', async () => {
    connectOwnKey();
    const refusing = { ...standinAdapter(), build: () => { throw Object.assign(new Error('the request would be above the 20 MB the service documents'), { reason: 'too_large' }); } };
    const rt = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: refusing }, transport });
    const ledger = (store.db.prepare('SELECT COUNT(*) AS n FROM budget_ledger').get() as { n: number }).n;
    const jobs = (store.db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n;
    const sends = transport.sends.length;
    await expect(rt.start(OWNER_P, pid, BODY)).rejects.toMatchObject({ status: 413, code: 'generate_request_too_large' });
    const typed = { ...standinAdapter(), build: () => { throw Object.assign(new Error('x does not make pictures of size y'), { reason: 'bad_size' }); } };
    await expect(createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: typed }, transport }).estimate(OWNER_P, pid, BODY)).rejects.toMatchObject({ code: GENERATE_API.badSize.code });
    expect((store.db.prepare('SELECT COUNT(*) AS n FROM budget_ledger').get() as { n: number }).n).toBe(ledger);
    expect((store.db.prepare('SELECT COUNT(*) AS n FROM jobs').get() as { n: number }).n).toBe(jobs);
    expect(transport.sends.length).toBe(sends);
  });
  it('a returned file too large to fetch fails output_too_large; a file not received fails output_invalid; the answered request stays settled (charged)', async () => {
    connectOwnKey();
    const big = 'https://storage.example.invalid/big.png', gone = 'https://storage.example.invalid/gone.png';
    const fetchOutput = transport.fetchOutput;
    transport.fetchOutput = async (url: string) => { throw Object.assign(new Error(url === big ? 'the file is 99999999999 bytes' : 'the file host answered 404'), { code: url === big ? 'output_too_large' : 'output_status' }); };
    try { await withOutputHosts(['storage.example.invalid'], async () => {
      script({ pictures: [{ url: big }] });
      const a = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
      expect([a.state, a.failure?.code]).toEqual(['failed', 'output_too_large']);
      expect(rows(a.jobId)).toEqual([[1, 'settled', 6, 6]]);
      script({ pictures: [{ url: gone }] });
      const b = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
      expect([b.state, b.failure?.code, b.failure?.message]).toEqual(['failed', 'output_invalid', expect.stringContaining('could not be fetched')]);
      expect(rows(b.jobId)).toEqual([[1, 'settled', 6, 6]]);
    }); } finally { transport.fetchOutput = fetchOutput; }
  });
  it('the request is sent with the adapter\'s own descriptor (the double\'s host), and the address policy reaches the transport', async () => {
    connectOwnKey();
    const seen: { host: string; policy: unknown }[] = [];
    const doubleD = { ...GEMINI_GENERATOR, apiHosts: ['127.0.0.9'] };
    const policy = { classify: () => 'public' as const };
    const t = { ...standinTransport([pics(pngA)]), async send(d: GeneratorDescriptor, built: any, key: string, opts: any) { seen.push({ host: d.apiHosts[0]!, policy: opts.policy }); return standinTransport([pics(pngA)]).send(d, built, key, opts); } };
    const rt = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: standinAdapter(doubleD) }, transport: t, addressPolicy: policy as never });
    const j = await rt.start(OWNER_P, pid, { ...BODY, candidates: 1 });
    for (let i = 0; i < 500 && !FINAL.has(store.getJob(j.jobId).status); i++) await new Promise((r) => setTimeout(r, 10));
    expect(seen).toEqual([{ host: '127.0.0.9', policy }]);
  });
});

describe('a request from the owner\'s session', () => {
  it('W1 check 3 / check 4: the stand-in receives exactly the typed words and no project data; 2 candidates are held, hashed, probed as 64×48 pictures; the revision is unchanged; both rows settled under generate-owner', async () => {
    connectOwnKey();
    const rev = revision();
    const sends = transport.sends.length;
    const s = await rest(owner, 'POST', P(), BODY);
    expect(s.status).toBe(202);
    expect(s.body).toMatchObject({ state: 'queued', service: 'gemini', sent: [], requestedBy: 'user:local' });
    const v = await settled(s.body.jobId);
    expect(transport.sends.length - sends).toBe(2); // no native candidate count in the catalog row: one request per candidate
    for (const r of transport.sends.slice(sends)) {
      const b = JSON.parse(r.body);
      expect(b).toEqual({ standin: STANDIN_LABEL, prompt: BODY.prompt, size: '2048x2048' });
      expect(r.key).toBe(OWN_KEY);
      expect(r.attachments).toEqual([]);
    }
    expect([v.status, v.state, v.candidates.length]).toEqual(['succeeded', 'held', 2]);
    expect(v.candidates.map((c) => [c.index, c.of, c.w, c.h, c.mimeType, c.contentHash])).toEqual([
      [0, 2, 64, 48, 'image/png', `sha256:${createHash('sha256').update(pngA).digest('hex')}`],
      [1, 2, 64, 48, 'image/png', `sha256:${createHash('sha256').update(pngB).digest('hex')}`],
    ]);
    expect(revision()).toBe(rev);
    expect(rows(v.jobId)).toEqual([[1, 'settled', 6, 6], [2, 'settled', 6, 6]]);
    expect((store.db.prepare('SELECT DISTINCT grant_id AS g FROM budget_ledger WHERE job_id LIKE ?').all(`${v.jobId}:gen%`) as { g: string }[]).map((x) => x.g)).toEqual([GENERATE_OWNER_LEDGER]);
    expect(gov.ledgerFor(v.jobId)).toBeNull(); // settleFor's WHERE job_id = <jobId> never matches a generate row
    expect(v.cost).toMatchObject({ estimatedCents: 12, actualCents: 12, basis: 'price-table' });
    expect(store.getJob(v.jobId).attempt).toBeGreaterThanOrEqual(1);
    // the candidate's bytes, whole and by range
    const whole = await app.fetch(new Request(`${base()}${v.candidates[1]!.url}`, { headers: owner() }));
    expect(Buffer.from(await whole.arrayBuffer()).equals(pngB)).toBe(true);
    const part = await app.fetch(new Request(`${base()}${v.candidates[1]!.url}`, { headers: { ...owner(), range: 'bytes=0-7' } }));
    expect([part.status, part.headers.get('content-range')]).toEqual([206, `bytes 0-7/${pngB.length}`]);
    expect(Buffer.from(await part.arrayBuffer()).equals(pngB.subarray(0, 8))).toBe(true);
    // the provider reported its own units: settled at them
    script({ ...pics(pngC), units: 1, id: 'req-77' } as StandinStep);
    const one = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
    expect([one.cost.basis, one.cost.actualCents]).toEqual(['provider-reported', 6]);
  });
  it('W1 check 3 / C5: for image-edit the received picture is the project\'s, its hash equals attachments[0].sha256 and the sent line names it', async () => {
    connectOwnKey();
    script(pics(pngA));
    const sends = transport.sends.length;
    const e = await rest(owner, 'POST', `${P()}/estimate`, { ...BODY, task: 'image-edit', inputAssetId: photoId, candidates: 1 });
    expect(e.body.sent).toEqual([expect.objectContaining({ assetId: photoId, what: 'picture', sha256: photoHash, w: 96, h: 64, mimeType: 'image/png' })]);
    expect(e.body.sentLine.he).toBe('נשלח ל־Google Gemini: הטקסט ותמונה אחת מהפרויקט ("חוף")');
    const v = await settled((await rest(owner, 'POST', P(), { ...BODY, task: 'image-edit', inputAssetId: photoId, candidates: 1 })).body.jobId);
    expect(transport.sends.length - sends).toBe(1);
    const got = Buffer.from(JSON.parse(transport.sends.at(-1)!.body).image, 'base64');
    expect(`sha256:${createHash('sha256').update(got).digest('hex')}`).toBe(v.sent[0]!.sha256);
    expect(v.sent[0]!.sha256).toBe(photoHash);
    expect(v.sentLine.en).toBe('Sent to Google Gemini: the words and one picture from the project ("חוף")');
    expect(JSON.stringify(store.getJob(v.jobId).input)).not.toContain(got.toString('base64').slice(0, 64)); // the row holds the hash, never the bytes
  });
  it('W1 check 5: apply candidate 1 commits ONE revision of apply_generation with provenance.generation; one undo removes the clip and the import; check 16: the export lists it with the YouTube sentence', async () => {
    connectOwnKey();
    const v = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    const rev = revision();
    const a = await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 1, place: { start: T.rt(0, 1), duration: T.rt(2, 1) } });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ revision: rev + 1, deduplicated: false });
    expect(revision()).toBe(rev + 1);
    const tx = store.db.prepare('SELECT ops FROM transactions WHERE id = ?').get(a.body.transactionId) as { ops: string };
    expect(JSON.parse(tx.ops).map((o: { op: string }) => o.op)).toEqual(['apply_generation']);
    const doc = store.getProject(pid).doc;
    const asset = doc.assets[a.body.assetId]!;
    const g = asset.provenance.generation!;
    expect(GenerationRecordSchema.safeParse(g).success).toBe(true);
    expect(g).toMatchObject({ v: 1, jobId: v.jobId, service: 'gemini', model: 'gemini-3.1-flash-image', task: 'image', prompt: BODY.prompt, sent: [], candidate: { index: 1, of: 2 }, cost: { estimatedCents: 12, actualCents: 12, basis: 'price-table' }, watermark: 'synthid', wireStatus: 'documented-unverified', sha256: asset.contentHash });
    expect(g.terms).toContain('youtube.ai_disclosure');
    expect(asset.provenance.origin).toBe('generated');
    expect(a.body.clipId).toEqual(expect.any(String));
    const w = generatedExportWarnings(doc);
    expect(w).toEqual([expect.objectContaining({ code: GENERATED_EXPORT_CODE, ids: [a.body.assetId] })]);
    expect(w[0]!.message).toBe('The film contains AI-generated material: Google Gemini (gemini-3.1-flash-image) · YouTube asks creators to label realistic content made this way');
    expect(w[0]!.he).toBe('בסרט יש חומר שנוצר בבינה מלאכותית: Google Gemini (gemini-3.1-flash-image) · YouTube מבקשת לסמן תוכן מציאותי שנוצר כך');
    gov.undoAs(OWNER_P, pid, 'undo');
    const after = store.getProject(pid).doc;
    expect(after.assets[a.body.assetId]).toBeUndefined();
    expect(Object.values(after.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips)).some((c) => c.id === a.body.clipId)).toBe(false);
    expect(generatedExportWarnings(after)).toEqual([]);
    // a library-only apply is not in the film: no export line
    const lib = await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 0 });
    expect(lib.body.clipId).toBeNull();
    expect(generatedExportWarnings(store.getProject(pid).doc)).toEqual([]);
  });
  it('a request that returns more pictures than it asked for holds only those asked for, and says so with the numbers', async () => {
    connectOwnKey();
    script(pics(pngA, pngB, pngC));
    const v = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
    expect(v.candidates.length).toBe(1);
    expect(v.warnings).toContainEqual({ code: 'extra_outputs', request: 1, asked: 1, returned: 3 });
  });
  it('idempotencyKey returns the first job; nothing is sent twice', async () => {
    connectOwnKey();
    const sends = transport.sends.length;
    const a = await rest(owner, 'POST', P(), { ...BODY, candidates: 1, idempotencyKey: 'k-1' });
    await settled(a.body.jobId);
    const b = await rest(owner, 'POST', P(), { ...BODY, candidates: 1, idempotencyKey: 'k-1' });
    expect(b.body.jobId).toBe(a.body.jobId);
    expect(transport.sends.length - sends).toBe(1);
  });
  it('an output given as a URL is fetched through the transport\'s floor (no key); the URL is never kept in the job row', async () => {
    connectOwnKey();
    const url = 'https://storage.example.invalid/out/1.png?sig=abc';
    transport.files[url] = { bytes: new Uint8Array(pngC), contentType: 'image/png' };
    script({ pictures: [{ url }] });
    const v = await withOutputHosts(['storage.example.invalid'], async () => settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId));
    expect([v.state, v.candidates.length]).toEqual(['held', 1]);
    expect(transport.fetches).toContain(url);
    expect(transport.fetchHosts.at(-1)).toEqual(['storage.example.invalid']);
    const row = store.db.prepare('SELECT input, output, error FROM jobs WHERE id = ?').get(v.jobId) as Record<string, string | null>;
    expect(JSON.stringify(row)).not.toContain('storage.example.invalid');
  });
  it('an output URL outside the descriptor\'s outputHosts is refused without a fetch: Gemini (inline only, empty list) and a listed service', async () => {
    connectOwnKey();
    expect(GEMINI_GENERATOR.outputHosts).toEqual([]);
    const fetches = transport.fetches.length;
    const url = 'https://files.example.invalid/out/1.png?sig=abc';
    transport.files[url] = { bytes: new Uint8Array(pngC), contentType: 'image/png' };
    script({ pictures: [{ url }] });
    const a = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
    expect([a.state, a.failure?.code, a.failure?.message]).toEqual(['failed', 'output_invalid', expect.stringContaining('returns its files inline')]);
    expect(rows(a.jobId)).toEqual([[1, 'settled', 6, 6]]);
    script({ pictures: [{ url }] });
    const b = await withOutputHosts(['storage.example.invalid'], async () => settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId));
    expect([b.state, b.failure?.code, b.failure?.message]).toEqual(['failed', 'output_invalid', expect.stringContaining('not one of its file hosts')]);
    expect(transport.fetches.length).toBe(fetches);
    const row = store.db.prepare('SELECT input, output, error FROM jobs WHERE id = ?').get(b.jobId) as Record<string, string | null>;
    expect(JSON.stringify(row)).not.toContain('sig=abc');
  });
});

describe('refusals, failures and the C6 split (every terminal path against the ledger)', () => {
  beforeEach(() => connectOwnKey());
  it('W1 check 9: a 200 with no picture is refused verbatim after «השירות סירב:», no retry (one send), every row released', async () => {
    script({ refuse: { code: 'SAFETY', text: 'The request was blocked by a safety filter.' } });
    const sends = transport.sends.length;
    const v = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    expect(transport.sends.length - sends).toBe(1);
    expect([v.status, v.state, v.refused, v.failure?.code, v.candidates]).toEqual(['failed', 'refused', { providerCode: 'SAFETY', providerText: 'The request was blocked by a safety filter.' }, 'provider_refused', []]);
    expect(rows(v.jobId)).toEqual([[1, 'released', 6, null], [2, 'released', 6, null]]);
  });
  it('a refusal text is cut to 600 characters and redacted', async () => {
    script({ refuse: { code: 'SAFETY', text: `echo ${OWN_KEY} ${'x'.repeat(900)}` } });
    const v = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
    expect(v.refused!.providerText.length).toBe(GEN_LIMITS.providerTextChars);
    expect(v.refused!.providerText).not.toContain(OWN_KEY);
  });
  it('W1 check 10: text served as image/png, a zero-byte file, a truncated PNG fail output_invalid with their reason; the rows are settled (charged)', async () => {
    const cases: [Buffer, RegExp][] = [
      [Buffer.from('<html>not a picture</html>'), /first bytes are not a image|first bytes are not a/],
      [Buffer.alloc(0), /empty \(0 bytes\)/],
      [pngA.subarray(0, Math.floor(pngA.length / 2)), /does not decode|could not read/],
      [pngSmall, /8×8 px/],
    ];
    for (const [bytes, why] of cases) {
      script(pics(bytes));
      const v = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 1 })).body.jobId);
      expect([v.status, v.state, v.failure?.code]).toEqual(['failed', 'failed', 'output_invalid']);
      expect(v.failure!.message).toMatch(why);
      expect(rows(v.jobId)).toEqual([[1, 'settled', 6, 6]]);
    }
  });
  it('one bad file of two: the good one is held, the bad one is a warning with its reason', async () => {
    script(pics(pngA), pics(Buffer.alloc(0)));
    const v = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    expect([v.state, v.candidates.length, v.candidates[0]!.of]).toEqual(['held', 1, 1]);
    expect(v.warnings).toEqual([expect.objectContaining({ code: 'output_invalid' })]);
    expect(rows(v.jobId)).toEqual([[1, 'settled', 6, 6], [2, 'settled', 6, 6]]);
  });
  it('provider_* answers release the row; an unreadable answer leaves it unknown (it may have been charged)', async () => {
    for (const [step, code, state] of [[{ status: 401, text: 'API key not valid' }, 'provider_unauthorized', 'released'], [{ status: 429 }, 'provider_rate_limited', 'released'], [{ status: 402 }, 'provider_no_credit', 'released'], [{ status: 400, text: 'size not taken' }, 'bad_request', 'released'], [{ status: 503, text: 'overloaded' }, 'provider_unavailable', 'released'], [{ status: 500, text: '<html>' }, 'answer_unreadable', 'unknown']] as const) {
      script(step);
      const v = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
      expect([v.state, v.failure?.code]).toEqual(['failed', code]);
      expect(rows(v.jobId)).toEqual([[1, state, 6, null], [2, 'released', 6, null]]);
    }
  });
  it('W1 C6: a connect failure releases every row; an answer lost after writing marks the row unknown and fails answer_unknown; nothing is re-sent', async () => {
    script({ notSent: 'host_not_allowed' });
    const a = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    expect([a.state, a.failure?.code]).toEqual(['failed', 'provider_unreachable']);
    expect(rows(a.jobId)).toEqual([[1, 'released', 6, null], [2, 'released', 6, null]]);
    script({ lost: 'header_timeout' });
    const sends = transport.sends.length;
    const b = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    expect([b.state, b.failure?.code]).toEqual(['failed', 'answer_unknown']);
    expect(rows(b.jobId)).toEqual([[1, 'unknown', 6, null], [2, 'released', 6, null]]);
    expect(transport.sends.length - sends).toBe(1);
    // the owner releases the held amount through the EXISTING route
    const r = await rest(owner, 'POST', `/api/v1/jobs/${encodeURIComponent(generationLedgerId(b.jobId, 1))}/budget/release`);
    expect(r.body?.ledger?.state).toBe('released');
  });
  it('the real transport refuses a request whose host the address floor refuses before any socket: every row released (no network: the host is loopback)', async () => {
    // INTEGRATION 2026-12-02: this test was written while W2's transport was a not-built stub; with W2 merged the real transport sends,
    // so it must never be given the catalog's API host. A descriptor whose only API host is 127.0.0.1 is refused by the default address
    // policy (link_address_refused) before connecting: nothing is sent.
    const { createGenerateTransport } = await import('./transport.ts');
    const loopback = { ...GEMINI_GENERATOR, apiHosts: ['127.0.0.1'] };
    const rt = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: standinAdapter(loopback) }, transport: createGenerateTransport() });
    const j = await rt.start(OWNER_P, pid, BODY);
    for (let i = 0; i < 500 && !FINAL.has(store.getJob(j.jobId).status); i++) await new Promise((r) => setTimeout(r, 10));
    const v = rt.get(OWNER_P, pid, j.jobId);
    expect([v.state, v.failure?.code]).toEqual(['failed', 'provider_unreachable']);
    expect(rows(j.jobId)).toEqual([[1, 'released', 6, null], [2, 'released', 6, null]]);
  });
  it('W1 check 11: a per-request limit of 10 cents stops a 12-cent request spend_limit_reached before anything is sent', async () => {
    writeGenerateLimits(cfg.dataDir, { perRequestCents: 10 });
    try {
      const e = await rest(owner, 'POST', `${P()}/estimate`, BODY);
      expect(e.body.overLimit).toBe('per_request');
      const sends = transport.sends.length;
      const r = await rest(owner, 'POST', P(), BODY);
      expect([r.status, r.body.error.code, r.body.error.details.limit]).toEqual([402, 'spend_limit_reached', 'per_request']);
      expect(transport.sends.length).toBe(sends);
      const jobId = r.body.error.details.jobId as string;
      expect(rows(jobId)).toEqual([]);
      expect(runtime.get(OWNER_P, pid, jobId)).toMatchObject({ status: 'failed', state: 'failed', failure: { code: 'spend_limit_reached' } });
    } finally { writeGenerateLimits(cfg.dataDir, { perRequestCents: 100 }); }
  });
  it('the monthly limit counts the owner\'s rows', async () => {
    writeGenerateLimits(cfg.dataDir, { monthlyCents: 1 });
    try { expect((await rest(owner, 'POST', P(), BODY)).body.error).toMatchObject({ code: 'spend_limit_reached', details: { limit: 'monthly' } }); }
    finally { writeGenerateLimits(cfg.dataDir, { monthlyCents: null }); }
  });
  it('not connected: generate_not_connected, nothing created', async () => {
    new ConnectorKeyStore(cfg.dataDir).delete('generate.gemini'); new AgentKeyStore(cfg.dataDir).deleteKey('gemini');
    expect((await rest(owner, 'POST', P(), BODY)).body.error.code).toBe(GENERATE_API.notConnected.code);
  });
});

describe('cancel (C3)', () => {
  beforeEach(() => connectOwnKey());
  it('W1 C3: cancel before send releases the rows and says so; cancel after the request was written leaves them unknown and says so', async () => {
    const before = await runtime.start(OWNER_P, pid, BODY);
    const c1 = await runtime.cancel(OWNER_P, pid, before.jobId); // the 202 answers before the first send
    expect([c1.status, c1.state, c1.failure?.code, c1.failure?.message]).toEqual(['canceled', 'canceled', 'canceled', expect.stringContaining('before it was sent')]);
    expect(rows(before.jobId)).toEqual([[1, 'released', 6, null], [2, 'released', 6, null]]);
    script({ hang: 'after-write' });
    const after = await runtime.start(OWNER_P, pid, BODY);
    for (let i = 0; i < 500 && store.getJob(after.jobId).stage !== 'sending'; i++) await new Promise((r) => setTimeout(r, 5));
    const c2 = await rest(owner, 'POST', `${P()}/${after.jobId}/cancel`, {});
    expect([c2.body.status, c2.body.failure?.code, c2.body.failure?.message]).toEqual(['canceled', 'canceled', expect.stringContaining('after it was sent')]);
    expect(rows(after.jobId)).toEqual([[1, 'unknown', 6, null], [2, 'released', 6, null]]);
    expect(store.getJob(after.jobId).attempt).toBeGreaterThanOrEqual(1);
    // the generic cancel reaches the same path (a finished job: nothing changes)
    expect((await rest(owner, 'POST', `/api/v1/jobs/${after.jobId}/cancel`, {})).body.status).toBe('canceled');
  });
  it('recovery at start-up: a request between submit and answer fails answer_unknown with its row unknown; a never-sent row is released; nothing is resent', async () => {
    script({ hang: 'after-write' });
    const j = await runtime.start(OWNER_P, pid, BODY);
    for (let i = 0; i < 500 && store.getJob(j.jobId).stage !== 'sending'; i++) await new Promise((r) => setTimeout(r, 5));
    const sends = transport.sends.length;
    // a second runtime over the same store stands for the server after a crash (the first one's request is cut, its row left as it was)
    const rt2 = createGenerateRuntime({ cfg, store, gov, autonomy: null, adapters: { gemini: adapter }, transport });
    expect(rt2.recover()).toBeGreaterThanOrEqual(1);
    const v = rt2.get(OWNER_P, pid, j.jobId);
    expect([v.status, v.failure?.code]).toEqual(['failed', 'answer_unknown']);
    expect(rows(j.jobId)).toEqual([[1, 'unknown', 6, null], [2, 'released', 6, null]]);
    await runtime.cancel(OWNER_P, pid, j.jobId); // let the first runtime's hanging request go; it must not rewrite the ended row
    expect(rows(j.jobId)).toEqual([[1, 'unknown', 6, null], [2, 'released', 6, null]]);
    expect(transport.sends.length).toBe(sends);
  });
});

describe('pins and dismissal (C8)', () => {
  it('W1 C8: picking candidate 1 of 3 keeps 0 and 2 pinned until dismissed or 7 days after the job; apply of a dismissed one is 410 gen_candidate_gone before any commit', async () => {
    connectOwnKey();
    script(pics(pngA), pics(pngB), pics(pngC));
    const v = await settled((await rest(owner, 'POST', P(), { ...BODY, candidates: 3 })).body.jobId);
    expect(v.candidates.length).toBe(3);
    const row = () => store.db.prepare('SELECT type, status, output, error, updated_at FROM jobs WHERE id = ?').get(v.jobId) as Parameters<typeof jobPins>[0];
    expect(jobPins(row(), Date.now())).toBe(true);
    await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 1 });
    expect(jobPins(row(), Date.now())).toBe(true); // siblings stay pinned after one apply
    expect(jobPins(row(), Date.now() + 8 * 86_400_000)).toBe(false); // 7 days after the job finished
    const d = await rest(owner, 'POST', `${P()}/${v.jobId}/dismiss`, { candidates: [0] });
    expect(d.body.candidates.map((c: { dismissed: boolean; url: string | null }) => [c.dismissed, c.url === null])).toEqual([[true, true], [false, false], [false, false]]);
    expect(jobPins(row(), Date.now())).toBe(true);
    const rev = revision();
    const gone = await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 0 });
    expect([gone.status, gone.body.error.code]).toEqual([410, 'gen_candidate_gone']);
    expect(revision()).toBe(rev);
    expect((await rest(owner, 'GET', `${P()}/${v.jobId}/candidates/0`)).status).toBe(410);
    expect((await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 3 })).body.error.code).toBe('gen_candidate_unknown');
    await rest(owner, 'POST', `${P()}/${v.jobId}/dismiss`, {});
    expect(jobPins(row(), Date.now())).toBe(false); // all applied or dismissed: the document keeps the applied one
    // a failed request pins nothing; a running one pins
    expect(jobPins({ type: GENERATE_JOB_TYPE, status: 'running', output: null, error: null, updated_at: new Date().toISOString() }, Date.now())).toBe(true);
    expect(jobPins({ type: GENERATE_JOB_TYPE, status: 'failed', output: null, error: null, updated_at: new Date().toISOString() }, Date.now())).toBe(false);
    // a request still running has nothing to apply
    script({ hang: 'after-write' });
    const run = await runtime.start(OWNER_P, pid, BODY);
    expect((await rest(owner, 'POST', `${P()}/${run.jobId}/apply`, { candidate: 0 })).body.error.code).toBe(GENERATE_API.notHeld.code);
    await runtime.cancel(OWNER_P, pid, run.jobId);
  });
});

describe('agents (open and guarded mode)', () => {
  it('W1 check 12: open mode — an editing agent generates over MCP with no approval, spends from open-agents, agent_generate is in GET /api/v1/open-warnings; guarded refuses generate_guarded', async () => {
    connectOwnKey();
    mode = 'open';
    const r = await rpc(agent, 'tools/call', { name: 'generate', arguments: { projectId: pid, ...BODY } });
    expect(r.result.isError).toBeFalsy();
    const job = JSON.parse(r.result.content[0].text) as GenerationJobView;
    const v = await settled(job.jobId);
    expect([v.state, v.requestedBy]).toEqual(['held', 'agent:local']);
    expect((store.db.prepare('SELECT DISTINCT grant_id AS g FROM budget_ledger WHERE job_id LIKE ?').all(`${v.jobId}:gen%`) as { g: string }[]).map((x) => x.g)).toEqual(['open-agents']);
    const w = await rest(owner, 'GET', '/api/v1/open-warnings');
    const row = JSON.stringify(w.body);
    expect(row).toContain('agent_generate');
    const entry = w.body.entries.find((x: { jobId?: string }) => x.jobId === v.jobId);
    expect(entry.warning).toMatchObject({ code: 'agent_generate', actor: 'agent:local', count: 2, cents: 12, sent: 'Sent to Google Gemini: the words only' });
    expect(store.getJob(v.jobId).input.openWarnings[0]).toMatchObject({ code: 'agent_generate', he: expect.stringContaining('נשלח ל־Google Gemini: הטקסט בלבד'), en: expect.stringContaining('Sent to Google Gemini: the words only') });
    // the agent applies within the limits too (an op, one undo)
    const ap = await rpc(agent, 'tools/call', { name: 'apply_generation', arguments: { projectId: pid, jobId: v.jobId, candidate: 0 } });
    expect(ap.result.isError).toBeFalsy();
    mode = 'guarded';
    const g = await rpc(agent, 'tools/call', { name: 'generate', arguments: { projectId: pid, ...BODY } });
    expect(JSON.stringify(g)).toContain(GENERATE_API.guarded.code);
    // guarded: the agent still reads its own request; the owner's requests are not its own
    const ownerJob = (store.db.prepare("SELECT id FROM jobs WHERE type = ? AND actor = 'user:local' LIMIT 1").get(GENERATE_JOB_TYPE) as { id: string }).id;
    expect((await rest(agent, 'GET', `${P()}/${ownerJob}`)).body.error.code).toBe(GENERATE_API.notYours.code);
    expect((await rest(agent, 'GET', `${P()}/${v.jobId}`)).body.jobId).toBe(v.jobId);
  });
  it('W1 check 13: no response body, job row, event, log line or error contains the stored key or the agent\'s key', async () => {
    connectOwnKey();
    new AgentKeyStore(cfg.dataDir).writeKey('gemini', AGENT_KEY);
    const logged: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => { logged.push(a.map(String).join(' ')); });
    const events: string[] = [];
    const onJob = (j: unknown) => events.push(JSON.stringify(j));
    store.events.on('job', onJob);
    try {
      script({ refuse: { code: OWN_KEY, text: `bad key ${OWN_KEY} / ${encodeURIComponent(AGENT_KEY)}` } });
      await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
      script({ lost: `socket hang up for ${OWN_KEY}` });
      await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
      script({ status: 401, text: `key ${AGENT_KEY} rejected` });
      const last = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
      await rest(owner, 'GET', `${P()}/${last.jobId}`);
      await rpc(owner, 'tools/call', { name: 'get_generation', arguments: { projectId: pid, jobId: last.jobId } });
      await rest(owner, 'GET', '/api/v1/generate');
    } finally { spy.mockRestore(); store.events.off('job', onJob); }
    const jobsText = (store.db.prepare('SELECT input, output, error, stage FROM jobs').all() as Record<string, string | null>[]).map((r) => JSON.stringify(r)).join('\n');
    for (const k of [OWN_KEY, AGENT_KEY, encodeURIComponent(AGENT_KEY)]) {
      expect(said.join('\n')).not.toContain(k);
      expect(jobsText).not.toContain(k);
      expect(events.join('\n')).not.toContain(k);
      expect(logged.join('\n')).not.toContain(k);
    }
    expect(transport.sends.at(-1)!.key).toBe(OWN_KEY); // it was used — in the transport's header only
  });
});

describe('integration review (2026-12-02)', () => {
  it('two concurrent requests against a monthly limit with room for one: exactly one is reserved and sent, the other 402 with nothing sent (REST and MCP at once)', async () => {
    connectOwnKey();
    mode = 'open';
    script(pics(pngA), pics(pngB));
    const m = generationMonthSpend(store);
    writeGenerateLimits(cfg.dataDir, { monthlyCents: m.spentCents + m.heldCents + 12 }); // room for one 12-cent request
    try {
      const sends = transport.sends.length;
      const [a, b] = await Promise.all([
        rest(owner, 'POST', P(), BODY),
        rpc(agent, 'tools/call', { name: 'generate', arguments: { projectId: pid, ...BODY } }),
      ]);
      const restOk = a.status === 202;
      const mcpOk = !b.result?.isError;
      expect([restOk, mcpOk].filter(Boolean).length).toBe(1);
      const refused = restOk ? JSON.stringify(b) : JSON.stringify(a.body);
      expect(refused).toContain('spend_limit_reached');
      const okJob = restOk ? a.body.jobId as string : (JSON.parse(b.result.content[0].text) as GenerationJobView).jobId;
      await settled(okJob);
      expect(transport.sends.length - sends).toBe(2); // the one request's two provider requests, nothing of the refused one
      const after = generationMonthSpend(store);
      expect(after.spentCents + after.heldCents).toBeLessThanOrEqual(m.spentCents + m.heldCents + 12);
    } finally { writeGenerateLimits(cfg.dataDir, { monthlyCents: null }); }
  });
  it('undo and redo of an applied candidate still work after the 7-day clean-up has collected the request\'s other candidates', async () => {
    connectOwnKey();
    // two fresh pictures nobody else in this file uses, so the clean-up's effect is visible
    const media = path.join(dir, 'media');
    ff('-f', 'lavfi', '-i', 'color=c=yellow:s=40x30', '-frames:v', '1', path.join(media, 'y.png'));
    ff('-f', 'lavfi', '-i', 'color=c=purple:s=40x30', '-frames:v', '1', path.join(media, 'p.png'));
    const [y, pu] = [fs.readFileSync(path.join(media, 'y.png')), fs.readFileSync(path.join(media, 'p.png'))];
    script(pics(y), pics(pu));
    const v = await settled((await rest(owner, 'POST', P(), BODY)).body.jobId);
    expect(v.candidates.length).toBe(2);
    const ap = await rest(owner, 'POST', `${P()}/${v.jobId}/apply`, { candidate: 0, place: { start: { value: '0', timescale: 1 } } });
    expect(ap.status).toBe(200);
    const kept = v.candidates[0]!.contentHash, other = v.candidates[1]!.contentHash;
    const { collectGarbage } = await import('../storage.ts');
    const later = Date.now() + 8 * 86_400_000; // past the 7 days: the unapplied sibling is no longer pinned
    collectGarbage(store, OWNER_P, true, later);
    expect(fs.existsSync(store.blobPath(other))).toBe(false); // the clean-up ran
    expect(fs.existsSync(store.blobPath(kept))).toBe(true); // the document holds the applied one
    const u = await rest(owner, 'POST', `/api/v1/projects/${pid}/undo`, {});
    expect(u.status).toBe(200);
    expect(store.getProject(pid).doc.assets[ap.body.assetId]).toBeUndefined();
    collectGarbage(store, OWNER_P, true, later + 86_400_000); // undone: the hash is in the operation history, still kept
    expect(fs.existsSync(store.blobPath(kept))).toBe(true);
    const r = await rest(owner, 'POST', `/api/v1/projects/${pid}/redo`, {});
    expect(r.status).toBe(200);
    expect(store.getProject(pid).doc.assets[ap.body.assetId]?.contentHash).toBe(kept);
    expect(fs.existsSync(store.blobPath(kept))).toBe(true);
    expect((await rest(owner, 'GET', `${P()}/${v.jobId}/candidates/1`)).status).toBe(410); // the collected one is gone, said so
  });
});
