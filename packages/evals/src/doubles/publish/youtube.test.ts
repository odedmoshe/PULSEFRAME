/**
 * The LABELLED `double: youtube` itself: its label and header, its address policy (only the double's own address is let through;
 * 127.0.0.1, ::1 and the cloud metadata address keep the default refusal), the PKCE check of its token endpoint and its
 * resumable session bookkeeping. It is a stand-in; nothing here says how Google answers.
 */
import { createHash } from 'node:crypto';
import http from 'node:http';
import { defaultAddressPolicy } from '@pulseframe/server/connectors/fetch.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOUBLE_CLIENT, DOUBLE_HOST, startYoutubeDouble, youtubeDoubleTest, YOUTUBE_DOUBLE_LABEL, type YoutubeDouble } from './youtube.ts';

const req = (url: string, o: { method?: string; headers?: Record<string, string>; body?: string | Buffer } = {}) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((r, j) => {
  const q = http.request(url, { method: o.method ?? 'GET', headers: o.headers, agent: false }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => r({ status: res.statusCode ?? 0, headers: res.headers, body: b })); });
  q.on('error', j); if (o.body !== undefined) q.write(o.body); q.end();
});

let d: YoutubeDouble;
beforeAll(async () => { d = await startYoutubeDouble(); });
afterAll(async () => { await d.close(); });

describe('double: youtube', () => {
  it('is labelled, listens on its own loopback address on a port the system chose, and answers x-double: youtube', async () => {
    expect(d.label).toBe(YOUTUBE_DOUBLE_LABEL);
    expect(d.host).toBe(DOUBLE_HOST);
    expect(d.port).toBeGreaterThan(0);
    const r = await req(`${d.url}/nowhere`);
    expect(r.status).toBe(404);
    expect(r.headers['x-double']).toBe('youtube');
  });

  it('its policy lets through only the double\'s address; loopback, ::1 and 169.254.169.254 stay refused', () => {
    const t = youtubeDoubleTest(d, defaultAddressPolicy);
    expect(t.addressPolicy.label).toMatch(/^double: /);
    expect(t.addressPolicy.classify(DOUBLE_HOST, 4)).toBe('public');
    for (const [a, f] of [['127.0.0.1', 4], ['::1', 6], ['169.254.169.254', 4]] as const) expect(t.addressPolicy.classify(a, f)).toBe('refuse');
    expect(Object.values(t.baseUrls).every((u) => u === d.url)).toBe(true);
  });

  it('authorize → code; the token endpoint checks the verifier against the challenge and hands a code out once', async () => {
    const verifier = 'v'.repeat(43);
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const p = new URLSearchParams({ client_id: DOUBLE_CLIENT.clientId, redirect_uri: 'http://127.0.0.1:1234/callback', response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', state: 'st' });
    const a = await req(`${d.url}/o/oauth2/v2/auth?${p}`);
    expect(a.status).toBe(302);
    const loc = new URL(String(a.headers.location));
    expect(loc.searchParams.get('state')).toBe('st');
    const form = (v: string) => new URLSearchParams({ grant_type: 'authorization_code', code: loc.searchParams.get('code')!, code_verifier: v, redirect_uri: 'http://127.0.0.1:1234/callback', client_id: DOUBLE_CLIENT.clientId, client_secret: DOUBLE_CLIENT.clientSecret }).toString();
    const ok = await req(`${d.url}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(verifier) });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toMatchObject({ token_type: 'Bearer', expires_in: 3599 });
    const again = await req(`${d.url}/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(verifier) });
    expect(again.status).toBe(400);
  });

  it('a resumable session: 308 with Range after each chunk, bytes */LEN answers where it stands, the last chunk answers the video with the bytes\' sha256', async () => {
    d.refuseRefresh = false;
    const verifier = 'w'.repeat(43);
    const p = new URLSearchParams({ client_id: DOUBLE_CLIENT.clientId, redirect_uri: 'http://127.0.0.1:1/callback', response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 's' });
    const code = new URL(String((await req(`${d.url}/o/oauth2/v2/auth?${p}`)).headers.location)).searchParams.get('code')!;
    const tok = JSON.parse((await req(`${d.url}/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: 'http://127.0.0.1:1/callback', client_id: DOUBLE_CLIENT.clientId, client_secret: DOUBLE_CLIENT.clientSecret }).toString() })).body) as { access_token: string };
    const auth = { authorization: `Bearer ${tok.access_token}` };
    const bytes = Buffer.from('0123456789');
    const s = await req(`${d.url}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, { method: 'POST', headers: { ...auth, 'x-upload-content-length': '10', 'x-upload-content-type': 'video/mp4' }, body: JSON.stringify({ snippet: { title: 't' }, status: { privacyStatus: 'private' } }) });
    expect(s.status).toBe(200);
    const uri = String(s.headers.location);
    expect((await req(uri, { method: 'PUT', headers: { 'content-range': 'bytes */10' }, body: '' })).headers.range).toBeUndefined();
    const r1 = await req(uri, { method: 'PUT', headers: { 'content-range': 'bytes 0-3/10' }, body: bytes.subarray(0, 4) });
    expect([r1.status, r1.headers.range]).toEqual([308, 'bytes=0-3']);
    const r2 = await req(uri, { method: 'PUT', headers: { 'content-range': 'bytes 4-9/10' }, body: bytes.subarray(4) });
    expect(r2.status).toBe(200);
    const v = JSON.parse(r2.body) as { id: string };
    expect(d.videos.get(v.id)!.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    expect((await req(uri, { method: 'PUT', headers: { 'content-range': 'bytes */10' }, body: '' })).status).toBe(200);
    expect((await req(`${d.url}/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status`, { method: 'POST', body: '{}' })).status).toBe(401);
  });
});
