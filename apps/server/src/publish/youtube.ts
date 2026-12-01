/**
 * The YouTube adapter (wave 8 `publish`, W2): contract.ts YoutubeAdapter. Sign-in (signIn.ts + oauth.ts), YouTube's resumable
 * upload, thumbnails.set and the read-back with videos.list. Everything that talks to Google is here; the job row, stages,
 * cancel and recovery decisions are W1's (job.ts), which passes a YoutubeUploadCtx.
 *
 * WIRE FACTS (sources-research.md C1, read 2026-11-26; NONE tried against the real service here, every one is a laptop check):
 * - insert: POST <uploadVideos>?uploadType=resumable&part=snippet,status with X-Upload-Content-Length / X-Upload-Content-Type and
 *   the JSON {snippet:{title,description?,tags?}, status:{privacyStatus, publishAt?, selfDeclaredMadeForKids?, containsSyntheticMedia?}}
 *   (never `license`, never `categoryId`: laptop check P7); the session URI in the answer's Location.
 * - PUT chunks of PUBLISH_LIMITS.chunkBytes with `Content-Range: bytes a-b/LEN`; 308 + `Range: bytes=0-n` → continue at n+1;
 *   status query `Content-Range: bytes * /LEN` (empty body) → 308/Range, or 200/201 with the video resource (its `id`).
 * - thumbnails.set: POST <thumbnailsSet>?videoId=<id> with the image bytes and their Content-Type (the brief's shape; whether Google
 *   also wants `uploadType=media` is not in the research: unknown). 403 = the channel may not set custom thumbnails.
 * - videos.list: GET <videosList>?part=status,snippet&id=<id> → {items:[{id, snippet:{title}, status:{privacyStatus}}]}.
 * - Errors: a 403 whose `error.errors[].reason` is quotaExceeded or uploadLimitExceeded → destination_quota (the reason names come
 *   from the brief, not from a page quoted in the research).
 * Secrets: access tokens in memory; the refresh token and the client in the key store; the session URI in a 0600 file (it is a
 * capability); none of them is ever logged (this module writes no log line), put in an error, a result or a job row. Anything
 * YouTube answers that reaches an error passes the key store's redactor plus the live access token and session URI, ≤ 200 chars.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PUBLISH_LIMITS, publishWarning, type PublishResult, type PublishWarning, type SignInStart, type YoutubeClientBody } from '@pulseframe/core';
import { writePrivateFile } from '../assistant/credential.ts';
import { FetchRefusal, readCapped, type SafeResponse } from '../connectors/fetch.ts';
import { PublishJobError, type PublishDeps, type YoutubeAdapter, type YoutubeUploadCtx } from './contract.ts';
import { authorizeUrl, exchangeCode, JSON_CAP, refreshAccess, youtubeNet, type AccessToken, type OauthClient, type YoutubeNet } from './oauth.ts';
import { openSignInListener, type SignInListener } from './signIn.ts';

/** TEST and PROOF only (labelled): shorter waits between retries and read-back tries. Never from the environment or a route. */
export interface YoutubeAdapterTestTiming { retryDelayMs?: number; readBackDelayMs?: number }
/** Consecutive failed attempts (no byte taken in between) before the upload gives up. */
export const MAX_RESUMES = 5;
/** One chunk PUT may take this long to be answered (8 MiB on a slow uplink); safeOpen's default header timeout is for small calls. */
export const CHUNK_ANSWER_MS = 300_000;
const QUOTA_REASONS = new Set(['quotaExceeded', 'uploadLimitExceeded']);
const REASON_CHARS = 200;

