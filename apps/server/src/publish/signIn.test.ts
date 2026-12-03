/**
 * The loopback sign-in (signIn.ts through the adapter) against the LABELLED `double: youtube` on 127.0.0.9 port 0 (never Google).
 * Rows named after publish-proof.ts / publishContracts.test.ts P1.
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PUBLISH_EN, PUBLISH_HE } from '../../../../packages/i18n/src/publish.ts';
import { DOUBLE_CLIENT, followAuthorize, startYoutubeDouble, youtubeDoubleTest, type YoutubeDouble } from '../../../../packages/evals/src/doubles/publish/youtube.ts';
import { defaultAddressPolicy } from '../connectors/fetch.ts';
import { ConnectorKeyStore } from '../connectors/keys.ts';
import type { PublishDeps, YoutubeAdapter } from './contract.ts';
import { openSignInListener } from './signIn.ts';
import { createYoutubeAdapter } from './youtube.ts';

const get = (url: string, method = 'GET') => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((r, j) => {
  const req = http.request(url, { method, agent: false }, (res) => { let b = ''; res.setEncoding('utf8'); res.on('data', (c) => { b += c; }); res.on('end', () => r({ status: res.statusCode ?? 0, headers: res.headers, body: b })); });
  req.on('error', j); req.end();
});
const refused = (port: number) => new Promise<boolean>((r) => { const s = http.get({ host: '127.0.0.1', port, path: '/callback', agent: false }, (res) => { res.resume(); r(false); }); s.on('error', () => r(true)); });
const walk = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

let d: YoutubeDouble;
let dataDir: string;
let keys: ConnectorKeyStore;
let yt: YoutubeAdapter;
const logs: unknown[][] = [];
beforeAll(async () => { d = await startYoutubeDouble(); });
afterAll(async () => { await d.close(); });
beforeEach(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-signin-'));
  keys = new ConnectorKeyStore(dataDir);
  yt = createYoutubeAdapter({ keys, test: youtubeDoubleTest(d, defaultAddressPolicy) } as unknown as PublishDeps);
  for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, m).mockImplementation((...a: unknown[]) => { logs.push(a); });
});
afterEach(async () => { await yt.stop(); vi.restoreAllMocks(); fs.rmSync(dataDir, { recursive: true, force: true }); d.authorizeError = null; });

describe('P1 sign-in through the loopback listener (double: youtube)', () => {
  it('P1: start → 127.0.0.1 port 0, GET /callback only; a wrong state is refused and the listener stays; the right state stores the token 0600; then the listener is closed', async () => {
    yt.setClient(DOUBLE_CLIENT);
    const start = await yt.signIn();
    expect(Object.keys(start).sort()).toEqual(['authorizeUrl', 'listensUntil']);
    const a = new URL(start.authorizeUrl);
    expect(`${a.protocol}//${a.host}`).toBe(d.url);
    const redirect = new URL(a.searchParams.get('redirect_uri')!);
    expect(redirect.hostname).toBe('127.0.0.1');
    expect(redirect.pathname).toBe('/callback');
    const port = Number(redirect.port);
    expect(port).toBeGreaterThan(0);
    // other paths and methods: 404
    expect((await get(`http://127.0.0.1:${port}/`)).status).toBe(404);
    expect((await get(`http://127.0.0.1:${port}/callback?state=x&code=y`, 'POST')).status).toBe(404);
    // a wrong state (same length and another length): the failure line, nothing stored, still listening
    const state = a.searchParams.get('state')!;
    const flipped = `${state.slice(0, -1)}${state.endsWith('A') ? 'B' : 'A'}`;
    for (const s of [flipped, 'short']) {
      const bad = await get(`http://127.0.0.1:${port}/callback?state=${encodeURIComponent(s)}&code=whatever`);
      expect(bad.status).toBe(400);
      expect(bad.body).toContain(PUBLISH_HE['publish.connect.callbackFailed']);
    }
    expect(keys.state('publish.youtube.token').keySet).toBe(false);
    expect(d.counts.exchanges).toBe(0);
    // the owner's browser: the double's authorize page redirects to the callback with code + state
    const page = await followAuthorize(start.authorizeUrl);
    expect(page.status).toBe(200);
    expect(page.body).toContain(PUBLISH_HE['publish.connect.callbackDone']);
    expect(page.body).toContain(PUBLISH_EN['publish.connect.callbackDone']);
    expect(page.body).not.toMatch(/<script/i);
    expect(page.headers['content-security-policy']).toBe("default-src 'none'");
    expect(page.headers['cache-control']).toBe('no-store');
    expect(page.headers['content-type']).toMatch(/^text\/html/);
    // the refresh token: only in its 0600 key file
    const file = path.join(dataDir, 'connectors', 'keys', 'publish.youtube.token.key');
    expect(fs.readFileSync(file, 'utf8')).toBe(d.issued.refresh.at(-1));
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    expect(yt.state().signedInAt).not.toBeNull();
    expect(JSON.stringify(yt.state())).not.toContain(d.issued.refresh.at(-1)!);
    for (const f of walk(dataDir)) if (f !== file) expect(fs.readFileSync(f, 'utf8')).not.toContain(d.issued.refresh.at(-1)!);
    // closed after the first valid callback
    await vi.waitFor(async () => expect(await refused(port)).toBe(true));
    expect(logs).toEqual([]);
  });

  it('P1: Google\'s error answer is the failure line and the listener stays; a second signIn() closes the first', async () => {
    yt.setClient(DOUBLE_CLIENT);
    d.authorizeError = 'access_denied';
    const first = await yt.signIn();
    const p1 = Number(new URL(new URL(first.authorizeUrl).searchParams.get('redirect_uri')!).port);
    const page = await followAuthorize(first.authorizeUrl);
    expect(page.status).toBe(400);
    expect(page.body).toContain(PUBLISH_EN['publish.connect.callbackFailed']);
    expect(await refused(p1)).toBe(false);
    const second = await yt.signIn();
    expect(await refused(p1)).toBe(true);
    d.authorizeError = null;
    expect((await followAuthorize(second.authorizeUrl)).status).toBe(200);
    expect(keys.state('publish.youtube.token').keySet).toBe(true);
  });

  it('P1: without a stored client, sign-in is not started (destination_not_connected)', async () => {
    await expect(yt.signIn()).rejects.toMatchObject({ code: 'destination_not_connected' });
  });

  it('P1: the listener closes itself at its time limit; signOut forgets the token; deleteClient forgets both', async () => {
    const l = await openSignInListener({ timeoutMs: 50, nowMs: 0, authorize: () => 'http://x.invalid/', exchange: async () => {} });
    expect(l.listensUntil).toBe(new Date(50).toISOString());
    expect(await l.done).toBe('timeout');
    expect(await refused(l.port)).toBe(true);
    yt.setClient(DOUBLE_CLIENT);
    await followAuthorize((await yt.signIn()).authorizeUrl);
    yt.signOut();
    expect(yt.state()).toEqual({ clientSet: true, signedInAt: null });
    await followAuthorize((await yt.signIn()).authorizeUrl);
    yt.deleteClient();
    expect(yt.state()).toEqual({ clientSet: false, signedInAt: null });
  });

  it('P1: a callback whose exchange fails says so and keeps listening; a new client id forgets the old token', async () => {
    let fail = true;
    const l = await openSignInListener({ timeoutMs: 60_000, nowMs: 0, authorize: (a) => `http://x.invalid/?state=${a.state}`, exchange: async () => { if (fail) throw new Error('no'); } });
    const state = new URL(l.authorizeUrl).searchParams.get('state')!;
    expect((await get(`${l.redirectUri}?state=${state}&code=c1`)).status).toBe(502);
    expect(await refused(l.port)).toBe(false);
    fail = false;
    expect((await get(`${l.redirectUri}?state=${state}&code=c2`)).status).toBe(200);
    expect(await l.done).toBe('connected');
    yt.setClient(DOUBLE_CLIENT);
    await followAuthorize((await yt.signIn()).authorizeUrl);
    yt.setClient(DOUBLE_CLIENT);
    expect(yt.state().signedInAt).not.toBeNull();
    yt.setClient({ clientId: 'another-client.apps.example.invalid', clientSecret: 'another-secret' });
    expect(yt.state().signedInAt).toBeNull();
  });
});
