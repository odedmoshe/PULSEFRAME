/**
 * Recent jobs and starting them again (whole-system audit 2026-12-02, follow-up round, P1): GET /api/v1/jobs lists rows a creator
 * can see after a restart, and POST /jobs/:jobId/retry starts again only the types jobsRecent.ts AGAIN allows, through each type's
 * own start function. No network: the model-download retry is checked up to the start function, which is a LABELLED STAND-IN here.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_UPSCALE } from '@pulseframe/providers';
import { Capabilities } from './capabilities.ts';
import { loadConfig } from './config.ts';
import { INTERRUPTED_ERROR, sweepUnrecoveredJobs } from './jobRecovery.ts';
import { AGAIN, recentJobs } from './jobsRecent.ts';
import { startServer } from './index.ts';
import { ApiError, Store } from './store.ts';

const dirs: string[] = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
afterEach(() => { vi.restoreAllMocks(); });
const tmp = (p: string) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), p)); dirs.push(d); return d; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function server() {
  const dataDir = tmp('pf-jobs-');
  const s = await startServer({ port: 0, dataDir, libraryDir: null, backupDir: null });
  const agent = { authorization: `Bearer ${s.auth.tokens.agent}`, connection: 'close' };
  const owner = { origin: s.url, connection: 'close', cookie: (await fetch(`${s.url}/api/v1/session`, { headers: { origin: s.url, 'x-pf-owner-key': s.auth.tokens.owner, connection: 'close' } })).headers.get('set-cookie')!.split(';')[0]! };
  const mk = async (name: string) => ((await (await fetch(`${s.url}/api/v1/projects`, { method: 'POST', headers: { ...owner, 'content-type': 'application/json' }, body: JSON.stringify({ name }) })).json()) as any).project.id as string;
  return { s, dataDir, agent, owner, mk };
}

describe('GET /api/v1/jobs: recent jobs in the owner\'s window', () => {
  it('lists newest first, bounded, per project or for the installation, with the error in words and no input, output or absolute path', async () => {
    const { s, dataDir, agent, owner, mk } = await server();
    try {
      const a = await mk('סרטון א'), b = await mk('b');
      const dl = s.store.createJob(a, 'model-download', 'user:local', { capabilityId: IMAGE_UPSCALE.id, approvedBytes: 10, models: [{ path: 'x', source: 'https://example.invalid/secret?token=abc' }] });
      await wait(15);
      const gen = s.store.createJob(a, 'generate.run', 'user:local', { prompt: 'p', providerRequestId: 'req_secret' });
      await wait(15);
      s.store.createJob(b, 'export', 'user:local', { revision: 0 });
      // a restart: nothing resumes model downloads; generate.run is ended by hand here as its own recovery would (never sent again)
      sweepUnrecoveredJobs(s.store);
      s.store.updateJob(gen.id, { status: 'failed', error: { code: 'submission_unknown', message: 'unknown', retryable: true } });
      // a row written before the scrubber existed: raw text with this machine's data folder
      s.store.db.prepare('UPDATE jobs SET error = ? WHERE id = ?').run(JSON.stringify({ ...INTERRUPTED_ERROR, message: `left ${path.join(dataDir, 'tmp', 'x.part')}` }), dl.id);

      expect((await fetch(`${s.url}/api/v1/jobs`)).status).toBe(401);
      const refused = await fetch(`${s.url}/api/v1/jobs`, { headers: agent });
      expect(refused.status).toBe(403);
      expect(((await refused.json()) as any).error.code).toBe('owner_required');

      const all: any = await (await fetch(`${s.url}/api/v1/jobs`, { headers: owner })).json();
      expect(all.jobs.map((j: any) => j.id)).toEqual([gen.id, ...all.jobs.slice(1).map((j: any) => j.id)]);
      expect(all.jobs).toHaveLength(3);
      const text = JSON.stringify(all);
      expect(text).not.toContain(dataDir);
      expect(text).not.toContain('req_secret');
      expect(text).not.toContain('token=abc');
      const d = all.jobs.find((j: any) => j.id === dl.id);
      expect(d).toMatchObject({ type: 'model-download', status: 'failed', projectId: a, projectName: 'סרטון א', again: true, retriedBy: null, error: { code: 'interrupted', retryable: true, he: INTERRUPTED_ERROR.he, en: INTERRUPTED_ERROR.en } });
      expect(d.error.message).toContain('<data>');
      expect(d).not.toHaveProperty('input');
      expect(d).not.toHaveProperty('output');
      expect(all.jobs.find((j: any) => j.id === gen.id)).toMatchObject({ again: false, error: { code: 'submission_unknown' } });

      const onlyB: any = await (await fetch(`${s.url}/api/v1/jobs?projectId=${b}`, { headers: owner })).json();
      expect(onlyB.jobs.map((j: any) => j.projectId)).toEqual([b]);
      const one: any = await (await fetch(`${s.url}/api/v1/jobs?limit=1`, { headers: owner })).json();
      expect(one.jobs).toHaveLength(1);
      expect((await fetch(`${s.url}/api/v1/jobs?limit=0`, { headers: owner })).status).toBe(400);
      expect((await fetch(`${s.url}/api/v1/jobs?limit=5000`, { headers: owner })).status).toBe(400);
    } finally { await s.close(); }
  });
});

describe('POST /api/v1/jobs/:jobId/retry beyond exports and imports', () => {
  it('starts an interrupted model download again through Capabilities.startDownload with the bytes missing now; refuses generate.run with words', async () => {
    const { s, owner, agent, mk } = await server();
    try {
      const pid = await mk('p');
      // LABELLED STAND-IN: the download itself would reach a model host; the start function records what it was asked and opens a row
      const calls: unknown[][] = [];
      vi.spyOn(Capabilities.prototype, 'startDownload').mockImplementation(async function (this: any, projectId: string, capabilityId: string, confirmBytes: number, by: any, extra?: any) {
        calls.push([projectId, capabilityId, confirmBytes, typeof by === 'string' ? by : by.actor, extra]);
        return this.store.createJob(projectId, 'model-download', 'user:local', { capabilityId, approvedBytes: confirmBytes, standIn: true, ...extra });
      });
      const bytes = IMAGE_UPSCALE.models.reduce((n, m) => n + (m.bytes ?? 0), 0);
      const old = s.store.createJob(pid, 'model-download', 'user:local', { capabilityId: IMAGE_UPSCALE.id, approvedBytes: bytes });
      sweepUnrecoveredJobs(s.store);
      const r = await fetch(`${s.url}/api/v1/jobs/${old.id}/retry`, { method: 'POST', headers: owner });
      expect(r.status).toBe(202);
      const out: any = await r.json();
      expect(out.retryOf).toBe(old.id);
      expect(calls).toEqual([[pid, IMAGE_UPSCALE.id, bytes, expect.stringMatching(/^user:/), { retryOf: old.id }]]);
      const listed: any = await (await fetch(`${s.url}/api/v1/jobs?projectId=${pid}`, { headers: owner })).json();
      expect(listed.jobs.find((j: any) => j.id === old.id)).toMatchObject({ again: false, retriedBy: out.jobId });
      // started again once: a second press answers with the job that already retried it, starting nothing new
      const again: any = await (await fetch(`${s.url}/api/v1/jobs/${old.id}/retry`, { method: 'POST', headers: owner })).json();
      expect(again).toMatchObject({ jobId: out.jobId, retryOf: old.id, already: true });
      expect(calls).toHaveLength(1);
      // an agent credential: the download's own rule (owner's session) answers
      const old2 = s.store.createJob(pid, 'model-download', 'user:local', { capabilityId: IMAGE_UPSCALE.id, approvedBytes: bytes });
      sweepUnrecoveredJobs(s.store);
      vi.restoreAllMocks();
      const byAgent = await fetch(`${s.url}/api/v1/jobs/${old2.id}/retry`, { method: 'POST', headers: agent });
      expect(byAgent.status).toBe(403);

      const gen = s.store.createJob(pid, 'generate.run', 'user:local', { prompt: 'p' });
      s.store.updateJob(gen.id, { status: 'failed', error: { code: 'submission_unknown', message: 'unknown', retryable: true } });
      const g = await fetch(`${s.url}/api/v1/jobs/${gen.id}/retry`, { method: 'POST', headers: owner });
      expect(g.status).toBe(409);
      const ge: any = await g.json();
      expect(ge.error.code).toBe('retry_not_supported');
      expect(ge.error.hint).toMatch(/new/i);
      expect(s.store.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'generate.run'").get()).toEqual({ n: 1 });
    } finally { await s.close(); }
  });

  it('Capabilities.retryDownload never starts more than the owner approved and says so', async () => {
    const dir = tmp('pf-jobs-caps-');
    const cfg = { ...loadConfig({}), dataDir: path.join(dir, 'data'), comfyuiModelsDir: path.join(dir, 'models'), toolsModelsDir: path.join(dir, 'tool-models') };
    const store = new Store(cfg.dataDir);
    const caps = new Capabilities(store, cfg, undefined, { registry: () => [IMAGE_UPSCALE], freeBytes: () => 1e12, providerInputDir: null });
    try {
      const pid = store.createProject({ name: 'c', width: 64, height: 36 }).doc.id;
      const bytes = IMAGE_UPSCALE.models.reduce((n, m) => n + (m.bytes ?? 0), 0);
      const small = store.createJob(pid, 'model-download', 'user:local', { capabilityId: IMAGE_UPSCALE.id, approvedBytes: bytes - 1 });
      store.updateJob(small.id, { status: 'failed', error: INTERRUPTED_ERROR });
      const e = await caps.retryDownload(store.getJob(small.id), 'user:local').catch((x) => x);
      expect(e).toBeInstanceOf(ApiError);
      expect(e).toMatchObject({ status: 409, code: 'download_size_mismatch' });
      expect(e.hint).toBeTruthy();
      const running = store.createJob(pid, 'model-download', 'user:local', { capabilityId: IMAGE_UPSCALE.id, approvedBytes: bytes });
      expect(await caps.retryDownload(store.getJob(running.id), 'user:local').catch((x) => x)).toMatchObject({ status: 409, code: 'job_not_retryable' });
    } finally { await caps.stop(); store.close(); }
  });

  it('every type the retry route starts again says why, and the charged kinds are never among them', () => {
    expect(AGAIN['generate.run']!.again).toBe(false);
    expect(AGAIN['assistant.propose']!.again).toBe(false);
    for (const [t, r] of Object.entries(AGAIN)) expect(r.why.length, t).toBeGreaterThan(20);
    expect(recentJobs).toBeTypeOf('function');
  });
});
