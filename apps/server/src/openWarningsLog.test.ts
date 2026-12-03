import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openWarning } from './autonomy-mode.ts';
import { startServer } from './index.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };

describe('GET /api/v1/open-warnings: what open mode did instead of refusing', () => {
  it('lists the warnings recorded on jobs, newest first, with who and when, to the owner only', async () => {
    const s = await startServer({ port: 0, dataDir: tmp('pf-ow-'), mode: 'open', modeFromEnv: true, libraryDir: null, backupDir: null });
    try {
      const agent = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
      const owner = { origin: s.url, connection: 'close', cookie: (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]! };
      const pid = ((await (await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...agent, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'p' }) })).json()) as any).project.id as string;
      const first = s.store.createJob(pid, 'capability', 'agent:builtin', { capabilityId: 'comfyui.x', openWarnings: [openWarning('host_not_listed', { host: 'github.com' })] });
      await new Promise((r) => setTimeout(r, 15));
      s.store.createJob(pid, 'speech_model_download', 'user:local', { admittedOpen: true });
      await new Promise((r) => setTimeout(r, 15));
      const last = s.store.createJob(pid, 'capability', 'agent:builtin', { capabilityId: 'comfyui.y' });
      s.store.updateJob(last.id, { status: 'succeeded', output: { openWarnings: [openWarning('licence_unknown', { model: 'm' }), openWarning('licence_unknown', { model: 'm' })] } });
      expect((await fetch(`${s.url}/api/v1/open-warnings`)).status).toBe(401);
      const j: any = await (await fetch(`${s.url}/api/v1/open-warnings`, { headers: owner })).json();
      expect(j.mode).toBe('open');
      expect(j.entries.map((e: any) => [e.jobId, e.warning.code])).toEqual([[last.id, 'licence_unknown'], [first.id, 'host_not_listed']]); // newest first; the repeated warning once; the job without warnings absent
      expect(j.entries[1]).toMatchObject({ actor: 'agent:builtin', capabilityId: 'comfyui.x', projectId: pid, warning: { host: 'github.com' } });
      expect(typeof j.entries[1].warning.he).toBe('string');
      expect(typeof j.entries[1].at).toBe('string');
      expect(Array.isArray(j.standing)).toBe(true);
    } finally { await s.close(); }
  });
});
