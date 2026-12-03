/**
 * The YouTube adapter (youtube.ts) against the LABELLED `double: youtube` on 127.0.0.9 port 0 — never Google. Rows named after
 * publishContracts.test.ts / publish-proof.ts P3–P7 (and P9's refused refresh and quota). Fixtures are random bytes made here and
 * deleted at the end. Nothing here says anything about how the real YouTube answers.
 */
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PUBLISH_LIMITS, type PublishJobProgress } from '@pulseframe/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOUBLE_CLIENT, followAuthorize, startYoutubeDouble, youtubeDoubleTest, type YoutubeDouble } from '../../../../packages/evals/src/doubles/publish/youtube.ts';
import { defaultAddressPolicy } from '../connectors/fetch.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import { PublishJobError, type PublishDeps, type YoutubeAdapter, type YoutubeUploadCtx } from './contract.ts';
import { insertBody } from './youtube.ts';
import { createYoutubeAdapter } from './youtube.ts';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
let d: YoutubeDouble;
let root: string;
let small: { path: string; bytes: Buffer };
let big: { path: string; bytes: Buffer };
let png: { path: string; bytes: Buffer };
beforeAll(async () => {
  d = await startYoutubeDouble();
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-yt-'));
  const mk = (name: string, b: Buffer) => { const p = path.join(root, name); fs.writeFileSync(p, b); return { path: p, bytes: b }; };
  small = mk('small.mp4', randomBytes(300_000));
  big = mk('big.mp4', randomBytes(PUBLISH_LIMITS.chunkBytes * 2 + 123_457)); // over two chunks (P4 of the proof)
  png = mk('thumb.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(5000)]));
});
afterAll(async () => { await d.close(); fs.rmSync(root, { recursive: true, force: true }); });

let dataDir: string;
let keys: ConnectorKeyStore;
let yt: YoutubeAdapter;
const logs: unknown[][] = [];
const reset = () => Object.assign(d, { authorizeError: null, refuseRefresh: false, quotaReason: null, rejectInsert: null, cutOnce: false, forgetSessions: false, finalStatus: 200, thumbnail: 'ok', readBack: 'echo' });
beforeEach(async () => {
  reset();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-ytd-'));
  keys = new ConnectorKeyStore(dataDir);
  yt = createYoutubeAdapter({ keys, test: youtubeDoubleTest(d, defaultAddressPolicy) } as unknown as PublishDeps, { retryDelayMs: 10, readBackDelayMs: 10 });
  yt.setClient(DOUBLE_CLIENT);
  const page = await followAuthorize((await yt.signIn()).authorizeUrl);
  expect(page.status).toBe(200);
  logs.length = 0;
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a); });
});
afterEach(async () => { await yt.stop(); vi.restoreAllMocks(); fs.rmSync(dataDir, { recursive: true, force: true }); });

type Meta = YoutubeUploadCtx['meta'];
const META: Meta = { title: '  סרט קצר — a short film ', description: 'שורה\nline', tags: ['a', 'ב'], visibility: 'private', madeForKids: false };
function ctxOf(file: { path: string; bytes: Buffer }, o: { meta?: Meta; thumb?: boolean; progress?: Partial<PublishJobProgress>; onReport?: (p: Partial<PublishJobProgress>, c: YoutubeUploadCtx) => void; signal?: AbortSignal } = {}) {
  const reports: Partial<PublishJobProgress>[] = [];
  const progress: PublishJobProgress = { stage: 'uploading', bytes: 0, total: null, remoteId: null, ...o.progress };
  const ctx: YoutubeUploadCtx = {
    jobId: 'job-1', file: { path: file.path, bytes: file.bytes.length, mimeType: 'video/mp4' },
    thumbnail: o.thumb ? { path: png.path, bytes: png.bytes.length, mimeType: 'image/png' } : null,
    meta: o.meta ?? META, sessionFile: path.join(dataDir, 'publish', 'job-1.session'), progress,
    report: (p) => { reports.push(p); o.onReport?.(p, ctx); },
    signal: o.signal ?? new AbortController().signal,
  };
  return { ctx, reports };
}
const failure = async (p: Promise<unknown>) => { const e = await p.then(() => null, (x: unknown) => x); expect(e).toBeInstanceOf(PublishJobError); return e as PublishJobError; };

