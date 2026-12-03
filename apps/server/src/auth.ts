/**
 * Local-profile access control (SPEC §4, §26). Loopback-only does not mean unauthenticated:
 *  - Host header must be a loopback name (DNS-rebinding defence).
 *  - Browsers: an HttpOnly SameSite=Strict session cookie, issued only to allow-listed origins.
 *  - Agents/scripts: bearer tokens stored 0600 in the data dir. Scopes are enforced here, server-side.
 * Actor identity always comes from the credential, never from request bodies.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type { Config } from './config.ts';
import { ApiError } from './store.ts';
import { stampOpen, type ServerMode } from './autonomy.ts';

export type Scope = 'observe' | 'edit';
export type { Principal } from './governance.ts';
import type { Principal } from './governance.ts';
/** `owner` is the launch secret that lets a browser become the owner; `agent`/`observer` are the built-in bearer credentials. */
export interface Tokens { agent: string; observer: string; owner: string }

const COOKIE = 'pf_session';

/**
 * Browser sessions that survive a server restart (whole-system audit 2026-12-02, round 2; ADR-0002 amendment). A row holds the
 * SHA-256 of the cookie's random token (never the token), the actor and scopes it carries, a fingerprint of the owner key that
 * issued it (rotating the key in tokens.json ends every session), and its times. Lifetimes (before this the map lived until the
 * process ended, with no limit): idle SESSION_IDLE_MS, absolute SESSION_MAX_MS. The cookie itself stays a browser-session cookie.
 */
export const SESSION_IDLE_MS = 7 * 24 * 3600_000;
export const SESSION_MAX_MS = 30 * 24 * 3600_000;
/** How often a used session's last-seen time is written (not on every request). */
const SESSION_TOUCH_MS = 60_000;
export const SESSION_TABLE = 'browser_sessions';
export interface SessionRow { tokenHash: string; actor: string; scopes: Scope[]; keyFingerprint: string; createdAt: number; lastSeenAt: number; expiresAt: number }
export interface SessionStore {
  get(tokenHash: string): SessionRow | null;
  put(row: SessionRow): void;
  touch(tokenHash: string, at: number): void;
  delete(tokenHash: string): void;
  /** remove expired, idle and other-key rows; returns how many */
  sweep(now: number, keyFingerprint: string): number;
}
/** Tests that build Auth by hand: the rows in memory (as before). */
export class MemorySessionStore implements SessionStore {
  private rows = new Map<string, SessionRow>();
  get(h: string) { return this.rows.get(h) ?? null; }
  put(r: SessionRow) { this.rows.set(r.tokenHash, r); }
  touch(h: string, at: number) { const r = this.rows.get(h); if (r) r.lastSeenAt = at; }
  delete(h: string) { this.rows.delete(h); }
  sweep(now: number, fp: string) { let n = 0; for (const [h, r] of this.rows) if (!sessionUsable(r, now, fp)) { this.rows.delete(h); n++; } return n; }
}
/** The server's store: a table of the project database (pulseframe.sqlite); a backup drops its rows (backup.ts). */
export class SqliteSessionStore implements SessionStore {
  constructor(private db: Database.Database) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${SESSION_TABLE} (token_hash TEXT PRIMARY KEY, actor TEXT NOT NULL, scopes TEXT NOT NULL, key_fingerprint TEXT NOT NULL, created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`);
  }
  get(h: string): SessionRow | null {
    const r = this.db.prepare(`SELECT * FROM ${SESSION_TABLE} WHERE token_hash = ?`).get(h) as any;
    return r ? { tokenHash: r.token_hash, actor: r.actor, scopes: JSON.parse(r.scopes), keyFingerprint: r.key_fingerprint, createdAt: r.created_at, lastSeenAt: r.last_seen_at, expiresAt: r.expires_at } : null;
  }
  put(r: SessionRow) { this.db.prepare(`INSERT OR REPLACE INTO ${SESSION_TABLE} (token_hash, actor, scopes, key_fingerprint, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?,?)`).run(r.tokenHash, r.actor, JSON.stringify(r.scopes), r.keyFingerprint, r.createdAt, r.lastSeenAt, r.expiresAt); }
  touch(h: string, at: number) { this.db.prepare(`UPDATE ${SESSION_TABLE} SET last_seen_at = ? WHERE token_hash = ?`).run(at, h); }
  delete(h: string) { this.db.prepare(`DELETE FROM ${SESSION_TABLE} WHERE token_hash = ?`).run(h); }
  sweep(now: number, fp: string) { return this.db.prepare(`DELETE FROM ${SESSION_TABLE} WHERE expires_at <= ? OR last_seen_at <= ? OR key_fingerprint != ?`).run(now, now - SESSION_IDLE_MS, fp).changes; }
}
const sessionUsable = (r: SessionRow, now: number, fp: string) => now < r.expiresAt && now - r.lastSeenAt < SESSION_IDLE_MS && r.keyFingerprint === fp;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** The shape of a token this server issues (24 random bytes, base64url); anything else is not looked up. */
const SESSION_TOKEN = /^[A-Za-z0-9_-]{32}$/;

export class Auth {
  readonly tokens: Tokens;
  private sessions: SessionStore = new MemorySessionStore();
  /** Named agent grants (governance.ts). Checked before the bootstrap tokens. */
  resolveGrant: ((token: string) => Principal | null) | null = null;
  /** The server mode, read on every authentication (autonomy.ts AutonomySettings), so a switch reaches the very next request. */
  serverMode: () => ServerMode;
  /** Clock for the rate limiter (replaceable in tests). */
  now: () => number = Date.now;
  private buckets = new Map<string, { tokens: number; at: number }>();
  private allowedHosts: Set<string>;
  private allowedOrigins: Set<string>;

  constructor(private cfg: Config) {
    const file = path.join(cfg.dataDir, 'tokens.json');
    const stored: Partial<Tokens> = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    this.tokens = { agent: stored.agent ?? `pfa_${randomBytes(24).toString('base64url')}`, observer: stored.observer ?? `pfo_${randomBytes(24).toString('base64url')}`, owner: stored.owner ?? `pfk_${randomBytes(24).toString('base64url')}` };
    if (!stored.agent || !stored.observer || !stored.owner) fs.writeFileSync(file, JSON.stringify(this.tokens, null, 2), { mode: 0o600 });
    this.serverMode = () => cfg.mode;
    this.allowedHosts = new Set();
    this.allowedOrigins = new Set();
    this.bindPort(cfg.port);
  }

  /** (Re)derive the Host and Origin allowlists for the port the listener really bound (cfg.port 0 asks for any free port). */
  bindPort(port: number) {
    const hosts = ['127.0.0.1', 'localhost', '[::1]'].map((h) => `${h}:${port}`);
    this.allowedHosts = new Set([...hosts, ...this.cfg.extraOrigins.map((o) => new URL(o).host)]);
    this.allowedOrigins = new Set([...hosts.map((h) => `http://${h}`), ...this.cfg.extraOrigins]);
  }

