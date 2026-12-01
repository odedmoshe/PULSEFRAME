/**
 * proof:publish — «פרסום» end to end (wave 8 publish), against the real server (startServer, port 0) and W2's LABELLED double
 * `double: youtube` (packages/evals/src/doubles/publish/youtube.ts: OAuth authorize + token, resumable upload with 308,
 * thumbnails.set, videos.list; wire shapes from sources-research.md C1 only), started on 127.0.0.9 port 0; the double's bases and
 * address policy reach the server through startServer's `publishTest` dep (PublishDeps.test), never from the environment. The proof
 * plays the owner's browser for the sign-in by requesting the authorize URL itself (followAuthorize). Nothing is claimed about the
 * real YouTube: its answers, quotas, the 7-day Testing expiry, tag counting and the thumbnail rule are laptop rows (integration
 * list). Fixtures are made at proof time and deleted at the end: a 2 s 1920x1080 still film EXPORTED BY THE EDITOR (P2, P6, P12), its
 * PNG export of frame 10, and SYNTHETIC export rows with random bytes where a size is needed (P4 and P5: more than two 8 MiB chunks;
 * the row is made like an export job's, and is labelled so below). P5 puts a LABELLED stalling proxy (127.0.0.9, in this file) in
 * front of the double's videos.list so the server can be stopped between the final PUT and the read-back. P12 drives the built
 * editor in headless Chromium (needs `pnpm build`).
 * The double is imported (the files are together since the integration); the server takes `youtubeDoubleTest(double,
 * defaultAddressPolicy)` as `publishTest`, wrapped so every address the server's safe fetch classifies is recorded: P13 asserts each
 * one is the double's own address and that the double's counters account for the run (no request went to any Google host).
 * Until PUBLISH_BUILT.server && .youtube it prints every check as todo and exits 2 (blocked: not built).
 * Exit 0 only when every check passes; 1 on a failure; 2 when a check could not run here (blocked, with its reason).
 * Run through /home/user/PULSEFRAME/.artifacts/heavy. Evidence: docs/evidence/publish-proof.json.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { PUBLISH_BUILT, PUBLISH_RULES } from '@pulseframe/core';
import { startServer, type RunningServer } from '@pulseframe/server';
import { defaultAddressPolicy } from '@pulseframe/server/connectors/fetch.ts';
import { client, filesContaining, until } from './doubles/sources/harness.ts';
import { PUBLISH_TESTIDS as TID } from '../../../apps/web/src/editor/publish/publish.testids.ts';
import { ownerApi, f } from './incremental-fixtures.ts';
import { DOUBLE_CLIENT, followAuthorize, startYoutubeDouble, youtubeDoubleTest, YOUTUBE_DOUBLE_LABEL, type YoutubeDouble } from './doubles/publish/youtube.ts';
import { startExport } from './editor-ui.ts';

export const PUBLISH_PROOF_CHECKS = [
  'P1 sign-in: the owner stores the client; start → a listener on 127.0.0.1 only; a callback with a wrong state is refused; the right state stores the token (0600, absent from a backup, from every answer, job row, SSE event and log line); the listener is closed afterwards; an agent storing a client or signing in gets 403 owner_required in open mode too',
  'P2 an AGENT credential in open mode publishes with no visibility named: 202 with publish_outward and visibility_default_private; the double saw privacyStatus "private", the title, the description with the export\'s credit lines, selfDeclaredMadeForKids; in guarded mode the same call is 403 publish_guarded',
  'P3 validation through REST and MCP alike: a 101-character title, a 5001-byte Hebrew description, publishAt with public, no made-for-kids answer → 422 publish_invalid naming each issue with its numbers; nothing reached the double',
  'P4 resumable upload in 8 MiB chunks of a file over two chunks; the double cuts the connection once: the job asks bytes */LEN, gets 308 with Range, continues from there; the final bytes\' sha256 at the double equals the export\'s',
  'P5 server restart after the final PUT answered but before the read-back: the final answer\'s id is already in the stage JSON, so recovery opens no second session and reads that id back (the session-file path, bytes */LEN first and the id from the 200/201, is publish/youtube.test.ts P4); the session file is gone after success',
  'P6 the thumbnail is a PNG export of frame 10 (1920x1080): thumbnails.set received exactly those bytes; with the double answering 403 the job succeeds WITH thumbnail_not_set',
  'P7 the job succeeds only after videos.list returned the id with the sent title and privacy: { remoteId, url, visibility, publishAt }; a double that answers another title makes publish_unverified naming the id',
  'P8 a schedule: private + publishAt in the future reaches the double as status.publishAt; a past time publishes with publish_at_past',
  'P9 a refused token refresh is destination_signed_out; a 403 quotaExceeded is destination_quota; no answer or log line holds the client secret or a token (grep of the data folder and the server log for the double\'s strings)',
  'P10 the same idempotencyKey twice: one job, one upload session at the double',
  'P11 folder: set by an agent in open mode; a publish makes "<title> <date>" with the film, the PNG and <title>.description.txt, sizes and sha256 equal; a second publish of the same title makes "(2)"; nothing is overwritten; a folder inside the data folder is folder_inside_data',
  'P12 UI (headless Chromium): «פרסום…» on the finished file card opens the step; the form is YouTube\'s fields from the descriptor with live counters and the issues; «יצירה מהפריים הנוכחי» shows the PNG; «פרסום» shows progress and the result link; Settings › «חיבורים» shows the YouTube card with the 7-day note; RTL; the keyboard path without a mouse',
  'P13 no real Google host: every address the server\'s safe fetch classified during the run is the double\'s own (127.0.0.9), every base URL points at the double, and the double\'s counters account for the uploads, tokens, thumbnails and read-backs the run made',
] as const;

