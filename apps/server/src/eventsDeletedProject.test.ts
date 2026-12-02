/**
 * An event stream left open on a project that is then deleted (the editor of that project still open in another tab) must not
 * break the server's own work: the stream's derivative listener used to read the deleted project on EVERY derivative event of
 * ANY project and throw 404 inside the emitter, so the derivative queue's write (derive.ts write → events.emit) threw for every
 * other project too (whole-system audit 2026-12-02, server robustness).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { startServer } from './index.ts';

describe('event stream of a deleted project', () => {
  it('a derivative event of another project does not throw while a stream of a deleted project is open', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-sse-gone-'));
    const s = await startServer({ port: 0, dataDir: dir });
    try {
      const cookie = (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]!;
      const owner = (p: string, init: RequestInit = {}) => fetch(`${s.url}/api/v1${p}`, { ...init, headers: { cookie, origin: s.url, connection: 'close', 'content-type': 'application/json', ...(init.headers as Record<string, string> | undefined) } });
      const pid = ((await (await owner('/projects', { method: 'POST', body: JSON.stringify({ name: 'goes away' }) })).json()) as any).project.id;
      const stream = await owner(`/projects/${pid}/events`);
      expect(stream.status).toBe(200);
      const reader = stream.body!.getReader();
      await reader.read(); // hello: the listeners are registered
      expect((await owner(`/projects/${pid}/delete`, { method: 'POST', body: JSON.stringify({ confirmName: 'goes away' }) })).status).toBe(200);
      expect(() => s.store.events.emit('derivative', { assetHash: `sha256:${'a'.repeat(64)}`, kind: 'proxy', status: 'ready' })).not.toThrow();
      await reader.cancel().catch(() => {});
    } finally {
      await s.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});
