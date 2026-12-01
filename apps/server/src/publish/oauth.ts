/**
 * Google OAuth for the owner's own Desktop-app client (wave 8 `publish`, W2; contract.ts header; providers YOUTUBE.auth).
 * PKCE S256, `state`, the authorize URL, the code exchange and the refresh — every request through connectors/fetch.ts safeOpen
 * bound to the descriptor's apiHosts (or, in tests and the proof only, the hosts of PublishDeps.test.baseUrls: `double: youtube`).
 *
 * WIRE FACTS: the endpoints, the scope, `response_type=code`, the loopback redirect and PKCE come from
 * .artifacts/wave8/sources-research.md C1 (installed-apps page, read 2026-11-26). The form fields of the token requests
 * (`grant_type=authorization_code` with code, code_verifier, redirect_uri, client_id, client_secret; `grant_type=refresh_token`)
 * and the answer's `access_token` / `expires_in` / `refresh_token` are the standard OAuth 2.0 form (RFC 6749, RFC 7636) that page
 * describes but the research table does not quote field by field: NEVER tried against Google here (laptop check).
 *
 * Secrets: the refresh token goes to the key store only (`publish.youtube.token`, 0600); access tokens live in memory only;
 * nothing here logs. A refused refresh is PublishJobError('signedOut').
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { YOUTUBE } from '@pulseframe/providers';
import { FetchRefusal, readCapped, safeOpen, type SafeOpenOptions, type SafeResponse } from '../connectors/fetch.ts';
import type { AddressPolicy } from '../sources/contract.ts';
import { PublishJobError, type PublishDeps } from './contract.ts';

export const USER_AGENT = 'PULSEFRAME-Studio';
/** The biggest JSON answer read from Google (a token, a video resource, a list of one). */
export const JSON_CAP = 1024 * 1024;

