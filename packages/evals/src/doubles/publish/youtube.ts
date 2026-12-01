/**
 * LABELLED TEST DOUBLE `double: youtube` (wave 8 `publish`, W2): a stand-in for Google's OAuth endpoints and the YouTube Data API
 * calls the publish adapter makes, for unit tests and proof:publish ONLY. It is NOT YouTube and claims nothing about how the real
 * service answers: its wire shapes follow .artifacts/wave8/sources-research.md C1 (read 2026-11-26) and the brief, and every one
 * of them is a laptop check against the real service. Every answer carries `x-double: youtube`. No real Google host is contacted,
 * no account exists, and the client, codes and tokens below are labelled stand-ins, not credentials.
 *
 * One node:http server on DOUBLE_HOST (127.0.0.9, a loopback address of its own), port 0, serving Google's paths, so the adapter
 * reaches it through PublishDeps.test.baseUrls = { authorize, token, upload, api } all set to `url` (youtubeDoubleTest below) and
 * the injected address policy (doublePolicy: exactly the double's address is "public"; 127.0.0.1, ::1 and this machine's own
 * addresses keep the default refusal). Paths:
 *   GET  /o/oauth2/v2/auth                 → 302 to redirect_uri with code + state (or error=…)
 *   POST /token                            → authorization_code (+ PKCE S256 check) / refresh_token (switch: refuse)
 *   POST /upload/youtube/v3/videos?uploadType=resumable&part=snippet,status → 200 + Location of a session (switch: 403 quotaExceeded)
 *   PUT  <session>                         → 308 + Range / 200|201 with the video JSON; `bytes * /LEN` asks where it stands
 *                                            (switch: cut the connection once after keeping half of a chunk; forget sessions)
 *   POST /upload/youtube/v3/thumbnails/set?videoId=… → 200 / 403 / 500 (switch)
 *   GET  /youtube/v3/videos?part=status,snippet&id=… → echo / another title / another privacy / no item (switch)
 * Counters: sessions opened, PUTs, status queries, token exchanges and refreshes, thumbnails, and the sha256 of each video's bytes.
 */
import { createHash, randomBytes } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DOUBLE_HOST, doublePolicy, type PolicyLike } from '../sources/doubles.ts';

export { DOUBLE_HOST, doublePolicy };
export const YOUTUBE_DOUBLE_LABEL = 'double: youtube';
/** A labelled stand-in client (not a Google client). */
export const DOUBLE_CLIENT = { clientId: 'double-client-0001.apps.example.invalid', clientSecret: 'double-secret-7c1e5a90' } as const;

export interface DoubleVideo { id: string; snippet: { title: string; description?: string; tags?: string[] }; status: Record<string, unknown>; bytes: number; sha256: string }
export interface DoubleSeen { method: string; path: string; query: Record<string, string>; headers: Record<string, string | string[] | undefined>; bodyBytes: number; body: string }
interface Session { id: string; total: number; contentType: string; meta: Record<string, unknown>; chunks: Buffer[]; received: number; videoId: string | null }

export interface YoutubeDoubleSwitches {
  /** the authorize page answers this OAuth error instead of a code (e.g. 'access_denied') */ authorizeError: string | null;
  /** refresh_token grants answer 400 invalid_grant */ refuseRefresh: boolean;
  /** videos.insert answers 403 with this reason ('quotaExceeded', 'uploadLimitExceeded') */ quotaReason: string | null;
  /** videos.insert answers this status and reason (another refusal) */ rejectInsert: { status: number; reason: string } | null;
  /** the next chunk PUT keeps half of its bytes, then the connection is destroyed without an answer (resets itself) */ cutOnce: boolean;
  /** every session answers 404 (YouTube forgot it) */ forgetSessions: boolean;
  /** the status of the final answer */ finalStatus: 200 | 201;
  thumbnail: 'ok' | 'forbidden' | 'error';
  readBack: 'echo' | 'otherTitle' | 'otherPrivacy' | 'missing';
}
export interface YoutubeDouble extends YoutubeDoubleSwitches {
  label: string; url: string; host: string; port: number;
  seen: DoubleSeen[];
  counts: { sessions: number; puts: number; statusQueries: number; exchanges: number; refreshes: number; thumbnails: number; lists: number; inserts: number };
  videos: Map<string, DoubleVideo>;
  /** the metadata JSON of every insert, in order */ inserts: Record<string, unknown>[];
  /** sha256 of each thumbnail received, in order */ thumbnailSha256: string[];
  /** every access token and refresh token handed out (a test greps for them) */ issued: { access: string[]; refresh: string[] };
  /** the client the token endpoint accepts */ client: { clientId: string; clientSecret: string };
  /** makes every access token handed out so far answer 401 (the adapter must refresh once and repeat) */ expireAccess(): void;
  close(): Promise<void>;
}