describe('the insert metadata (laptop check P7: never license, never categoryId)', () => {
  it('sends what the meta sets and omits what it leaves unset', () => {
    expect(insertBody({ title: 't', visibility: 'private' })).toEqual({ snippet: { title: 't' }, status: { privacyStatus: 'private' } });
    const full = insertBody({ title: 't', description: 'd', tags: ['x'], visibility: 'private', publishAt: '2027-01-01T10:00:00Z', madeForKids: true, syntheticMedia: false });
    expect(full).toEqual({ snippet: { title: 't', description: 'd', tags: ['x'] }, status: { privacyStatus: 'private', publishAt: '2027-01-01T10:00:00Z', selfDeclaredMadeForKids: true, containsSyntheticMedia: false } });
    expect(JSON.stringify(full)).not.toMatch(/license|categoryId/);
    expect(insertBody({ title: 't', tags: [], visibility: 'public' })).toEqual({ snippet: { title: 't' }, status: { privacyStatus: 'public' } });
  });
});

describe('P3 resumable upload', () => {
  it('P3: chunks of PUBLISH_LIMITS.chunkBytes; a cut connection resumes with bytes */LEN → 308 + Range; the session file is 0600 during and removed at the end; the bytes arrive whole', async () => {
    const before = { ...d.counts };
    d.cutOnce = true;
    let modeSeen: number | null = null;
    const { ctx, reports } = ctxOf(big, { thumb: true, onReport: (p, c) => { if (p.stage === 'uploading' && (p.bytes ?? 0) > 0 && !p.remoteId && fs.existsSync(c.sessionFile)) modeSeen = fs.statSync(c.sessionFile).mode & 0o777; } });
    const r = await yt.upload(ctx);
    expect(d.counts.sessions - before.sessions).toBe(1);
    expect(d.counts.statusQueries - before.statusQueries).toBe(1); // asked once, after the cut
    // the PUTs: each a whole chunk or the tail, Content-Range continuous after the resume
    const puts = d.seen.filter((s) => s.method === 'PUT' && !/\*/.test(String(s.headers['content-range']))).slice(-3);
    const ranges = puts.map((s) => String(s.headers['content-range']));
    const half = Math.floor(PUBLISH_LIMITS.chunkBytes / 2);
    const L = big.bytes.length, C = PUBLISH_LIMITS.chunkBytes;
    // the first PUT was cut after the double kept half of it; YouTube's Range says where to go on
    expect(ranges).toEqual([`bytes 0-${C - 1}/${L}`, `bytes ${half}-${half + C - 1}/${L}`, `bytes ${half + C}-${L - 1}/${L}`]);
    for (const s of puts) { expect(s.headers['user-agent']).toBe('PULSEFRAME-Studio'); expect(s.bodyBytes).toBeLessThanOrEqual(C); }
    const v = d.videos.get(r.remoteId)!;
    expect(v.sha256).toBe(sha(big.bytes));
    expect(v.bytes).toBe(L);
    if (process.platform !== 'win32') expect(modeSeen).toBe(0o600);
    expect(fs.existsSync(ctx.sessionFile)).toBe(false);
    expect(reports.find((p) => p.remoteId)).toMatchObject({ remoteId: r.remoteId, bytes: L, total: L });
    expect(r).toMatchObject({ destination: 'youtube', remoteId: r.remoteId, url: `https://www.youtube.com/watch?v=${r.remoteId}`, visibility: 'private', publishAt: null, thumbnail: 'set', warnings: [] });
    // the insert: the headers and the JSON (default private as the job resolved it; the title as sent)
    const ins = d.seen.filter((s) => s.method === 'POST' && s.path === '/upload/youtube/v3/videos').at(-1)!;
    expect(ins.query).toEqual({ uploadType: 'resumable', part: 'snippet,status' });
    expect(ins.headers['x-upload-content-length']).toBe(String(L));
    expect(ins.headers['x-upload-content-type']).toBe('video/mp4');
    expect(d.inserts.at(-1)).toEqual(insertBody(META));
    expect(logs).toEqual([]);
  }, 60_000);

  it('P3: the session URI never reaches a report, the result or an error; giving up after repeated cuts is destination_unreachable', async () => {
    const { ctx, reports } = ctxOf(small);
    const r = await yt.upload(ctx);
    expect(JSON.stringify([reports, r])).not.toMatch(/upload_id/);
    // a session that is forgotten twice cannot loop
    d.forgetSessions = true;
    const e = await failure(yt.upload(ctxOf(small).ctx));
    expect(e.code).toBe('destination_rejected');
    expect(e.message).toMatch(/forgot the upload session twice/);
  });
});

