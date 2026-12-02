/**
 * Guard of «יצירה» (wave 8 generate, integration 2026-12-02): no test, proof or audit may reach a real generate service. Static, because
 * the production path (index.ts) uses the real Gemini adapter and the real transport, and a test that gives either the catalog's API
 * host sends a real request (it happened once at integration: W1's "not-built transport" test, written before W2's transport existed,
 * sent one request to the catalog host when the two branches met; it now uses a loopback host the address floor refuses).
 *
 * - `createGenerateTransport(` (the real network edge) appears in test/proof files only on the reviewed list below, each with its reason;
 * - a test/proof file that boots the server (`startServer(`) and stores a generate key (or PUTs a generate credential) passes the labelled
 *   `generateTest` seam, so its requests go to a stand-in or the labelled double;
 * - `createGeminiAdapter()` with no base URL is only built, never sent, outside the production path (providers gemini.test.ts builds bodies).
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const REAL_TRANSPORT_REVIEWED: Record<string, string> = {
  'apps/server/src/generate/transport.test.ts': 'against the labelled double on port 0, or refused before connecting (host outside apiHosts)',
  'apps/server/src/generate/runtime.test.ts': 'one case, with a descriptor whose only API host is 127.0.0.1 (refused by the address floor before any socket)',
  'apps/server/src/generate/noNetwork.test.ts': 'this guard names it',
};
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const isTestish = (rel: string) => /\.test\.tsx?$/.test(rel) || /packages\/evals\/src\//.test(rel);
const files = ['apps', 'packages'].flatMap((d) => walk(path.join(ROOT, d))).map((p) => ({ rel: path.relative(ROOT, p).split(path.sep).join('/'), p })).filter((f) => isTestish(f.rel));

describe('no test, proof or audit reaches a real generate service', () => {
  it('the real transport is used only where reviewed', () => {
    const users = files.filter((f) => fs.readFileSync(f.p, 'utf8').includes('createGenerateTransport(')).map((f) => f.rel);
    expect(users.filter((r) => !(r in REAL_TRANSPORT_REVIEWED))).toEqual([]);
  });
  it('a booted server that holds a generate key goes through the labelled generateTest seam', () => {
    const bad = files.filter((f) => {
      const s = fs.readFileSync(f.p, 'utf8');
      return s.includes('startServer(') && /generate\.gemini'|\/generate\/gemini\/credentials/.test(s) && !s.includes('generateTest');
    }).map((f) => f.rel);
    expect(bad).toEqual([]);
  });
});