const b64url = (b: Buffer): string => b.toString('base64url');
/** PKCE (RFC 7636) S256: a verifier of 32 random bytes in base64url (43 characters) and its SHA-256 challenge. */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) };
}
/** 32 random bytes, base64url. */
export const randomState = (): string => b64url(randomBytes(32));
/** Constant-time comparison (lengths first: timingSafeEqual needs equal lengths). */
export function statesEqual(expected: string, got: string): boolean {
  const a = Buffer.from(expected, 'utf8'), b = Buffer.from(got, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/** Where every request goes: the descriptor's endpoints, or the double's base (origin swapped, path kept) in tests. */
export interface YoutubeNet {
  authorize: string; token: string; uploadVideos: string; thumbnailsSet: string; videosList: string; watch: string;
  allowHosts: readonly string[];
  policy: AddressPolicy | undefined;
  open(url: string, o?: Omit<SafeOpenOptions, 'userAgent' | 'policy' | 'allowHosts'>): Promise<SafeResponse>;
}
const swapOrigin = (url: string, base: string | undefined): string => (base ? `${base.replace(/\/+$/, '')}${new URL(url).pathname}` : url);
const hostOf = (u: string): string => new URL(u).hostname.replace(/^\[|\]$/g, '').toLowerCase();
export function youtubeNet(test: PublishDeps['test']): YoutubeNet {
  const auth = YOUTUBE.auth;
  if (auth.kind !== 'oauth-loopback-pkce' || !YOUTUBE.endpoints) throw new Error('the YouTube descriptor has no OAuth row');
  const b = test?.baseUrls ?? {};
  const e = YOUTUBE.endpoints;
  const net = {
    authorize: swapOrigin(auth.authorizeUrl, b.authorize),
    token: swapOrigin(auth.tokenUrl, b.token),
    uploadVideos: swapOrigin(e.uploadVideos, b.upload),
    thumbnailsSet: swapOrigin(e.thumbnailsSet, b.upload),
    videosList: swapOrigin(e.videosList, b.api),
    watch: e.watch,
  };
  // the exact hosts: the descriptor's, or (tests) ONLY the hosts the injected bases name — a base left out then fails
  // host_not_allowed instead of reaching Google
  const injected = Object.values(b).filter((x): x is string => typeof x === 'string').map(hostOf);
  const allowHosts = injected.length ? [...new Set(injected)] : [...YOUTUBE.apiHosts];
  const policy = test?.addressPolicy;
  return {
    ...net, allowHosts, policy,
    open: (url, o = {}) => safeOpen(url, { ...o, userAgent: USER_AGENT, allowHosts, redirect: 'manual', ...(policy ? { policy } : {}) }),
  };
}

export function authorizeUrl(net: YoutubeNet, a: { clientId: string; redirectUri: string; challenge: string; state: string }): string {
  const auth = YOUTUBE.auth as Extract<typeof YOUTUBE.auth, { kind: 'oauth-loopback-pkce' }>;
  const p = new URLSearchParams({
    client_id: a.clientId, redirect_uri: a.redirectUri, response_type: 'code', scope: auth.scopes.join(' '),
    code_challenge: a.challenge, code_challenge_method: 'S256', state: a.state, access_type: 'offline', prompt: 'consent',
  });
  return `${net.authorize}?${p}`;
}

export interface OauthClient { clientId: string; clientSecret: string }
export interface AccessToken { token: string; expiresAt: number }

async function jsonOf(r: SafeResponse): Promise<Record<string, unknown> | null> {
  try { const v = JSON.parse((await readCapped(r.body, JSON_CAP)).toString('utf8')) as unknown; return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null; } catch { return null; }
}
async function postForm(net: YoutubeNet, form: Record<string, string>, signal?: AbortSignal): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const r = await net.open(net.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(), ...(signal ? { signal } : {}) });
  return { status: r.status, body: await jsonOf(r) };
}
const accessOf = (b: Record<string, unknown> | null, nowMs: number): AccessToken | null => {
  const token = typeof b?.access_token === 'string' && b.access_token ? b.access_token : null;
  if (!token) return null;
  const s = typeof b?.expires_in === 'number' && Number.isFinite(b.expires_in) && b.expires_in > 0 ? b.expires_in : 3600;
  return { token, expiresAt: nowMs + s * 1000 };
};

/** The code from the loopback callback → refresh + access token. Throws an Error whose message holds no secret. */
export async function exchangeCode(net: YoutubeNet, client: OauthClient, a: { code: string; verifier: string; redirectUri: string }, nowMs: number): Promise<{ refreshToken: string; access: AccessToken }> {
  const r = await postForm(net, { grant_type: 'authorization_code', code: a.code, code_verifier: a.verifier, redirect_uri: a.redirectUri, client_id: client.clientId, client_secret: client.clientSecret });
  const access = accessOf(r.body, nowMs);
  const refreshToken = typeof r.body?.refresh_token === 'string' && r.body.refresh_token ? r.body.refresh_token : null;
  if (r.status !== 200 || !access || !refreshToken) throw new Error(`the token exchange answered ${r.status}${refreshToken || r.status !== 200 ? '' : ' without a refresh token'}`);
  return { refreshToken, access };
}

/** A new access token from the stored refresh token. 400/401 (a refused or revoked grant) → signedOut; no answer → unreachable. */
export async function refreshAccess(net: YoutubeNet, client: OauthClient, refreshToken: string, nowMs: number, signal?: AbortSignal): Promise<AccessToken> {
  let r: { status: number; body: Record<string, unknown> | null };
  try { r = await postForm(net, { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.clientId, client_secret: client.clientSecret }, signal); } catch (e) {
    if (e instanceof FetchRefusal && e.code === 'canceled') throw new PublishJobError('canceled');
    throw new PublishJobError('unreachable');
  }
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new PublishJobError('signedOut', [], { status: r.status });
  const access = accessOf(r.body, nowMs);
  if (r.status !== 200 || !access) throw new PublishJobError('unreachable', [], { status: r.status });
  return access;
}