  private same(a: string, b: string) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
  }
  checkHost(req: Request) {
    const host = req.headers.get('host') ?? '';
    if (!this.allowedHosts.has(host)) throw new ApiError(403, 'forbidden_host', 'Host header is not an allowed loopback name');
  }
  originAllowed(req: Request): boolean {
    const origin = req.headers.get('origin');
    return origin === null ? req.headers.get('sec-fetch-site') !== 'cross-site' : this.allowedOrigins.has(origin);
  }
  /** The owner session already carried by this request, if any. */
  sessionOf(req: Request): Principal | null {
    return this.originAllowed(req) ? this.sessionFromCookie(req) : null;
  }
  /** Use a durable session store (index.ts: the project database) and drop rows that can no longer be used. */
  useSessionStore(store: SessionStore): void { this.sessions = store; store.sweep(this.now(), this.keyFingerprint()); }
  private keyFingerprint(): string { return sha256(`owner-key:${this.tokens.owner}`).slice(0, 32); }
  private cookieToken(req: Request): string | null {
    return new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.get('cookie') ?? '')?.[1] ?? null;
  }
  /** The principal of this request's session cookie, or null (unknown, malformed, expired, idle, or issued under another owner key). */
  private sessionFromCookie(req: Request): Principal | null {
    const sid = this.cookieToken(req);
    if (!sid || !SESSION_TOKEN.test(sid)) return null;
    const h = sha256(sid), now = this.now(), fp = this.keyFingerprint();
    const row = this.sessions.get(h);
    if (!row) return null;
    if (!sessionUsable(row, now, fp)) { this.sessions.delete(h); return null; }
    if (now - row.lastSeenAt >= SESSION_TOUCH_MS) this.sessions.touch(h, now);
    return { actor: row.actor, kind: 'user', scopes: row.scopes };
  }
  /** Sign this browser out: its row goes (the cookie is cleared by the caller). */
  endSession(req: Request): void { const sid = this.cookieToken(req); if (sid && SESSION_TOKEN.test(sid)) this.sessions.delete(sha256(sid)); }
  /** The header that clears the cookie. */
  clearCookie(): string { return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${this.cfg.secureCookie ? '; Secure' : ''}`; }
  /**
   * Issue the owner's browser session. An allowed origin is NOT proof of being the owner's browser (any local program can send
   * that header), so the caller must also present the launch secret from the link the server prints at start-up.
   * Agents are given bearer tokens or grants, never this secret, so they cannot promote themselves to owner over HTTP.
   */
  issueSession(req: Request): string {
    if (!this.originAllowed(req)) throw new ApiError(403, 'forbidden_origin', 'origin not allowed');
    const key = req.headers.get('x-pf-owner-key') ?? '';
    if (!key || !this.same(key, this.tokens.owner)) throw new ApiError(401, 'owner_key_required', 'opening the editor as the owner needs the link the server printed when it started', {}, 'Open the "Editor (owner)" link from the server start-up output; it carries a one-machine secret key.');
    const sid = randomBytes(24).toString('base64url');
    const now = this.now(), fp = this.keyFingerprint();
    this.sessions.sweep(now, fp);
    this.sessions.put({ tokenHash: sha256(sid), actor: 'user:local', scopes: ['observe', 'edit'], keyFingerprint: fp, createdAt: now, lastSeenAt: now, expiresAt: now + SESSION_MAX_MS });
    return `${COOKIE}=${sid}; HttpOnly; SameSite=Strict; Path=/${this.cfg.secureCookie ? '; Secure' : ''}`;
  }
  /**
   * Per-credential request budget for agents: a token bucket holding ten seconds' worth of requests, refilled continuously.
   * It stops a runaway agent loop from starving the editor; it is not an abuse defence for a public service.
   */
  private throttle(p: Principal): Principal {
    // a grant's own budget, when the owner set one, replaces the server-wide setting for that credential
    const perMinute = p.grant?.requestsPerMinute ?? this.cfg.agentRequestsPerMinute;
    if (!perMinute || p.kind !== 'agent') return p;
    const key = p.grant?.id ?? p.actor;
    const capacity = Math.max(1, perMinute / 6), perMs = perMinute / 60_000, now = this.now();
    const b = this.buckets.get(key) ?? { tokens: capacity, at: now };
    b.tokens = Math.min(capacity, b.tokens + (now - b.at) * perMs);
    b.at = now;
    this.buckets.set(key, b);
    if (b.tokens < 1) {
      const retryAfterSeconds = Math.ceil((1 - b.tokens) / perMs / 1000);
      throw new ApiError(429, 'rate_limited', `this credential is limited to ${perMinute} requests per minute`, { limitPerMinute: perMinute, retryAfterSeconds }, `Wait ${retryAfterSeconds} s and continue; batch edits into one transaction where possible.`);
    }
    b.tokens -= 1;
    return p;
  }
  authenticate(req: Request): Principal {
    const header = req.headers.get('authorization');
    if (header?.startsWith('Bearer ')) {
      const token = header.slice(7);
      // the one stamp (autonomy.ts): in open mode an editing agent credential acts as the owner's own window at policy gates
      const granted = this.resolveGrant?.(token);
      if (granted) return this.throttle(stampOpen(granted, this.serverMode()));
      if (this.same(token, this.tokens.agent)) return this.throttle(stampOpen({ actor: 'agent:local', kind: 'agent', scopes: ['observe', 'edit'] }, this.serverMode()));
      if (this.same(token, this.tokens.observer)) return this.throttle({ actor: 'agent:observer', kind: 'agent', scopes: ['observe'] });
      throw new ApiError(401, 'invalid_token', 'bearer token not recognised');
    }
    const session = this.sessionFromCookie(req);
    if (session) {
      // Cookie credentials are ambient, so they are only honoured for allow-listed origins (CSRF defence).
      if (!this.originAllowed(req)) throw new ApiError(403, 'forbidden_origin', 'origin not allowed');
      return session;
    }
    throw new ApiError(401, 'unauthenticated', 'authentication required', {}, 'Send Authorization: Bearer <token> (see tokens.json in the data directory).');
  }
  require(p: Principal, scope: Scope) {
    if (!p.scopes.includes(scope)) throw new ApiError(403, 'insufficient_scope', `this credential lacks the "${scope}" scope`, { required: scope, granted: p.scopes });
  }
}