interface SessionFile { v: 1; uri: string; total: number }
type Json = Record<string, unknown>;
const sleep = (ms: number, signal: AbortSignal) => new Promise<void>((r) => { if (signal.aborted || ms <= 0) return r(); const t = setTimeout(r, ms); signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
async function jsonOf(r: SafeResponse): Promise<Json | null> {
  try { const v = JSON.parse((await readCapped(r.body, JSON_CAP)).toString('utf8')) as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Json : null; } catch { return null; }
}
const drain = (r: SafeResponse) => { r.body.resume(); r.body.on('error', () => {}); };
/** YouTube's error reason (`error.errors[0].reason`, else `error.message`), or ''. */
export function errorReason(body: Json | null): string {
  const e = body?.error as Json | undefined;
  const list = Array.isArray(e?.errors) ? e!.errors as Json[] : [];
  const r = list.map((x) => x?.reason).find((x): x is string => typeof x === 'string');
  return r ?? (typeof e?.message === 'string' ? e.message : '');
}
const reasons = (body: Json | null): string[] => {
  const e = body?.error as Json | undefined;
  return (Array.isArray(e?.errors) ? e!.errors as Json[] : []).map((x) => x?.reason).filter((x): x is string => typeof x === 'string');
};
/** The JSON metadata of the insert, from the resolved meta: what the meta leaves unset is omitted. */
export function insertBody(meta: YoutubeUploadCtx['meta']): Json {
  const snippet: Json = { title: meta.title };
  if (meta.description !== undefined) snippet.description = meta.description;
  if (meta.tags && meta.tags.length) snippet.tags = meta.tags;
  const status: Json = { privacyStatus: meta.visibility };
  if (meta.publishAt !== undefined) status.publishAt = meta.publishAt;
  if (meta.madeForKids !== undefined) status.selfDeclaredMadeForKids = meta.madeForKids;
  if (meta.syntheticMedia !== undefined) status.containsSyntheticMedia = meta.syntheticMedia;
  return { snippet, status };
}
const parseRange = (h: string | string[] | undefined): number => {
  const m = /^bytes=0-(\d+)$/.exec(String(Array.isArray(h) ? h[0] : h ?? '').trim());
  return m ? Number(m[1]) + 1 : 0;
};

export function createYoutubeAdapter(deps: PublishDeps, testTiming: YoutubeAdapterTestTiming = {}): YoutubeAdapter {
  const net: YoutubeNet = youtubeNet(deps.test);
  const now = deps.test?.now ?? Date.now;
  const retryDelayMs = testTiming.retryDelayMs ?? 1000;
  const readBackDelayMs = testTiming.readBackDelayMs ?? 2000;
  let access: AccessToken | null = null;
  let listener: SignInListener | null = null;

  const client = (): OauthClient | null => {
    const raw = deps.keys.read('publish.youtube.client');
    if (!raw) return null;
    try { const v = JSON.parse(raw) as Partial<OauthClient>; return typeof v.clientId === 'string' && typeof v.clientSecret === 'string' ? { clientId: v.clientId, clientSecret: v.clientSecret } : null; } catch { return null; }
  };
  const closeListener = async () => { const l = listener; listener = null; if (l) await l.close(); };
  /** Anything YouTube said, before it reaches an error: the stored secrets, the live access token and the session URI removed. */
  const redactor = (extra: (string | null)[]) => {
    const base = deps.keys.redactor();
    const more = [access?.token ?? null, ...extra].filter((x): x is string => !!x && x.length >= 6);
    return (t: string) => more.reduce((s, x) => s.split(x).join('[redacted]').split(encodeURIComponent(x)).join('[redacted]'), base(t)).slice(0, REASON_CHARS);
  };

  async function token(signal: AbortSignal, force = false): Promise<string> {
    if (!force && access && access.expiresAt - 60_000 > now()) return access.token;
    const c = client();
    if (!c) throw new PublishJobError('notConnected');
    const refresh = deps.keys.read('publish.youtube.token');
    if (!refresh) throw new PublishJobError('signedOut');
    access = null;
    access = await refreshAccess(net, c, refresh, now(), signal);
    return access.token;
  }
  /** One authenticated request; a 401 refreshes once and repeats the same request; a second 401 is signedOut. */
  async function authed(signal: AbortSignal, make: (bearer: string) => Promise<SafeResponse>): Promise<SafeResponse> {
    let r = await make(await token(signal));
    if (r.status !== 401) return r;
    drain(r);
    r = await make(await token(signal, true));
    if (r.status === 401) { drain(r); access = null; throw new PublishJobError('signedOut', [], { status: 401 }); }
    return r;
  }
  const refusalToJob = (e: unknown, red: (t: string) => string): PublishJobError => {
    if (e instanceof PublishJobError) return e;
    if (e instanceof FetchRefusal) {
      if (e.code === 'canceled') return new PublishJobError('canceled');
      if (e.code === 'host_not_allowed' || e.code === 'link_address_refused' || e.code === 'link_not_http') return new PublishJobError('rejected', [0, red(`the upload address led outside YouTube's hosts (${e.code})`)]);
      if (e.code === 'stalled' || e.code === 'header_timeout') return new PublishJobError('stalled', [Math.round(CHUNK_ANSWER_MS / 1000)], { seconds: Math.round(CHUNK_ANSWER_MS / 1000) });
      return new PublishJobError('unreachable');
    }
    return new PublishJobError('unreachable');
  };
  /** A non-2xx/308 answer → the job failure (quota, rejected); the body is read for its reason. */
  async function failureOf(r: SafeResponse, red: (t: string) => string): Promise<PublishJobError> {
    const body = await jsonOf(r).catch(() => null);
    if (r.status === 403 && reasons(body).some((x) => QUOTA_REASONS.has(x))) return new PublishJobError('quota', [], { status: 403 });
    if (r.status >= 500) return new PublishJobError('unreachable', [], { status: r.status });
    return new PublishJobError('rejected', [r.status, red(errorReason(body) || `HTTP ${r.status}`)], { status: r.status });
  }

  // ---------------------------------------------------------------- the resumable upload
  async function readSession(file: string, total: number): Promise<string | null> {
    try {
      const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<SessionFile>;
      return s.v === 1 && typeof s.uri === 'string' && s.total === total ? s.uri : null;
    } catch { return null; }
  }
  function writeSession(file: string, uri: string, total: number) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    writePrivateFile(file, JSON.stringify({ v: 1, uri, total } satisfies SessionFile));
  }
  async function openSession(ctx: YoutubeUploadCtx, red: (t: string) => string): Promise<string> {
    const body = JSON.stringify(insertBody(ctx.meta));
    const url = `${net.uploadVideos}?uploadType=resumable&part=snippet,status`;
    let r: SafeResponse;
    try {
      r = await authed(ctx.signal, (bearer) => net.open(url, { method: 'POST', signal: ctx.signal, body, headers: {
        authorization: `Bearer ${bearer}`, 'content-type': 'application/json; charset=UTF-8',
        'x-upload-content-length': String(ctx.file.bytes), 'x-upload-content-type': ctx.file.mimeType,
      } }));
    } catch (e) { throw refusalToJob(e, red); }
    if (r.status !== 200 && r.status !== 201) throw await failureOf(r, red);
    drain(r);
    const loc = r.headers.location;
    if (typeof loc !== 'string' || !/^https?:\/\//i.test(loc)) throw new PublishJobError('rejected', [r.status, 'the answer carried no upload session address']);
    return loc;
  }
  type Step = { kind: 'done'; id: string } | { kind: 'at'; offset: number } | { kind: 'gone' };
  /** Reads a 200/201/308/404/410 answer of the session URI; anything else throws its job failure. */
  async function stepOf(r: SafeResponse, red: (t: string) => string): Promise<Step> {
    if (r.status === 200 || r.status === 201) {
      const v = await jsonOf(r);
      const id = typeof v?.id === 'string' && v.id ? v.id : null;
      if (!id) throw new PublishJobError('rejected', [r.status, 'the final answer named no video id']);
      return { kind: 'done', id };
    }
    if (r.status === 308) { drain(r); return { kind: 'at', offset: parseRange(r.headers.range) }; }
    if (r.status === 404 || r.status === 410) { drain(r); return { kind: 'gone' }; }
    throw await failureOf(r, red);
  }
  const askStatus = (ctx: YoutubeUploadCtx, uri: string) => authed(ctx.signal, (bearer) => net.open(uri, { method: 'PUT', signal: ctx.signal, body: Buffer.alloc(0), headers: { authorization: `Bearer ${bearer}`, 'content-range': `bytes */${ctx.file.bytes}` } }));
  function readChunk(fd: number, offset: number, total: number): Buffer {
    const n = Math.min(PUBLISH_LIMITS.chunkBytes, total - offset);
    const buf = Buffer.allocUnsafe(n);
    let got = 0;
    while (got < n) { const k = fs.readSync(fd, buf, got, n - got, offset + got); if (k === 0) break; got += k; }
    if (got !== n) throw new PublishJobError('exportFileGone');
    return buf;
  }

  /** The upload until the final answer names the video id (reported AT ONCE, C17d). */
  async function uploadFile(ctx: YoutubeUploadCtx): Promise<string> {
    const total = ctx.file.bytes;
    let st: fs.Stats;
    try { st = fs.statSync(ctx.file.path); } catch { throw new PublishJobError('exportFileGone'); }
    if (!st.isFile() || st.size !== total) throw new PublishJobError('exportFileGone');
    let uri = await readSession(ctx.sessionFile, total);
    const red = () => redactor([uri]);
    let offset = 0;
    let known: number | null = null; // offset asked of YouTube (null = ask before the next chunk)
    let renewed = false;
    // recovery: W1's stored stage JSON (ctx.progress) — the last confirmed bytes are shown until YouTube answers `bytes */LEN`
    let shown = uri ? Math.min(Math.max(0, ctx.progress.bytes || 0), total) : 0;
    if (!uri) {
      if (ctx.progress.remoteId) return ctx.progress.remoteId; // finished earlier, the session file already removed
      uri = await openSession(ctx, red());
      writeSession(ctx.sessionFile, uri, total);
      known = 0; shown = 0;
    }
    ctx.report({ stage: 'uploading', bytes: shown, total, remoteId: ctx.progress.remoteId });
    const fd = fs.openSync(ctx.file.path, 'r');
    try {
      let failures = 0;
      let best = known ?? -1; // the furthest offset YouTube has confirmed; failures reset only when it moves forward
      for (;;) {
        if (ctx.signal.aborted) throw new PublishJobError('canceled');
        let step: Step;
        try {
          if (known === null) step = await stepOf(await askStatus(ctx, uri), red());
          else {
            offset = known;
            const chunk = readChunk(fd, offset, total);
            const end = offset + chunk.length - 1;
            const r = await authed(ctx.signal, (bearer) => net.open(uri!, { method: 'PUT', signal: ctx.signal, body: chunk, headerTimeoutMs: CHUNK_ANSWER_MS, headers: {
              authorization: `Bearer ${bearer}`, 'content-type': ctx.file.mimeType, 'content-range': `bytes ${offset}-${end}/${total}`,
            } }));
            step = await stepOf(r, red());
          }
        } catch (e) {
          const j = refusalToJob(e, red());
          if (j.key !== 'unreachable' && j.key !== 'stalled') throw j;
          if (++failures >= MAX_RESUMES) throw j;
          known = null; // a cut connection: ask where YouTube stands (bytes */LEN) before sending again
          await sleep(retryDelayMs * failures, ctx.signal);
          continue;
        }
        if (step.kind === 'done') {
          ctx.report({ stage: 'uploading', bytes: total, total, remoteId: step.id });
          fs.rmSync(ctx.sessionFile, { force: true });
          return step.id;
        }
        if (step.kind === 'gone') {
          fs.rmSync(ctx.sessionFile, { force: true });
          if (ctx.progress.remoteId) return ctx.progress.remoteId; // the id is known: never a second session (C17d)
          if (renewed) throw new PublishJobError('rejected', [404, 'YouTube forgot the upload session twice']);
          renewed = true;
          uri = await openSession(ctx, red());
          writeSession(ctx.sessionFile, uri, total);
          known = 0; failures = 0; best = 0;
          continue;
        }
        if (step.offset > best) { best = step.offset; failures = 0; }
        if (step.offset > total) throw new PublishJobError('rejected', [308, 'YouTube reported more bytes than the file has']);
        known = step.offset;
        ctx.report({ stage: 'uploading', bytes: known, total, remoteId: ctx.progress.remoteId });
      }
    } finally { fs.closeSync(fd); }
  }

  // ---------------------------------------------------------------- thumbnail and read-back
  async function setThumbnail(ctx: YoutubeUploadCtx, id: string): Promise<{ thumbnail: 'set' | 'not_set' | 'failed' | 'none'; warning: PublishWarning | null }> {
    if (!ctx.thumbnail) return { thumbnail: 'none', warning: null };
    ctx.report({ stage: 'thumbnail' });
    let bytes: Buffer;
    try { bytes = fs.readFileSync(ctx.thumbnail.path); } catch { return { thumbnail: 'failed', warning: publishWarning('thumbnail_failed', { status: 0 }) }; }
    try {
      const r = await authed(ctx.signal, (bearer) => net.open(`${net.thumbnailsSet}?videoId=${encodeURIComponent(id)}`, { method: 'POST', signal: ctx.signal, body: bytes, headerTimeoutMs: CHUNK_ANSWER_MS, headers: { authorization: `Bearer ${bearer}`, 'content-type': ctx.thumbnail!.mimeType } }));
      drain(r);
      if (r.status === 200 || r.status === 201) return { thumbnail: 'set', warning: null };
      if (r.status === 403) return { thumbnail: 'not_set', warning: publishWarning('thumbnail_not_set', {}, ['youtube.thumbnail_verified']) };
      return { thumbnail: 'failed', warning: publishWarning('thumbnail_failed', { status: r.status }) };
    } catch (e) {
      if (e instanceof PublishJobError && e.key !== 'unreachable') throw e; // canceled, signed out
      if (e instanceof FetchRefusal && e.code === 'canceled') throw new PublishJobError('canceled');
      return { thumbnail: 'failed', warning: publishWarning('thumbnail_failed', { status: 0 }) };
    }
  }
  async function readBack(ctx: YoutubeUploadCtx, id: string): Promise<void> {
    ctx.report({ stage: 'verifying' });
    const url = `${net.videosList}?part=status,snippet&id=${encodeURIComponent(id)}`;
    for (let i = 0; i < PUBLISH_LIMITS.readBackTries; i++) {
      if (i > 0) await sleep(readBackDelayMs, ctx.signal);
      if (ctx.signal.aborted) throw new PublishJobError('canceled');
      try {
        const r = await authed(ctx.signal, (bearer) => net.open(url, { signal: ctx.signal, headers: { authorization: `Bearer ${bearer}` } }));
        if (r.status !== 200) { drain(r); continue; }
        const items = (await jsonOf(r))?.items;
        const v = Array.isArray(items) ? (items as Json[]).find((x) => x?.id === id) : undefined;
        const title = (v?.snippet as Json | undefined)?.title;
        const privacy = (v?.status as Json | undefined)?.privacyStatus;
        if (typeof title === 'string' && title.trim() === ctx.meta.title.trim() && privacy === ctx.meta.visibility) return;
      } catch (e) {
        if (e instanceof PublishJobError && (e.key === 'canceled' || e.key === 'signedOut' || e.key === 'notConnected')) throw e;
        if (e instanceof FetchRefusal && e.code === 'canceled') throw new PublishJobError('canceled');
      }
    }
    throw new PublishJobError('unverified', [id], { remoteId: id });
  }

  return {
    state() {
      return { clientSet: deps.keys.state('publish.youtube.client').keySet, signedInAt: deps.keys.state('publish.youtube.token').keyAddedAt };
    },
    setClient(body: YoutubeClientBody) {
      const before = client();
      deps.keys.write('publish.youtube.client', JSON.stringify({ clientId: body.clientId, clientSecret: body.clientSecret }));
      if (before && before.clientId !== body.clientId) { deps.keys.delete('publish.youtube.token'); access = null; } // the token belongs to the old client
    },
    deleteClient() {
      void closeListener();
      deps.keys.delete('publish.youtube.token'); deps.keys.delete('publish.youtube.client'); access = null;
    },
    async signIn(): Promise<SignInStart> {
      const c = client();
      if (!c) throw new PublishJobError('notConnected');
      await closeListener();
      const l = await openSignInListener({
        timeoutMs: PUBLISH_LIMITS.signInMs, nowMs: now(),
        authorize: (a) => authorizeUrl(net, { clientId: c.clientId, ...a }),
        exchange: async (a) => {
          const cur = client();
          if (!cur) throw new Error('the client was removed');
          const t = await exchangeCode(net, cur, a, now());
          deps.keys.write('publish.youtube.token', t.refreshToken);
          access = t.access;
        },
      });
      listener = l;
      void l.done.then(() => { if (listener === l) listener = null; });
      return { authorizeUrl: l.authorizeUrl, listensUntil: l.listensUntil };
    },
    signOut() {
      void closeListener();
      deps.keys.delete('publish.youtube.token'); access = null;
    },
    async upload(ctx) {
      const id = await uploadFile(ctx);
      const t = await setThumbnail(ctx, id);
      await readBack(ctx, id);
      return {
        destination: 'youtube', remoteId: id, url: `${net.watch}${encodeURIComponent(id)}`, visibility: ctx.meta.visibility,
        publishAt: ctx.meta.publishAt ?? null, thumbnail: t.thumbnail, warnings: t.warning ? [t.warning] : [],
      } satisfies Extract<PublishResult, { destination: 'youtube' }>;
    },
    async stop() { await closeListener(); },
  };
}
