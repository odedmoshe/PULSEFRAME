/**
 * SSE `?since=` (whole-system audit 2026-12-02, round 2): a value that is not a whole number of zero or more (abc, -1, 1.5, '')
 * is treated as absent (the current revision: nothing replayed), as the editor always sends a number (apps/web/src/api.ts events).
 * Before, it became NaN or a negative number: -1 replayed the whole history, NaN let duplicates through.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { startServer } from './index.ts';
import { sinceOf } from './http.ts';

describe('event stream since', () => {
  it('sinceOf takes the first whole number of zero or more, else the current revision', () => {
    expect(sinceOf('3', undefined, 9)).toBe(3);
    expect(sinceOf('0', undefined, 9)).toBe(0);
    for (const bad of ['abc', '-1', '1.5', '', ' ', '1e3', 'Infinity', '99999999999999999999']) expect(sinceOf(bad, undefined, 9)).toBe(9);
    expect(sinceOf(undefined, '4', 9)).toBe(4);
    expect(sinceOf('x', '4', 9)).toBe(4);
    expect(sinceOf(undefined, undefined, 9)).toBe(9);
  });
  it('?since=-1 replays nothing (as absent), ?since=0 replays the history', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-since-'));
    const s = await startServer({ port: 0, dataDir: dir });
    try {
      const h = { authorization: `Bearer ${s.auth.tokens.agent}` };
      const pid = ((await (await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'since' }) })).json()) as any).project.id;
      for (let i = 0; i < 2; i++) await fetch(`${s.url}/api/v1/projects/${pid}/transactions`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ ops: [{ op: 'add_marker', args: { time: { value: String(i), timescale: 30 }, label: `m${i}` } }] }) });
      const read = async (q: string) => {
        const ac = new AbortController();
        const r = await fetch(`${s.url}/api/v1/projects/${pid}/events?since=${q}`, { headers: h, signal: ac.signal });
        const reader = r.body!.getReader();
        let text = '';
        const until = Date.now() + 1500;
        while (Date.now() < until) {
          const chunk = await Promise.race([reader.read(), new Promise<{ done: true; value: undefined }>((res) => setTimeout(() => res({ done: true, value: undefined }), 300))]);
          if (chunk.value) text += new TextDecoder().decode(chunk.value);
          if (chunk.done && !chunk.value) break;
        }
        ac.abort();
        return (text.match(/event: revision/g) ?? []).length;
      };
      expect(await read('0')).toBeGreaterThanOrEqual(2);
      expect(await read('-1')).toBe(0);
      expect(await read('abc')).toBe(0);
    } finally { await s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  }, 60_000);
});