const b64urlSha = (s: string) => createHash('sha256').update(s).digest('base64url');
const json = (res: ServerResponse, status: number, v: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=UTF-8', ...headers }); res.end(JSON.stringify(v)); };
const gErr = (res: ServerResponse, status: number, reason: string, message: string) => json(res, status, { error: { code: status, message, errors: [{ message, domain: 'youtube.double', reason }] } });
const readAll = async (req: IncomingMessage): Promise<Buffer> => { const c: Buffer[] = []; for await (const x of req) c.push(x as Buffer); return Buffer.concat(c); };

export async function startYoutubeDouble(host = DOUBLE_HOST): Promise<YoutubeDouble> {
  const sw: YoutubeDoubleSwitches = { authorizeError: null, refuseRefresh: false, quotaReason: null, rejectInsert: null, cutOnce: false, forgetSessions: false, finalStatus: 200, thumbnail: 'ok', readBack: 'echo' };
  const counts = { sessions: 0, puts: 0, statusQueries: 0, exchanges: 0, refreshes: 0, thumbnails: 0, lists: 0, inserts: 0 };
  const seen: DoubleSeen[] = [];
  const videos = new Map<string, DoubleVideo>();
  const sessions = new Map<string, Session>();
  const codes = new Map<string, { challenge: string; redirectUri: string; clientId: string }>();
  const access = new Set<string>();
  const refresh = new Set<string>();
  const inserts: Record<string, unknown>[] = [];
  const thumbnailSha256: string[] = [];
  const issued = { access: [] as string[], refresh: [] as string[] };
  const client = { ...DOUBLE_CLIENT };
  let base = '';
  const tok = (p: string) => `${p}-double-${randomBytes(12).toString('hex')}`;
  const newAccess = () => { const t = tok('ya29'); access.add(t); issued.access.push(t); return t; };
  const authed = (req: IncomingMessage) => { const m = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? '')); return !!m && access.has(m[1]!); };
  const finalVideo = (s: Session): DoubleVideo => {
    if (!s.videoId) {
      const bytes = Buffer.concat(s.chunks);
      const id = `dbl${randomBytes(4).toString('hex')}`;
      const snippet = (s.meta.snippet ?? {}) as DoubleVideo['snippet'];
      const status = { ...(s.meta.status as Record<string, unknown> ?? {}), uploadStatus: 'uploaded' };
      videos.set(id, { id, snippet, status, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
      s.videoId = id; s.chunks = [];
    }
    return videos.get(s.videoId)!;
  };
  const videoJson = (v: DoubleVideo) => ({ kind: 'youtube#video', id: v.id, snippet: v.snippet, status: v.status });

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url ?? '/', 'http://double');
    const query = Object.fromEntries(u.searchParams);
    const body = await readAll(req);
    const isText = !(req.method === 'PUT' || u.pathname.endsWith('/thumbnails/set'));
    seen.push({ method: req.method ?? 'GET', path: u.pathname, query, headers: req.headers, bodyBytes: body.length, body: isText ? body.toString('utf8').slice(0, 20_000) : '' });
    res.setHeader('x-double', 'youtube');
    try {
      // ------------------------------------------------ OAuth
      if (req.method === 'GET' && u.pathname === '/o/oauth2/v2/auth') {
        const redirect = query.redirect_uri ?? '';
        if (!/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(redirect) || query.client_id !== client.clientId || query.response_type !== 'code' || query.code_challenge_method !== 'S256' || !query.code_challenge || !query.state) return gErr(res, 400, 'invalid_request', 'double: the authorize request is not the expected shape');
        const to = new URL(redirect);
        if (sw.authorizeError) to.searchParams.set('error', sw.authorizeError);
        else { const code = tok('code'); codes.set(code, { challenge: query.code_challenge, redirectUri: redirect, clientId: query.client_id }); to.searchParams.set('code', code); }
        to.searchParams.set('state', query.state);
        res.writeHead(302, { location: to.href, 'content-type': 'text/plain' }); return void res.end();
      }
      if (req.method === 'POST' && u.pathname === '/token') {
        const f = new URLSearchParams(body.toString('utf8'));
        if (f.get('client_id') !== client.clientId || f.get('client_secret') !== client.clientSecret) return json(res, 401, { error: 'invalid_client', error_description: 'double: unknown client' });
        if (f.get('grant_type') === 'authorization_code') {
          counts.exchanges++;
          const c = codes.get(f.get('code') ?? '');
          codes.delete(f.get('code') ?? '');
          if (!c || c.redirectUri !== f.get('redirect_uri') || b64urlSha(f.get('code_verifier') ?? '') !== c.challenge) return json(res, 400, { error: 'invalid_grant', error_description: 'double: code, redirect or verifier do not match' });
          const r = tok('1//refresh'); refresh.add(r); issued.refresh.push(r);
          return json(res, 200, { access_token: newAccess(), expires_in: 3599, refresh_token: r, scope: 'https://www.googleapis.com/auth/youtube.upload', token_type: 'Bearer' });
        }
        if (f.get('grant_type') === 'refresh_token') {
          counts.refreshes++;
          if (sw.refuseRefresh || !refresh.has(f.get('refresh_token') ?? '')) return json(res, 400, { error: 'invalid_grant', error_description: 'double: Token has been expired or revoked.' });
          return json(res, 200, { access_token: newAccess(), expires_in: 3599, scope: 'https://www.googleapis.com/auth/youtube.upload', token_type: 'Bearer' });
        }
        return json(res, 400, { error: 'unsupported_grant_type' });
      }
      // ------------------------------------------------ resumable upload
      if (u.pathname === '/upload/youtube/v3/videos') {
        if (req.method === 'POST' && query.uploadType === 'resumable') {
          if (!authed(req)) return gErr(res, 401, 'authError', 'double: invalid credentials');
          counts.inserts++;
          if (sw.quotaReason) return gErr(res, 403, sw.quotaReason, 'double: quota');
          if (sw.rejectInsert) return gErr(res, sw.rejectInsert.status, sw.rejectInsert.reason, `double: ${sw.rejectInsert.reason}`);
          const total = Number(req.headers['x-upload-content-length']);
          if (!Number.isSafeInteger(total) || total <= 0 || query.part !== 'snippet,status') return gErr(res, 400, 'badRequest', 'double: missing X-Upload-Content-Length or part');
          let meta: Record<string, unknown>;
          try { meta = JSON.parse(body.toString('utf8')) as Record<string, unknown>; } catch { return gErr(res, 400, 'parseError', 'double: the metadata is not JSON'); }
          inserts.push(meta);
          const id = randomBytes(10).toString('hex');
          sessions.set(id, { id, total, contentType: String(req.headers['x-upload-content-type'] ?? ''), meta, chunks: [], received: 0, videoId: null });
          counts.sessions++;
          res.writeHead(200, { location: `${base}/upload/youtube/v3/videos?uploadType=resumable&upload_id=${id}`, 'content-length': '0' }); return void res.end();
        }
        if (req.method === 'PUT' && query.upload_id) {
          const s = sessions.get(query.upload_id);
          if (!s || sw.forgetSessions) return gErr(res, 404, 'notFound', 'double: no such upload session');
          const cr = String(req.headers['content-range'] ?? '');
          const range = () => (s.received > 0 ? { range: `bytes=0-${s.received - 1}` } : {});
          const ask = /^bytes \*\/(\d+)$/.exec(cr);
          if (ask) {
            counts.statusQueries++;
            if (s.videoId || s.received === s.total) { const v = finalVideo(s); return json(res, sw.finalStatus, videoJson(v)); }
            res.writeHead(308, { ...range(), 'content-length': '0' }); return void res.end();
          }
          const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(cr);
          counts.puts++;
          if (!m || Number(m[3]) !== s.total || Number(m[2]) - Number(m[1]) + 1 !== body.length) return gErr(res, 400, 'badContentRange', 'double: Content-Range does not match the body');
          if (Number(m[1]) !== s.received) { res.writeHead(308, { ...range(), 'content-length': '0' }); return void res.end(); }
          if (sw.cutOnce) {
            sw.cutOnce = false;
            const keep = Math.floor(body.length / 2);
            s.chunks.push(body.subarray(0, keep)); s.received += keep;
            return void res.socket?.destroy();
          }
          s.chunks.push(body); s.received += body.length;
          if (s.received === s.total) return json(res, sw.finalStatus, videoJson(finalVideo(s)));
          res.writeHead(308, { ...range(), 'content-length': '0' }); return void res.end();
        }
      }
      // ------------------------------------------------ thumbnails.set and videos.list
      if (req.method === 'POST' && u.pathname === '/upload/youtube/v3/thumbnails/set') {
        if (!authed(req)) return gErr(res, 401, 'authError', 'double: invalid credentials');
        counts.thumbnails++;
        thumbnailSha256.push(createHash('sha256').update(body).digest('hex'));
        if (!videos.has(query.videoId ?? '')) return gErr(res, 404, 'videoNotFound', 'double: no such video');
        if (sw.thumbnail === 'forbidden') return gErr(res, 403, 'forbidden', 'double: The authenticated user doesn\'t have permissions to upload and set custom video thumbnails.');
        if (sw.thumbnail === 'error') return gErr(res, 500, 'backendError', 'double: backend error');
        return json(res, 200, { kind: 'youtube#thumbnailSetResponse', items: [{ default: { url: `${base}/thumb/${query.videoId}.jpg` } }] });
      }
      if (req.method === 'GET' && u.pathname === '/youtube/v3/videos') {
        if (!authed(req)) return gErr(res, 401, 'authError', 'double: invalid credentials');
        counts.lists++;
        const v = videos.get(query.id ?? '');
        if (!v || sw.readBack === 'missing') return json(res, 200, { kind: 'youtube#videoListResponse', items: [] });
        const snippet = sw.readBack === 'otherTitle' ? { ...v.snippet, title: `${v.snippet.title} (another)` } : v.snippet;
        const status = sw.readBack === 'otherPrivacy' ? { ...v.status, privacyStatus: v.status.privacyStatus === 'public' ? 'private' : 'public' } : v.status;
        return json(res, 200, { kind: 'youtube#videoListResponse', items: [{ kind: 'youtube#video', id: v.id, snippet, status }] });
      }
      gErr(res, 404, 'notFound', 'double: no such path');
    } catch (e) { if (!res.headersSent) gErr(res, 500, 'backendError', String(e)); else res.destroy(); }
  });
  server.keepAliveTimeout = 100;
  await new Promise<void>((r, j) => { server.once('error', j); server.listen(0, host, () => r()); });
  const port = (server.address() as AddressInfo).port;
  base = `http://${host}:${port}`;
  const d = {
    label: YOUTUBE_DOUBLE_LABEL, url: base, host, port, seen, counts, videos, inserts, thumbnailSha256, issued, client,
    expireAccess: () => access.clear(),
    close: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }),
  };
  for (const k of Object.keys(sw) as (keyof YoutubeDoubleSwitches)[]) Object.defineProperty(d, k, { enumerable: true, get: () => sw[k], set: (v) => { (sw as unknown as Record<string, unknown>)[k] = v; } });
  return d as YoutubeDouble;
}

/** The PublishDeps.test of a run against this double (LABELLED; tests and the proof only): every base on the double, its policy. */
export function youtubeDoubleTest(d: Pick<YoutubeDouble, 'url' | 'host'>, fallback: PolicyLike): { addressPolicy: PolicyLike & { label: string }; baseUrls: { authorize: string; token: string; upload: string; api: string } } {
  return { addressPolicy: doublePolicy(fallback, [d.host], []), baseUrls: { authorize: d.url, token: d.url, upload: d.url, api: d.url } };
}

/**
 * Plays the owner's browser (tests and the proof): GET the authorize URL at the double, then follow its 302 to the loopback
 * callback. Plain node:http on purpose (a browser, not the adapter's safe fetch). Returns the callback page's answer.
 */
export async function followAuthorize(authorizeUrl: string): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string; callbackUrl: string | null }> {
  const get = (url: string) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((r, j) => {
    http.get(url, { agent: false }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => r({ status: res.statusCode ?? 0, headers: res.headers, body: b })); }).on('error', j);
  });
  const a = await get(authorizeUrl);
  if (a.status !== 302 || typeof a.headers.location !== 'string') return { ...a, callbackUrl: null };
  return { ...(await get(a.headers.location)), callbackUrl: a.headers.location };
}