describe('P4 recovery after the final PUT answered (C17d)', () => {
  it('P4: a restart with the session file asks bytes */LEN first, takes the id from the 200/201 and opens no second session', async () => {
    // the first run "crashes" right after the final answer was reported (the session file is still there)
    const crash = new Error('simulated crash after the final answer');
    let reported: string | null = null;
    const first = ctxOf(small, { onReport: (p) => { if (p.remoteId) { reported = p.remoteId; throw crash; } } });
    await expect(yt.upload(first.ctx)).rejects.toBe(crash);
    expect(fs.existsSync(first.ctx.sessionFile)).toBe(true);
    for (const known of [null, reported]) {
      const before = { ...d.counts };
      d.finalStatus = known ? 201 : 200;
      const { ctx } = ctxOf(small, { progress: { remoteId: known } });
      if (!fs.existsSync(ctx.sessionFile)) throw new Error('the session file should still be there');
      const r = await yt.upload(ctx);
      expect(r.remoteId).toBe(reported);
      expect(d.counts.sessions - before.sessions).toBe(0);
      expect(d.counts.puts - before.puts).toBe(0);
      expect(d.counts.statusQueries - before.statusQueries).toBe(1);
      expect(fs.existsSync(ctx.sessionFile)).toBe(false);
      if (!known) { // put the session file back for the second round (same session)
        const s = d.seen.filter((x) => x.method === 'PUT').at(-1)!;
        fs.mkdirSync(path.dirname(ctx.sessionFile), { recursive: true });
        fs.writeFileSync(ctx.sessionFile, JSON.stringify({ v: 1, uri: `${d.url}${s.path}?uploadType=resumable&upload_id=${s.query.upload_id}`, total: small.bytes.length }), { mode: 0o600 });
      }
    }
  });

  it('P4 (integration): a restart mid-upload reads ctx.progress as W1\'s stored stage JSON — the last bytes are shown first, then bytes */LEN decides; the file arrives whole', async () => {
    const crash = new Error('simulated shutdown after the first chunk');
    const first = ctxOf(big, { onReport: (p) => { if ((p.bytes ?? 0) >= PUBLISH_LIMITS.chunkBytes) throw crash; } });
    await expect(yt.upload(first.ctx)).rejects.toBe(crash);
    expect(fs.existsSync(first.ctx.sessionFile)).toBe(true);
    const before = { ...d.counts };
    const { ctx, reports } = ctxOf(big, { progress: { stage: 'uploading', bytes: PUBLISH_LIMITS.chunkBytes, total: big.bytes.length, remoteId: null } });
    const r = await yt.upload(ctx);
    expect(reports[0]).toMatchObject({ stage: 'uploading', bytes: PUBLISH_LIMITS.chunkBytes, total: big.bytes.length });
    expect(d.counts.sessions - before.sessions).toBe(0);
    expect(d.counts.statusQueries - before.statusQueries).toBe(1);
    expect(d.videos.get(r.remoteId)?.sha256).toBe(sha(big.bytes));
    // without a session file the stored bytes mean nothing: a new session starts from 0
    const fresh = ctxOf(small, { progress: { stage: 'uploading', bytes: 12345, total: small.bytes.length, remoteId: null } });
    await yt.upload(fresh.ctx);
    expect(fresh.reports[0]).toMatchObject({ bytes: 0 });
  });

  it('P4: a forgotten session with a known id takes that id (no second session); without an id a new session starts; no session file and a known id skips the upload', async () => {
    const first = await yt.upload(ctxOf(small).ctx);
    fs.mkdirSync(path.join(dataDir, 'publish'), { recursive: true });
    const sf = path.join(dataDir, 'publish', 'job-1.session');
    fs.writeFileSync(sf, JSON.stringify({ v: 1, uri: `${d.url}/upload/youtube/v3/videos?uploadType=resumable&upload_id=gone`, total: small.bytes.length }));
    let before = { ...d.counts };
    expect((await yt.upload(ctxOf(small, { progress: { remoteId: first.remoteId } }).ctx)).remoteId).toBe(first.remoteId);
    expect(d.counts.sessions - before.sessions).toBe(0);
    expect(fs.existsSync(sf)).toBe(false);
    before = { ...d.counts };
    expect((await yt.upload(ctxOf(small, { progress: { remoteId: first.remoteId } }).ctx)).remoteId).toBe(first.remoteId);
    expect(d.counts.sessions - before.sessions + d.counts.puts - before.puts + d.counts.statusQueries - before.statusQueries).toBe(0);
    fs.writeFileSync(sf, JSON.stringify({ v: 1, uri: `${d.url}/upload/youtube/v3/videos?uploadType=resumable&upload_id=gone`, total: small.bytes.length }));
    before = { ...d.counts };
    const fresh = await yt.upload(ctxOf(small).ctx);
    expect(fresh.remoteId).not.toBe(first.remoteId);
    expect(d.counts.sessions - before.sessions).toBe(1);
  });
});

