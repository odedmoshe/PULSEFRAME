/** POST /projects without a size or frame rate marks the project formatPending (journey audit 2026-12-02, round 2); with one, it does not. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { startServer } from './index.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

describe('a new project without a format choice', () => {
  it('is marked formatPending; one made with a size or a frame rate is not', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-newfmt-')); dirs.push(dir);
    const s = await startServer({ port: 0, dataDir: dir });
    try {
      const post = async (body: unknown) => (await (await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { authorization: `Bearer ${s.auth.tokens.agent}`, 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body) })).json()) as { project: { settings: Record<string, unknown> } };
      expect((await post({ name: 'a' })).project.settings.formatPending).toBe(true);
      expect((await post({ name: 'b', width: 1920, height: 1080 })).project.settings.formatPending).toBeUndefined();
      expect((await post({ name: 'c', frameRate: { num: 25, den: 1 } })).project.settings.formatPending).toBeUndefined();
    } finally { await s.close(); }
  });
});
