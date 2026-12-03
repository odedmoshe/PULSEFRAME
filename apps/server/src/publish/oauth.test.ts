/**
 * oauth.ts: PKCE S256, state, the authorize URL and where requests may go. No network here except `double: youtube` (labelled).
 */
import { createHash } from 'node:crypto';
import { YOUTUBE } from '@pulseframe/providers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOUBLE_CLIENT, startYoutubeDouble, youtubeDoubleTest, type YoutubeDouble } from '../../../../packages/evals/src/doubles/publish/youtube.ts';
import { defaultAddressPolicy, FetchRefusal } from '../connectors/fetch.ts';
import { PublishJobError } from './contract.ts';
import { authorizeUrl, exchangeCode, pkcePair, randomState, refreshAccess, statesEqual, youtubeNet } from './oauth.ts';

describe('PKCE and state', () => {
  it('the verifier is 32 random bytes in base64url (43 chars) and the challenge is its SHA-256 in base64url', () => {
    const a = pkcePair(), b = pkcePair();
    expect(a.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.challenge).toBe(createHash('sha256').update(a.verifier).digest('base64url'));
    expect(a.verifier).not.toBe(b.verifier);
    expect(randomState()).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
  it('statesEqual: equal strings only; a different length is false without throwing', () => {
    const s = randomState();
    expect(statesEqual(s, s)).toBe(true);
    expect(statesEqual(s, `${s.slice(0, -1)}${s.endsWith('A') ? 'B' : 'A'}`)).toBe(false);
    expect(statesEqual(s, s.slice(1))).toBe(false);
    expect(statesEqual(s, '')).toBe(false);
  });
});

describe('the authorize URL and the hosts', () => {
  it('the descriptor endpoints and exactly the descriptor apiHosts by default (no request is made)', () => {
    const net = youtubeNet(undefined);
    expect(net.authorize).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(net.token).toBe('https://oauth2.googleapis.com/token');
    expect(net.uploadVideos).toBe(YOUTUBE.endpoints!.uploadVideos);
    expect(net.allowHosts).toEqual(YOUTUBE.apiHosts);
    const u = new URL(authorizeUrl(net, { clientId: 'cid.apps', redirectUri: 'http://127.0.0.1:5555/callback', challenge: 'ch', state: 'st' }));
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: 'cid.apps', redirect_uri: 'http://127.0.0.1:5555/callback', response_type: 'code', scope: 'https://www.googleapis.com/auth/youtube.upload',
      code_challenge: 'ch', code_challenge_method: 'S256', state: 'st', access_type: 'offline', prompt: 'consent',
    });
  });
  it('with injected bases ONLY their hosts are allowed: a base left out cannot reach Google (host_not_allowed before any connection)', async () => {
    const net = youtubeNet({ baseUrls: { token: 'http://127.0.0.9:1' } });
    expect(net.allowHosts).toEqual(['127.0.0.9']);
    expect(net.token).toBe('http://127.0.0.9:1/token');
    await expect(net.open(net.videosList)).rejects.toMatchObject({ code: 'host_not_allowed' });
    await expect(net.open(net.videosList)).rejects.toBeInstanceOf(FetchRefusal);
  });
});

describe('exchange and refresh against double: youtube', () => {
  let d: YoutubeDouble;
  beforeAll(async () => { d = await startYoutubeDouble(); });
  afterAll(async () => { await d.close(); });
  const net = () => youtubeNet(youtubeDoubleTest(d, defaultAddressPolicy));

  it('a code with the right verifier gives a refresh and an access token; the wrong verifier is refused', async () => {
    const { verifier, challenge } = pkcePair();
    const redirectUri = 'http://127.0.0.1:40000/callback';
    const a = await fetchCode(authorizeUrl(net(), { clientId: DOUBLE_CLIENT.clientId, redirectUri, challenge, state: 's' }));
    await expect(exchangeCode(net(), DOUBLE_CLIENT, { code: a, verifier: pkcePair().verifier, redirectUri }, 0)).rejects.toThrow(/400/);
    const b = await fetchCode(authorizeUrl(net(), { clientId: DOUBLE_CLIENT.clientId, redirectUri, challenge, state: 's' }));
    const t = await exchangeCode(net(), DOUBLE_CLIENT, { code: b, verifier, redirectUri }, 1000);
    expect(d.issued.refresh).toContain(t.refreshToken);
    expect(t.access.expiresAt).toBe(1000 + 3599_000);
    const r = await refreshAccess(net(), DOUBLE_CLIENT, t.refreshToken, 0);
    expect(d.issued.access).toContain(r.token);
    d.refuseRefresh = true;
    const e = await refreshAccess(net(), DOUBLE_CLIENT, t.refreshToken, 0).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(PublishJobError);
    expect((e as PublishJobError).code).toBe('destination_signed_out');
    d.refuseRefresh = false;
  });
});

/** The double's authorize answer → the code in its redirect (the browser's part, without a listener). */
async function fetchCode(url: string): Promise<string> {
  const http = await import('node:http');
  return new Promise((r, j) => http.get(url, { agent: false }, (res) => { res.resume(); const loc = new URL(String(res.headers.location)); r(loc.searchParams.get('code') ?? ''); }).on('error', j));
}
