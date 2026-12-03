/**
 * The loopback sign-in listener (wave 8 `publish`, W2; contract.ts header "Sign-in"; research C1 installed-apps: loopback redirect
 * on a random free port). A SEPARATE node:http server on 127.0.0.1 port 0 serving exactly GET /callback (everything else 404),
 * alive at most `timeoutMs` (PUBLISH_LIMITS.signInMs), closed after the first VALID callback (the right state, a code, and a
 * successful exchange). A wrong state, an `error` from Google, a missing code or a failed exchange answer the failure line and the
 * listener stays until a valid callback or the timeout. The page is static text in both languages, no script, CSP
 * `default-src 'none'`, `cache-control: no-store`, `referrer-policy: no-referrer` (the address carried a code). Nothing is logged.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { PUBLISH_EN, PUBLISH_HE } from '../../../../packages/i18n/src/publish.ts';
import { pkcePair, randomState, statesEqual } from './oauth.ts';

export const SIGN_IN_HOST = '127.0.0.1';
export const CALLBACK_PATH = '/callback';
export type SignInOutcome = 'connected' | 'timeout' | 'closed';
export interface SignInListener {
  authorizeUrl: string; listensUntil: string; port: number; redirectUri: string;
  /** settles when the listener has closed, with why */ done: Promise<SignInOutcome>;
  close(): Promise<void>;
}
export interface SignInOptions {
  timeoutMs: number; nowMs: number;
  /** builds the authorize URL for this redirect URI, PKCE challenge and state */ authorize(a: { redirectUri: string; challenge: string; state: string }): string;
  /** exchanges the code and stores the token; throws when it did not work (the message is never shown) */ exchange(a: { code: string; verifier: string; redirectUri: string }): Promise<void>;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** The callback page: the Hebrew line and the English one, nothing else. */
export function callbackPage(ok: boolean): string {
  const key = ok ? 'publish.connect.callbackDone' : 'publish.connect.callbackFailed';
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>PULSEFRAME Studio</title></head><body><p>${esc(PUBLISH_HE[key])}</p><p lang="en" dir="ltr">${esc(PUBLISH_EN[key])}</p></body></html>`;
}
const PAGE_HEADERS = { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'", 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' };

export async function openSignInListener(o: SignInOptions): Promise<SignInListener> {
  const { verifier, challenge } = pkcePair();
  const state = randomState();
  let exchanging = false;
  let finished = false;
  let settle!: (v: SignInOutcome) => void;
  const done = new Promise<SignInOutcome>((r) => { settle = r; });
  let redirectUri = '';
  const server = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method !== 'GET' || u.pathname !== CALLBACK_PATH) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end('not found'); return; }
    const page = (status: number, ok: boolean, after?: () => void) => { res.writeHead(status, PAGE_HEADERS); res.end(callbackPage(ok), after); };
    const got = u.searchParams.get('state') ?? '';
    const code = u.searchParams.get('code');
    if (finished || !statesEqual(state, got) || u.searchParams.has('error') || !code || exchanging) return page(400, false);
    exchanging = true;
    o.exchange({ code, verifier, redirectUri }).then(
      () => { finished = true; page(200, true, () => void finish('connected')); },
      () => { exchanging = false; page(502, false); },
    );
  });
  server.keepAliveTimeout = 1000;
  const finish = async (why: SignInOutcome) => {
    clearTimeout(timer);
    finished = true;
    await new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); });
    settle(why);
  };
  await new Promise<void>((r, j) => { server.once('error', j); server.listen(0, SIGN_IN_HOST, () => r()); });
  const port = (server.address() as AddressInfo).port;
  redirectUri = `http://${SIGN_IN_HOST}:${port}${CALLBACK_PATH}`;
  const timer = setTimeout(() => void finish('timeout'), o.timeoutMs);
  timer.unref?.();
  return {
    authorizeUrl: o.authorize({ redirectUri, challenge, state }),
    listensUntil: new Date(o.nowMs + o.timeoutMs).toISOString(),
    port, redirectUri, done,
    close: async () => { if (server.listening) await finish('closed'); else await done; },
  };
}
