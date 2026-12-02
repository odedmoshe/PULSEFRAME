/**
 * Browser sessions survive a server restart (whole-system audit 2026-12-02, round 2; ADR-0002 amendment): stored as the SHA-256 of
 * the token, never the token; the same cookie works after a restart on the same data folder; an expired, idle, signed-out, forged
 * or other-owner-key session does not; a backup holds no session rows; no log, event or job row carries the token.
 */
import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SESSION_IDLE_MS, SESSION_MAX_MS, SESSION_TABLE } from './auth.ts';
import { backupDataDir } from './backup.ts';
import { startServer, type RunningServer } from './index.ts';

const session = async (s: RunningServer) => {
  const r = await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } });
  expect(r.status).toBe(200);
  return r.headers.get('set-cookie')!.split(';')[0]!;
};
const asCookie = (s: RunningServer, cookie: string) => fetch(`${s.url}/api/v1/projects`, { headers: { cookie, origin: s.url, connection: 'close' } });

describe('browser sessions are durable', () => {
  it('the same cookie is accepted after a restart; stored only as a hash; forged, signed-out, expired, idle and other-key ones are refused; backups hold none', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sess-'));
    const bk = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sess-bk-'));
    try {
      let s = await startServer({ port: 0, dataDir: dir });
      const cookie = await session(s);
      const out = await session(s); // a second tab, signed out below
      const token = cookie.split('=')[1]!;
      expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
      expect((await asCookie(s, cookie)).status).toBe(200);
      // stored as a hash: the token itself is nowhere in the database
      const rows = s.store.db.prepare(`SELECT * FROM ${SESSION_TABLE}`).all() as any[];
      expect(rows.length).toBe(2);
      expect(JSON.stringify(rows)).not.toContain(token);
      // sign the second one out
      expect((await fetch(`${s.url}/api/v1/session`, { method: 'DELETE', headers: { cookie: out, origin: s.url, connection: 'close' } })).status).toBe(200);
      expect((await asCookie(s, out)).status).toBe(401);
      // a backup holds no session rows
      await backupDataDir(dir, bk);
      const b = new Database(path.join(bk, 'pulseframe.sqlite'), { readonly: true });
      try { expect((b.prepare(`SELECT COUNT(*) AS n FROM ${SESSION_TABLE}`).get() as { n: number }).n).toBe(0); } finally { b.close(); }
      await s.close();

      s = await startServer({ port: 0, dataDir: dir });
      try {
        expect((await asCookie(s, cookie)).status).toBe(200); // survives the restart (the port differs: the origin is the new one)
        expect((await fetch(`${s.url}/api/v1/session`, { headers: { cookie, origin: s.url, connection: 'close' } })).headers.get('set-cookie')).toBeNull(); // known: no key needed
        expect((await asCookie(s, out)).status).toBe(401); // signed out stays out
        expect((await asCookie(s, `pf_session=${'A'.repeat(32)}`)).status).toBe(401); // forged, the right shape
        expect((await asCookie(s, `pf_session=${token}x`)).status).toBe(401);
        // nothing in the server's other rows names the token
        const dump = JSON.stringify(s.store.db.prepare('SELECT * FROM jobs').all()) + JSON.stringify(s.store.db.prepare('SELECT * FROM outbox').all());
        expect(dump).not.toContain(token);
        // idle and absolute lifetimes
        const t0 = Date.now();
        s.auth.now = () => t0 + SESSION_IDLE_MS + 60_000;
        expect((await asCookie(s, cookie)).status).toBe(401);
        const fresh = await session(s);
        const end = t0 + SESSION_IDLE_MS + 60_000 + SESSION_MAX_MS; // the fresh one was issued at the clock above
        s.auth.now = () => end + 60_000;
        s.store.db.prepare(`UPDATE ${SESSION_TABLE} SET last_seen_at = ?`).run(end); // used a minute ago, but past its absolute end
        expect((await asCookie(s, fresh)).status).toBe(401);
        s.auth.now = Date.now;
      } finally { await s.close(); }

      // rotating the owner key (a new tokens.json owner) ends every session
      s = await startServer({ port: 0, dataDir: dir });
      const kept = await session(s);
      await s.close();
      const tf = path.join(dir, 'tokens.json');
      const t = JSON.parse(fs.readFileSync(tf, 'utf8'));
      fs.writeFileSync(tf, JSON.stringify({ ...t, owner: `pfk_${'r'.repeat(32)}` }));
      s = await startServer({ port: 0, dataDir: dir });
      try { expect((await asCookie(s, kept)).status).toBe(401); } finally { await s.close(); }
    } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(bk, { recursive: true, force: true }); }
  }, 120_000);
});