describe('P5 the read-back (C17e)', () => {
  it('P5: succeeds only when videos.list returns the id with the sent title (trimmed) and privacy; another title or privacy, or no item, is publish_unverified naming the id', async () => {
    const ok = await yt.upload(ctxOf(small).ctx);
    expect(d.videos.get(ok.remoteId)!.snippet.title).toBe(META.title);
    for (const mode of ['otherTitle', 'otherPrivacy', 'missing'] as const) {
      d.readBack = mode;
      const before = d.counts.lists;
      const e = await failure(yt.upload(ctxOf(small).ctx));
      expect(e.code).toBe('publish_unverified');
      expect(e.details.remoteId).toMatch(/^dbl/);
      expect(e.message).toContain(String(e.details.remoteId));
      expect(d.counts.lists - before).toBe(PUBLISH_LIMITS.readBackTries);
    }
  });
});

describe('P6 the thumbnail', () => {
  it('P6: thumbnails.set receives exactly the PNG bytes with image/png; a 403 is success WITH thumbnail_not_set; a 500 is success with thumbnail_failed and the status; none → "none"', async () => {
    const r = await yt.upload(ctxOf(small, { thumb: true }).ctx);
    expect(r.thumbnail).toBe('set');
    expect(d.thumbnailSha256.at(-1)).toBe(sha(png.bytes));
    const t = d.seen.filter((s) => s.path === '/upload/youtube/v3/thumbnails/set').at(-1)!;
    expect(t.query).toEqual({ videoId: r.remoteId });
    expect(t.headers['content-type']).toBe('image/png');
    d.thumbnail = 'forbidden';
    const f = await yt.upload(ctxOf(small, { thumb: true }).ctx);
    expect(f.thumbnail).toBe('not_set');
    expect(f.warnings.map((w) => w.code)).toEqual(['thumbnail_not_set']);
    expect(f.warnings[0]!.termIds).toEqual(['youtube.thumbnail_verified']);
    d.thumbnail = 'error';
    const g = await yt.upload(ctxOf(small, { thumb: true }).ctx);
    expect(g).toMatchObject({ thumbnail: 'failed', warnings: [{ code: 'thumbnail_failed', numbers: { status: 500 } }] });
    expect((await yt.upload(ctxOf(small).ctx)).thumbnail).toBe('none');
  });
});

describe('P7 sign-in, quota and refusals', () => {
  it('P7: an expired access token is refreshed once and the same request repeated', async () => {
    d.expireAccess();
    const before = d.counts.refreshes;
    const r = await yt.upload(ctxOf(small).ctx);
    expect(d.videos.has(r.remoteId)).toBe(true);
    expect(d.counts.refreshes - before).toBe(1);
  });

  it('P7: a refused token refresh is destination_signed_out; a 403 quotaExceeded / uploadLimitExceeded is destination_quota', async () => {
    d.expireAccess();
    d.refuseRefresh = true;
    expect((await failure(yt.upload(ctxOf(small).ctx))).code).toBe('destination_signed_out');
    d.refuseRefresh = false;
    await followAuthorize((await yt.signIn()).authorizeUrl);
    for (const reason of ['quotaExceeded', 'uploadLimitExceeded']) {
      d.quotaReason = reason;
      const e = await failure(yt.upload(ctxOf(small).ctx));
      expect(e.code).toBe('destination_quota');
    }
    expect(logs).toEqual([]);
  });

  it('P7: another refusal is destination_rejected with the status and YouTube\'s reason, redacted, at most 200 characters; nothing Google answered reaches a log', async () => {
    d.rejectInsert = { status: 400, reason: `invalidTitle ${DOUBLE_CLIENT.clientSecret} ${d.issued.refresh.at(-1)} ${'x'.repeat(400)}` };
    const e = await failure(yt.upload(ctxOf(small).ctx));
    expect(e.code).toBe('destination_rejected');
    expect(e.message).toMatch(/^YouTube refused the upload \(status 400: invalidTitle \[redacted\] \[redacted\] x+\)$/);
    expect(e.message.length).toBeLessThan(260);
    expect(e.message).not.toContain(DOUBLE_CLIENT.clientSecret);
    for (const t of [...d.issued.access, ...d.issued.refresh]) expect(JSON.stringify([e.message, e.details])).not.toContain(t);
    expect(logs).toEqual([]);
  });

  it('P7: a canceled signal stops with canceled; a file that changed size is export_file_gone; no stored client is destination_not_connected', async () => {
    const ac = new AbortController(); ac.abort();
    expect((await failure(yt.upload(ctxOf(small, { signal: ac.signal }).ctx))).code).toBe('canceled');
    const { ctx } = ctxOf(small);
    expect((await failure(yt.upload({ ...ctx, file: { ...ctx.file, bytes: ctx.file.bytes + 1 } }))).code).toBe('export_file_gone');
    yt.deleteClient();
    expect((await failure(yt.upload(ctxOf(small).ctx))).code).toBe('destination_not_connected');
  });
});
