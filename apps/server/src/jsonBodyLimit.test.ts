/**
 * JSON bodies are bounded before they are read whole (whole-system audit 2026-12-02, round 2): 413 request_too_large over
 * MAX_JSON_BODY_BYTES under /api/v1 and /mcp, by Content-Length and for a chunked body alike; a body of another type (a media
 * upload) is not touched by this limit; the refusal has Hebrew and English words in the editor's catalogue.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { en, he } from '../../../packages/i18n/src/index.ts';
import { startServer } from './index.ts';
import { isJsonType, MAX_JSON_BODY_BYTES } from './http.ts';

const big = () => `{"name":"${'x'.repeat(MAX_JSON_BODY_BYTES + 10)}"}`;
const chunked = (text: string) => new ReadableStream<Uint8Array>({
  start(c) { const b = new TextEncoder().encode(text); for (let i = 0; i < b.length; i += 1 << 20) c.enqueue(b.subarray(i, i + (1 << 20))); c.close(); },
});

describe('JSON body limit', () => {
  it('recognises JSON types only', () => {
    for (const t of ['application/json', 'application/json; charset=utf-8', 'Application/JSON', 'application/merge-patch+json']) expect(isJsonType(t)).toBe(true);
    for (const t of [undefined, '', 'application/octet-stream', 'video/mp4', 'text/plain', 'application/jsonx', 'application/x-tar']) expect(isJsonType(t)).toBe(false);
  });
  it('refuses an oversize JSON body with 413 request_too_large (Content-Length and chunked), REST and MCP; other types pass to the route', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-jsonlimit-'));
    const s = await startServer({ port: 0, dataDir: dir });
    try {
      const h = { authorization: `Bearer ${s.auth.tokens.agent}` };
      const r1 = await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: big() });
      expect(r1.status).toBe(413);
      const e1 = (await r1.json()) as any;
      expect(e1.error.code).toBe('request_too_large');
      expect(e1.error.hint).toMatch(/smaller requests/);
      const r2 = await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: chunked(big()), duplex: 'half' } as RequestInit);
      expect(r2.status).toBe(413);
      const r3 = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: big() });
      expect(r3.status).toBe(413);
      // a JSON body under the limit is read as before; a non-JSON body is not this limit's business (the route answers)
      expect((await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'fits' }) })).status).toBe(201);
      const r4 = await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...h, 'content-type': 'application/octet-stream' }, body: big() });
      expect(r4.status).not.toBe(413);
    } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }, 120_000);
  it('the editor has words for it in Hebrew and English', () => {
    expect((he as Record<string, string>)['error.code.request_too_large']).toMatch(/גדולה מדי/);
    expect((en as Record<string, string>)['error.code.request_too_large']).toMatch(/too large/);
  });
});