type Outcome = true | string;
const results: { check: string; state: 'pass' | 'fail' | 'blocked'; detail?: string }[] = [];
const evidence: Record<string, unknown> = {};
const BLOCKED = (why: string) => `BLOCKED: ${why}`;
const need = (ok: boolean, what: string, got?: unknown): void => { if (!ok) throw new Error(`${what}${got === undefined ? '' : `: ${JSON.stringify(got).slice(0, 500)}`}`); };
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const codes = (issues: { code: string }[] | undefined): string[] => (issues ?? []).map((i) => i.code).sort();

// ---------------------------------------------------------------- the labelled stalling proxy (P5 only)
interface Stall { url: string; host: string; stall: boolean; held: number; close(): Promise<void> }
/** LABELLED TEST PROXY in front of `double: youtube`: forwards everything; while `stall` is on, GET /youtube/v3/videos is held open (the read-back never answers). */
async function startStallProxy(target: { host: string; port: number }): Promise<Stall> {
  const held: http.ServerResponse[] = [];
  const server = http.createServer((req, res) => {
    if (p.stall && req.method === 'GET' && (req.url ?? '').startsWith('/youtube/v3/videos')) { p.held++; held.push(res); return; }
    const up = http.request({ host: target.host, port: target.port, method: req.method, path: req.url, headers: req.headers, agent: false }, (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.pipe(up);
  });
  await new Promise<void>((r) => server.listen(0, target.host, () => r()));
  const port = (server.address() as net.AddressInfo).port;
  const p: Stall = { url: `http://${target.host}:${port}`, host: target.host, stall: false, held: 0, close: () => new Promise<void>((r) => { for (const h of held) h.destroy(); server.close(() => r()); server.closeAllConnections(); }) };
  return p;
}

// ---------------------------------------------------------------- state of the run
// the double (a YoutubeDouble, assigned from startYoutubeDouble below); the checks read the JSON it recorded loosely, hence `any`
let root = '', ddir = '', s: RunningServer, double: any, proxy: Stall | null = null, pid = '', film: { id: string; bytes: Buffer }, still: { id: string; bytes: Buffer };
const mod = { followAuthorize, DOUBLE_CLIENT };
/** every address the server's safe fetch asked the (labelled) policy about, and every base URL handed to the server (P13) */
const classified: string[] = [];
const basesUsed: string[] = [];
const c = client(() => s);
const logs: string[] = [];
const transcript: string[] = [];
const call = async (who: 'owner' | 'agent' | 'observer', method: string, p: string, body?: unknown) => { const r = await c.api(who, method, p, body); transcript.push(r.raw.toString('utf8')); return r; };
const asDeps = (v: unknown): never => v as never;

async function boot(mode: 'open' | 'guarded', viaProxy = false): Promise<void> {
  const base = youtubeDoubleTest(double, defaultAddressPolicy);
  const test = { ...base, addressPolicy: { label: base.addressPolicy.label, classify: (a: string, fam: 4 | 6) => { classified.push(a); return base.addressPolicy.classify(a, fam); } } };
  if (viaProxy && proxy) test.baseUrls = { ...test.baseUrls, api: proxy.url };
  basesUsed.push(...Object.values(test.baseUrls));
  s = await startServer({ port: 0, dataDir: ddir, mode, importReserveBytes: 1024 ** 2, speechPython: null, voicePython: null, backupDir: null }, asDeps({ publishTest: test }));
}
const reboot = async (mode: 'open' | 'guarded', viaProxy = false) => { await s.close().catch(() => undefined); await boot(mode, viaProxy); };

/** A synthetic export row (an export job's output, random bytes) in the store's out folder: for the sizes the editor's tiny film cannot make. */
function syntheticExport(bytes: number, ext = 'mp4'): { id: string; bytes: Buffer } {
  const j = s.store.createJob(pid, 'export', 'user:local', { options: { format: 'mp4-h264-aac' } });
  const file = `${j.id}.${ext}`;
  const buf = randomBytes(bytes);
  fs.writeFileSync(path.join(s.store.outDir, file), buf);
  s.store.updateJob(j.id, { status: 'succeeded', output: { file, bytes: buf.length, mimeType: 'video/mp4', options: { format: 'mp4-h264-aac' }, manifest: { output: { width: 1920, height: 1080 } } } });
  return { id: j.id, bytes: buf };
}
const publishBody = (over: Record<string, unknown> = {}, meta: Record<string, unknown> = {}) => ({ destination: 'youtube', exportJobId: film.id, meta: { title: 'סרט לבדיקה', madeForKids: false, ...meta }, ...over });
const finishedJob = async (jobId: string, ms = 120_000) => { const j = await c.finished(jobId, ms); return { ...j, out: j.output as any, err: (j as any).error as any }; };
const signIn = async (): Promise<void> => {
  const st = await call('owner', 'POST', '/api/v1/publish/youtube/sign-in');
  need(st.status === 200 && typeof st.body.authorizeUrl === 'string', 'the owner starts the sign-in', st.body);
  const cb = await mod.followAuthorize(st.body.authorizeUrl);
  need(cb.status === 200, 'the callback page', cb.status);
};
const dests = async () => (await call('owner', 'GET', '/api/v1/publish/destinations')).body as { destination: string; state: string; signedInAt?: string | null; signInExpiresEstimate?: string | null }[];
const connected = (p: number, host = '127.0.0.1') => new Promise<boolean>((r) => { const k = net.connect({ host, port: p }); k.once('connect', () => { k.destroy(); r(true); }); k.once('error', () => r(false)); });

const CHECKS: Record<string, () => Promise<Outcome>> = {
  P1: async () => {
    const d0 = (await dests()).find((d) => d.destination === 'youtube')!;
    need(d0.state === 'needs_client', 'before any client the state is needs_client', d0);
    const agentPut = await call('agent', 'PUT', '/api/v1/publish/youtube/client', mod.DOUBLE_CLIENT);
    need(agentPut.status === 403 && agentPut.body.error.code === 'owner_required', 'an agent storing a client (open mode)', agentPut.body);
    const agentIn = await call('agent', 'POST', '/api/v1/publish/youtube/sign-in');
    need(agentIn.status === 403 && agentIn.body.error.code === 'owner_required', 'an agent signing in (open mode)', agentIn.body);
    const put = await call('owner', 'PUT', '/api/v1/publish/youtube/client', mod.DOUBLE_CLIENT);
    need(put.status === 200 && put.body.state === 'needs_sign_in' && !put.raw.toString().includes(mod.DOUBLE_CLIENT.clientSecret), 'the owner stores the client; the answer holds no secret', put.body);
    const st = await call('owner', 'POST', '/api/v1/publish/youtube/sign-in');
    const url = new URL(st.body.authorizeUrl);
    const redirect = new URL(url.searchParams.get('redirect_uri') ?? 'http://x/');
    const state = url.searchParams.get('state') ?? '';
    const port = Number(redirect.port);
    need(redirect.hostname === '127.0.0.1' && port > 0, 'the callback is on 127.0.0.1', redirect.href);
    need(await connected(port, '127.0.0.1') && !(await connected(port, '127.0.0.2')), 'the listener answers on 127.0.0.1 only (not on 127.0.0.2)');
    const wrong = await fetch(`http://127.0.0.1:${port}/callback?code=whatever&state=wrong-${state}`, { headers: { connection: 'close' } });
    need(wrong.status >= 400 && (await fetch(`http://127.0.0.1:${port}/other`, { headers: { connection: 'close' } })).status === 404, 'a wrong state is refused; any other path is 404', wrong.status);
    need((await dests()).find((d) => d.destination === 'youtube')!.state === 'needs_sign_in', 'a refused callback stores nothing');
    const cb = await mod.followAuthorize(st.body.authorizeUrl);
    need(cb.status === 200 && cb.body.includes('החיבור הצליח'), 'the right state: the page says «החיבור הצליח»', cb.body.slice(0, 200));
    const y = (await dests()).find((d) => d.destination === 'youtube')!;
    need(y.state === 'ready' && !!y.signedInAt && !!y.signInExpiresEstimate, 'ready with the 7-day estimate', y);
    await until(() => true);
    need(!(await connected(port)), 'the listener is closed after the first valid callback');
    const token = double.issued.refresh[0] as string;
    const holders = filesContaining(ddir, token);
    const keyDir = path.join(ddir, 'connectors', 'keys');
    const keyFiles = fs.existsSync(keyDir) ? fs.readdirSync(keyDir).map((n) => path.join(keyDir, n)) : [];
    const stored = keyFiles.filter((k) => fs.readFileSync(k, 'utf8').includes(token));
    need(holders.length === 0 && stored.length === 1 && (fs.statSync(stored[0]!).mode & 0o777) === 0o600, 'the token is only in the key store, mode 0600', { holders, stored: stored.map((k) => (fs.statSync(k).mode & 0o777).toString(8)) });
    need(!transcript.join('\n').includes(token) && !transcript.join('\n').includes(mod.DOUBLE_CLIENT.clientSecret) && !logs.join('\n').includes(token), 'no answer or log line holds the token or the secret');
    evidence.P1 = { listenerPort: port, wrongStateStatus: wrong.status, keyFileMode: (fs.statSync(stored[0]!).mode & 0o777).toString(8), estimate: y.signInExpiresEstimate };
    return true;
  },
  P2: async () => {
    // the export's credit lines are a LABELLED stand-in row written into the film's output (the real lines come from library items)
    const credit = 'Music: Stand-in Song by Nobody (CC BY 4.0), labelled stand-in credit line';
    const row = s.store.getJob(film.id) as any;
    s.store.updateJob(film.id, { output: { ...row.output, licence: { credits: { descriptionText: credit } } } });
    const plan = await call('agent', 'POST', `/api/v1/projects/${pid}/publish/plan`, { destination: 'youtube', exportJobId: film.id, lang: 'he' });
    need(plan.status === 200 && String(plan.body.meta.description).includes(credit) && plan.body.meta.visibility === 'private', 'the plan carries the credit lines and private', plan.body.meta);
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({}, { description: plan.body.meta.description }));
    need(a.status === 202, 'an agent publishes in open mode', a.body);
    const w = (a.body.warnings as { code: string }[]).map((x) => x.code);
    need(w.includes('publish_outward') && w.includes('visibility_default_private'), 'the warnings say it is outward and private by default', w);
    const j = await finishedJob(a.body.jobId);
    need(j.status === 'succeeded', 'the job succeeds', j.err);
    const ins = double.inserts.at(-1);
    need(ins.status.privacyStatus === 'private' && ins.snippet.title === 'סרט לבדיקה' && String(ins.snippet.description).includes(credit) && ins.status.selfDeclaredMadeForKids === false, 'the double saw private, the title, the credit lines and the kids answer', ins);
    const before = double.counts.inserts;
    await reboot('guarded');
    const g = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody());
    need(g.status === 403 && g.body.error.code === 'publish_guarded' && double.counts.inserts === before, 'guarded mode refuses the agent: publish_guarded, nothing reached the double', g.body);
    const owner = await call('owner', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p2-guarded-owner' }));
    need(owner.status === 202, 'the owner still publishes in guarded mode', owner.body);
    need((await finishedJob(owner.body.jobId)).status === 'succeeded', 'the owner\'s publish succeeds');
    await reboot('open');
    evidence.P2 = { warnings: w, sent: { privacyStatus: ins.status.privacyStatus, title: ins.snippet.title, kids: ins.status.selfDeclaredMadeForKids } };
    return true;
  },
  P3: async () => {
    const before = double.counts.inserts + double.counts.sessions;
    const meta = { title: 'א'.repeat(101), description: `${'א'.repeat(2500)}x`, visibility: 'public', publishAt: new Date(Date.now() + 86_400_000).toISOString() };
    const body = { destination: 'youtube', exportJobId: film.id, meta };
    const r = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, body);
    const issues = r.body?.error?.details?.issues as { code: string; numbers: Record<string, number> }[];
    need(r.status === 422 && r.body.error.code === 'publish_invalid', 'REST: 422 publish_invalid', r.body);
    need(JSON.stringify(codes(issues)) === JSON.stringify(['description_too_long', 'made_for_kids_missing', 'publish_at_needs_private', 'title_too_long']), 'REST: each issue named', codes(issues));
    const num = (code: string) => issues.find((i) => i.code === code)!.numbers;
    need(num('title_too_long').chars === 101 && num('title_too_long').max === 100 && num('description_too_long').bytes === 5001 && num('description_too_long').max === 5000, 'REST: the numbers', issues);
    const m = await c.rpc('agent', 'tools/call', { name: 'publish_video', arguments: { projectId: pid, ...body } });
    const text = JSON.stringify(m);
    need(['title_too_long', 'description_too_long', 'publish_at_needs_private', 'made_for_kids_missing'].every((k) => text.includes(k)), 'MCP: the same issues', text.slice(0, 400));
    need(double.counts.inserts + double.counts.sessions === before, 'nothing reached the double');
    evidence.P3 = { rest: codes(issues), numbers: issues.map((i) => i.numbers) };
    return true;
  },
  P4: async () => {
    const big = syntheticExport(2 * 8 * 1024 ** 2 + 12_345);
    const sessions = double.counts.sessions, queries = double.counts.statusQueries, puts = double.counts.puts;
    double.cutOnce = true;
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ exportJobId: big.id }));
    need(a.status === 202, 'the publish starts', a.body);
    const j = await finishedJob(a.body.jobId, 240_000);
    need(j.status === 'succeeded', 'the upload resumes and succeeds', j.err);
    const v = double.videos.get(j.out.remoteId);
    need(v && v.sha256 === sha(big.bytes) && v.bytes === big.bytes.length, 'the double\'s bytes equal the export\'s (sha256)', { got: v?.sha256, want: sha(big.bytes) });
    // the double keeps half of the cut chunk: the cut PUT, then the rest from YouTube's Range in whole chunks
    const chunk = 8 * 1024 ** 2, kept = Math.floor(chunk / 2), wantPuts = 1 + Math.ceil((big.bytes.length - kept) / chunk);
    const resumed = double.seen.filter((x: { method: string; headers: Record<string, unknown> }) => x.method === 'PUT' && /^bytes \d+-/.test(String(x.headers['content-range'] ?? ''))).slice(-(wantPuts - 1))[0];
    need(double.counts.sessions === sessions + 1 && double.counts.statusQueries > queries && double.counts.puts - puts === wantPuts, `one session, a status query after the cut, ${wantPuts} PUTs`, { sessions: double.counts.sessions - sessions, queries: double.counts.statusQueries - queries, puts: double.counts.puts - puts });
    need(String(resumed?.headers['content-range'] ?? '').startsWith(`bytes ${kept}-`), 'the upload continued from the Range YouTube answered (half of the cut chunk kept)', resumed?.headers['content-range']);
    evidence.P4 = { bytes: big.bytes.length, puts: double.counts.puts - puts, statusQueries: double.counts.statusQueries - queries, sha256: v.sha256 };
    return true;
  },
  P5: async () => {
    proxy = await startStallProxy({ host: double.host, port: double.port });
    await reboot('open', true);
    const mid = syntheticExport(1024 ** 2 + 77);
    proxy.stall = true;
    const sessions = double.counts.sessions, videos = double.videos.size;
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ exportJobId: mid.id }));
    need(a.status === 202, 'the publish starts', a.body);
    await until(() => double.videos.size === videos + 1 && proxy!.held > 0, 60_000);
    const queries = double.counts.statusQueries;
    // the final answer's id was written into the job's stage JSON at once (C17d) and the session file went with it
    const stored = JSON.parse(s.store.getJob(a.body.jobId).stage ?? '{}') as { remoteId?: string | null };
    const made = [...double.videos.keys()].at(-1);
    need(stored.remoteId === made, 'the stage JSON holds the id of the final answer before the restart', { stored: stored.remoteId, made });
    await reboot('open', true); // the read-back never answered; the server is stopped and started again on the same data folder
    proxy.stall = false;
    const j = await finishedJob(a.body.jobId, 120_000);
    need(j.status === 'succeeded', 'recovery finishes the job', j.err);
    // with the id stored and no session file there is nothing to ask: no second session, no PUT, the stored id is read back
    // (the session-file path — bytes */LEN first, the id from the 200/201 — is publish/youtube.test.ts P4)
    need(double.counts.sessions === sessions + 1, 'one session only (none opened after the restart)', { sessions: double.counts.sessions - sessions, queries: double.counts.statusQueries - queries });
    need(double.videos.has(j.out.remoteId) && [...double.videos.keys()].length === videos + 1, 'the id is the one the double made');
    need(fs.readdirSync(path.join(ddir, 'publish')).filter((n) => n.endsWith('.session')).length === 0, 'the session file is gone after success');
    await proxy.close(); proxy = null;
    await reboot('open');
    evidence.P5 = { sessions: double.counts.sessions - sessions, statusQueriesAfterRestart: double.counts.statusQueries - queries, storedRemoteId: true };
    return true;
  },
  P6: async () => {
    const t0 = double.thumbnailSha256.length;
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ thumbnail: { exportJobId: still.id } }));
    const j = await finishedJob(a.body.jobId);
    need(j.status === 'succeeded' && j.out.thumbnail === 'set', 'the thumbnail is set', j.out);
    need(double.thumbnailSha256.length === t0 + 1 && double.thumbnailSha256.at(-1) === sha(still.bytes), 'thumbnails.set received exactly the PNG export\'s bytes', { got: double.thumbnailSha256.at(-1), want: sha(still.bytes) });
    double.thumbnail = 'forbidden';
    const b = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ thumbnail: { exportJobId: still.id }, idempotencyKey: 'p6-forbidden' }));
    const k = await finishedJob(b.body.jobId);
    double.thumbnail = 'ok';
    need(k.status === 'succeeded' && k.out.thumbnail === 'not_set' && (k.out.warnings as { code: string }[]).some((w) => w.code === 'thumbnail_not_set'), 'a 403 on the thumbnail: the video is up with thumbnail_not_set', k.out);
    evidence.P6 = { pngBytes: still.bytes.length, sha256: sha(still.bytes), forbidden: k.out.thumbnail };
    return true;
  },
  P7: async () => {
    const lists = double.counts.lists;
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p7-ok' }, { visibility: 'unlisted' }));
    const j = await finishedJob(a.body.jobId);
    need(j.status === 'succeeded' && double.counts.lists > lists, 'succeeded only after videos.list', { lists: double.counts.lists - lists });
    need(j.out.remoteId && j.out.visibility === 'unlisted' && /^https:\/\//.test(j.out.url) && j.out.publishAt === null && double.videos.has(j.out.remoteId), 'the result: { remoteId, url, visibility, publishAt }', j.out);
    double.readBack = 'otherTitle';
    const b = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p7-other' }));
    const k = await finishedJob(b.body.jobId);
    double.readBack = 'echo';
    const id = [...double.videos.keys()].at(-1) as string;
    need(k.status === 'failed' && k.err.code === 'publish_unverified' && JSON.stringify(k).includes(id), 'another title: publish_unverified naming the id', k.err);
    evidence.P7 = { result: j.out, unverified: { code: k.err.code, namesId: true } };
    return true;
  },
  P8: async () => {
    const at = new Date(Date.now() + 2 * 86_400_000);
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p8-future' }, { visibility: 'private', publishAt: at.toISOString() }));
    need(a.status === 202 && !(a.body.warnings as { code: string }[]).some((w) => w.code === 'publish_at_past'), 'a future schedule: no past warning', a.body);
    const j = await finishedJob(a.body.jobId);
    need(j.status === 'succeeded' && Date.parse(double.inserts.at(-1).status.publishAt) === at.getTime(), 'status.publishAt reached the double', double.inserts.at(-1).status);
    const p = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p8-past' }, { visibility: 'private', publishAt: new Date(Date.now() - 3_600_000).toISOString() }));
    need(p.status === 202 && (p.body.warnings as { code: string }[]).some((w) => w.code === 'publish_at_past'), 'a past time: publish_at_past, and the publish goes on', p.body);
    need((await finishedJob(p.body.jobId)).status === 'succeeded', 'it still publishes');
    evidence.P8 = { sentPublishAt: double.inserts.at(-2)?.status?.publishAt };
    return true;
  },
  P9: async () => {
    double.expireAccess(); double.refuseRefresh = true;
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p9-refresh' }));
    const j = await finishedJob(a.body.jobId);
    double.refuseRefresh = false;
    need(j.status === 'failed' && j.err.code === 'destination_signed_out', 'a refused refresh is destination_signed_out', j.err);
    await signIn(); // the owner signs in again
    double.quotaReason = 'quotaExceeded';
    const b = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, publishBody({ idempotencyKey: 'p9-quota' }));
    const k = await finishedJob(b.body.jobId);
    double.quotaReason = null;
    need(k.status === 'failed' && k.err.code === 'destination_quota', 'a 403 quotaExceeded is destination_quota', k.err);
    const needles = [mod.DOUBLE_CLIENT.clientSecret, ...double.issued.access, ...double.issued.refresh] as string[];
    const hits = needles.flatMap((n) => [...filesContaining(ddir, n).map((x) => `file ${x}`), ...(transcript.join('\n').includes(n) ? ['an answer'] : []), ...(logs.join('\n').includes(n) ? ['the log'] : [])]);
    need(hits.length === 0, 'no answer, log line or file (outside the key store) holds the secret or a token', hits);
    evidence.P9 = { signedOut: j.err.code, quota: k.err.code, needlesChecked: needles.length };
    return true;
  },
  P10: async () => {
    const sessions = double.counts.sessions;
    const body = publishBody({ idempotencyKey: 'p10-same' });
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, body);
    const b = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, body);
    need(a.status === 202 && b.status === 202 && a.body.jobId === b.body.jobId, 'the same key: one job', [a.body, b.body]);
    await finishedJob(a.body.jobId);
    need(double.counts.sessions === sessions + 1, 'one upload session at the double', double.counts.sessions - sessions);
    evidence.P10 = { jobId: a.body.jobId, sessions: 1 };
    return true;
  },
  P11: async () => {
    const dir = path.join(root, 'out-folder');
    fs.mkdirSync(dir, { recursive: true });
    const inside = path.join(ddir, 'inside-data'); fs.mkdirSync(inside, { recursive: true });
    const bad = await call('agent', 'PUT', '/api/v1/publish/settings', { folder: inside });
    need(bad.status === 400 && bad.body.error.code === 'folder_inside_data', 'a folder inside the data folder', bad.body);
    const set = await call('agent', 'PUT', '/api/v1/publish/settings', { folder: dir });
    need(set.status === 200 && set.body.folder === dir, 'an agent sets the folder in open mode', set.body);
    const body = { destination: 'folder', exportJobId: film.id, meta: { title: 'סרט לבדיקה' }, thumbnail: { exportJobId: still.id } };
    const a = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, body);
    const j = await finishedJob(a.body.jobId);
    need(j.status === 'succeeded' && /^סרט לבדיקה \d{4}-\d{2}-\d{2}$/.test(j.out.folderName), 'the folder is "<title> <date>"', j.out);
    const folder = path.join(dir, j.out.folderName);
    const names = fs.readdirSync(folder);
    const hashes = new Map(names.map((n) => [n, sha(fs.readFileSync(path.join(folder, n)))]));
    need(names.length === 3 && names.some((n) => n.endsWith('.description.txt')), 'the film, the PNG and <title>.description.txt', names);
    need([...hashes.values()].includes(sha(film.bytes)) && [...hashes.values()].includes(sha(still.bytes)), 'sizes and sha256 equal the originals', [...hashes.values()]);
    need((j.out.files as { sha256: string }[]).every((x) => [...hashes.values()].includes(x.sha256)), 'the result\'s sha256 rows match what is on disk');
    const b = await call('agent', 'POST', `/api/v1/projects/${pid}/publish`, { ...body, idempotencyKey: 'p11-second' });
    const k = await finishedJob(b.body.jobId);
    need(k.status === 'succeeded' && k.out.folderName === `${j.out.folderName} (2)`, 'a second publish of the same title is "(2)"', k.out.folderName);
    need(names.every((n) => sha(fs.readFileSync(path.join(folder, n))) === hashes.get(n)), 'nothing in the first folder was overwritten');
    need(!JSON.stringify(j.out).includes(dir), 'the result holds no absolute path');
    evidence.P11 = { folder: j.out.folderName, second: k.out.folderName, files: names.length };
    return true;
  },
  P12: async () => ui(),
  P13: async () => {
    const foreign = [...new Set(classified)].filter((a) => a !== double.host);
    need(classified.length > 0 && foreign.length === 0, 'every address the server classified is the double\'s own', { classified: [...new Set(classified)], foreign });
    const badBases = [...new Set(basesUsed)].filter((u) => new URL(u).hostname !== double.host);
    need(badBases.length === 0, 'every base URL points at the double', badBases);
    const n = double.counts;
    need(n.sessions > 0 && n.puts > 0 && n.exchanges > 0 && n.refreshes > 0 && n.thumbnails > 0 && n.lists > 0, 'the double\'s counters account for the run', n);
    const counted = n.inserts + n.puts + n.exchanges + n.refreshes + n.thumbnails + n.lists;
    need(double.seen.length >= counted, 'every counted request is in the double\'s own log', { seen: double.seen.length, counted });
    evidence.P13 = { addresses: [...new Set(classified)], classified: classified.length, counts: n, seen: double.seen.length };
    return true;
  },
};

/** P12: the built editor in headless Chromium (needs pnpm build). */
async function ui(): Promise<Outcome> {
  const dist = fileURLToPath(new URL('../../../apps/web/dist/index.html', import.meta.url));
  if (!fs.existsSync(dist)) return BLOCKED('the web build is missing (run pnpm build first)');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8' } });
  const errors: string[] = [];
  try {
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'he-IL', reducedMotion: 'reduce' })).newPage();
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(s.ownerUrl);
    await page.goto(`${s.url}/?project=${pid}`);
    await page.getByTestId('export').waitFor({ timeout: 60_000 });
    const rtl = await page.evaluate(() => document.documentElement.dir);
    await startExport(page);
    await page.getByTestId('export-download').waitFor({ timeout: 300_000 });
    // the step opens from the finished file card
    await page.getByTestId(TID.open).focus(); await page.keyboard.press('Enter');
    await page.getByTestId(TID.step).waitFor({ timeout: 10_000 });
    for (const fl of PUBLISH_RULES.youtube.fields) await page.getByTestId(TID.field(fl.id)).waitFor({ timeout: 5000 });
    const outward = (await page.getByTestId(TID.warnings).textContent()) ?? '';
    const chipState = (await page.getByTestId(TID.destinationState('youtube')).textContent()) ?? '';
    // counters and issues, live
    await page.getByTestId(TID.field('title')).fill('א'.repeat(101));
    const over = await page.getByTestId(TID.counter('title')).getAttribute('data-over');
    const issue = (await page.getByTestId(TID.issue('title')).textContent()) ?? '';
    await page.getByTestId(TID.field('title')).fill('סרט משפחתי');
    const kidsIssue = (await page.getByTestId(TID.issue('madeForKids')).textContent()) ?? '';
    await page.getByTestId(TID.field('madeForKids')).getByRole('radio').nth(1).check();
    // the thumbnail from the frame under the playhead
    await page.getByTestId(TID.thumbFromFrame).click();
    await page.getByTestId(TID.thumbImage).waitFor({ timeout: 120_000 });
    const thumbSrc = (await page.getByTestId(TID.thumbImage).getAttribute('src')) ?? '';
    const pngOk = await page.evaluate(async (u) => { const r = await fetch(u); return (await r.blob()).type; }, thumbSrc);
    // keyboard path: from the first control of the dialog to «פרסום» by Tab alone
    await page.getByTestId(TID.destination('youtube')).focus();
    let presses = 0, reached = false;
    const trail: string[] = [];
    for (; presses < 60 && !reached; presses++) { await page.keyboard.press('Tab'); const at = await page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return a ? `${a.tagName.toLowerCase()}${a.dataset.testid ? `#${a.dataset.testid}` : ''}` : 'none'; }); trail.push(at); reached = at.endsWith(`#${TID.send}`); }
    need(reached, 'Tab alone reaches «פרסום» inside the dialog', { presses, trail: trail.slice(-12) });
    await page.keyboard.press('Enter');
    await page.getByTestId(TID.progress).or(page.getByTestId(TID.result)).or(page.getByTestId(TID.failure)).first().waitFor({ timeout: 60_000 });
    const failed = (await page.getByTestId(TID.failure).count()) ? await page.getByTestId(TID.failure).textContent() : null;
    need(!failed, 'the publish from the step started', failed);
    await page.getByTestId(TID.resultLink).waitFor({ timeout: 120_000 });
    const link = page.getByTestId(TID.resultLink);
    const href = (await link.getAttribute('href')) ?? '', rel = (await link.getAttribute('rel')) ?? '', target = (await link.getAttribute('target')) ?? '';
    const sent = double.inserts.at(-1);
    const page1 = await page.content();
    // Settings › «חיבורים»
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.getByTestId('rail-settings').focus(); await page.keyboard.press('Enter');
    await page.getByTestId(TID.connections).waitFor({ timeout: 10_000 });
    const card = (await page.getByTestId(TID.youtubeCard).textContent()) ?? '';
    const estimate = (await page.getByTestId('publish-connect-estimate').textContent().catch(() => null)) ?? '';
    const secretType = await page.getByTestId(TID.clientSecret).getAttribute('type');
    const allPage = (await page.content()) + page1;
    const leaked = [mod.DOUBLE_CLIENT.clientSecret, ...double.issued.access, ...double.issued.refresh].filter((n: string) => allPage.includes(n));
    evidence.P12 = { dir: rtl, chipState, over, issue, kidsIssue, thumbType: pngOk, tabPresses: presses, href, rel, target, privacyStatus: sent?.status?.privacyStatus, estimate: estimate.slice(0, 120) };
    need(rtl === 'rtl', 'the editor is right-to-left', rtl);
    need(outward.includes('לא יכול לבטל') && chipState.length > 0, 'the outward line and the destination state are said', { outward, chipState });
    need(over === 'true' && issue.includes('101') && kidsIssue.includes('YouTube שואלת'), 'live counter and issue lines', { over, issue, kidsIssue });
    need(pngOk === 'image/png', 'the thumbnail is the PNG export', pngOk);
    need(reached, 'Tab alone reaches «פרסום»', presses);
    need(/^https:\/\//.test(href) && rel.includes('noopener') && rel.includes('noreferrer') && target === '_blank', 'the result link opens safely', { href, rel, target });
    need(sent?.status?.privacyStatus === 'private' && sent?.snippet?.title === 'סרט משפחתי', 'the double saw the private default and the typed title', sent);
    need(card.includes('7 ימים') && estimate.includes('הערכה'), 'the YouTube card carries the 7-day note and the labelled estimate', { card: card.slice(0, 200), estimate });
    need(secretType === 'password' && leaked.length === 0, 'the secret field is a password field; no token or secret is on the page', leaked);
    need(errors.length === 0, 'no page errors', errors);
    return true;
  } finally { await browser.close(); }
}

async function main(): Promise<number> {
  const built = PUBLISH_BUILT.server && PUBLISH_BUILT.youtube;
  if (!built) {
    for (const k of PUBLISH_PROOF_CHECKS) console.log(`todo ${k}`);
    console.log(`\nproof:publish — blocked: the publish runtime is not built in this build (${PUBLISH_PROOF_CHECKS.length} checks named)`);
    return 2;
  }
  const realLog = console.log, realErr = console.error, realWarn = console.warn;
  const keep = (fn: (...a: unknown[]) => void) => (...a: unknown[]) => { logs.push(a.map(String).join(' ')); fn(...a); };
  console.log = keep(realLog); console.error = keep(realErr); console.warn = keep(realWarn);
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-publish-proof-'));
  ddir = path.join(root, 'data');
  try {
    double = (await startYoutubeDouble()) satisfies YoutubeDouble;
    if (double.label !== YOUTUBE_DOUBLE_LABEL) throw new Error('not the labelled double');
    await boot('open');
    pid = (await call('owner', 'POST', '/api/v1/projects', { name: 'סרט לבדיקה', width: 1920, height: 1080 })).body.project.id as string;
    const png = path.join(root, 'still.png');
    execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=s=1920x1080', '-frames:v', '1', png]);
    const owner = await ownerApi(s.url, s.auth.tokens.owner);
    const asset = (await owner.upload(pid, png)).assetId;
    await owner.tx(pid, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(60) } }]);
    // the editor's own exports: the film and the PNG of frame 10
    const filmJob = (await owner.call(`/projects/${pid}/exports`, {})).body.jobId as string;
    const stillJob = (await owner.call(`/projects/${pid}/exports`, { format: 'png', frame: 10 })).body.jobId as string;
    for (const id of [filmJob, stillJob]) { const j = await owner.waitJob(id, 600_000); if (j.status !== 'succeeded') throw new Error(`export ${id} ${j.status}`); }
    film = { id: filmJob, bytes: (await owner.call(`/jobs/${filmJob}/output`)).body as Buffer };
    still = { id: stillJob, bytes: (await owner.call(`/jobs/${stillJob}/output`)).body as Buffer };
    for (const name of PUBLISH_PROOF_CHECKS) {
      const id = name.split(' ')[0]!;
      const t0 = Date.now();
      let r: Outcome;
      try { r = await CHECKS[id]!(); } catch (e) { r = `FAIL: ${e instanceof Error ? e.message : String(e)}`; }
      const state = r === true ? 'pass' : r.startsWith('BLOCKED') ? 'blocked' : 'fail';
      results.push({ check: name, state, ...(r === true ? {} : { detail: r }) });
      realLog(`${state === 'pass' ? '  ok   ' : state === 'blocked' ? ' BLOCK ' : ' FAIL  '} ${name.slice(0, 140)}${r === true ? '' : `\n         ${r}`}  (${Date.now() - t0} ms)`);
    }
  } finally {
    console.log = realLog; console.error = realErr; console.warn = realWarn;
    await s?.close().catch(() => undefined);
    await proxy?.close().catch(() => undefined);
    await double?.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
  const code = results.some((r) => r.state === 'fail') ? 1 : results.some((r) => r.state === 'blocked') ? 2 : 0;
  const rootDir = fileURLToPath(new URL('../../../', import.meta.url));
  fs.mkdirSync(path.join(rootDir, 'docs', 'evidence'), { recursive: true });
  fs.writeFileSync(path.join(rootDir, 'docs', 'evidence', 'publish-proof.json'), `${JSON.stringify({ when: new Date().toISOString(), exit: code, results, evidence, note: 'LABELLED DOUBLE `double: youtube` only (127.0.0.9, port 0); synthetic export rows for P4/P5; nothing is claimed about the real YouTube (laptop rows P1-P10 of the integration list).' }, null, 2)}\n`);
  console.log(`\nproof:publish — ${results.filter((r) => r.state === 'pass').length}/${results.length} pass, ${results.filter((r) => r.state === 'fail').length} fail, ${results.filter((r) => r.state === 'blocked').length} blocked`);
  return code;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
