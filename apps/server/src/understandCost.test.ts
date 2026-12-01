/**
 * «מה יש בקליפ» and money (wave 8 understand, integration; owner 2026-12-01: cost is the top concern). With a CLOUD describer chosen
 * and a key stored, nothing in this track calls a model unless someone asks: settings, status and an automatic run on import make
 * ZERO calls and write no ledger row; only an explicit start (the owner's button or an agent's understand_footage) describes.
 * Also the join of an open job that has no run in memory (between a restart and recover): the request is kept on the row.
 * The model is the LABELLED test double (understand/testDescriber.ts) in the openai-chat family's slot with a LABELLED fake key
 * «TEST-NOT-A-REAL-KEY»; the anthropic family has no adapter at all. No socket to any provider is opened.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UNDERSTAND_ACTOR, UNDERSTAND_JOB_TYPE } from '@pulseframe/core';
import type { AgentModelAdapter } from '@pulseframe/providers';
import { AgentKeyStore } from './agent/keys.ts';
import { createAgentProviders } from './agent/providers.ts';
import { loadConfig } from './config.ts';
import { Derivatives } from './derive.ts';
import { Governance, type Principal } from './governance.ts';
import { ingestUpload } from './ingest.ts';
import { FifoComputeLane } from './lane.ts';
import { Store } from './store.ts';
import { createUnderstandRuntime } from './understand/runtime.ts';
import { createTestDescriber } from './understand/testDescriber.ts';

const FAKE_KEY = 'TEST-NOT-A-REAL-KEY';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let autoPid = '';
let dir: string, store: Store, derivatives: Derivatives, rt: ReturnType<typeof createUnderstandRuntime>, clip: string;
const dbl = createTestDescriber();
const owner: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const agent: Principal = { actor: 'agent:local', kind: 'agent', scopes: ['observe', 'edit'] };
const ledgerRows = () => (store.db.prepare('SELECT COUNT(*) AS n FROM budget_ledger').get() as { n: number }).n;
const jobsOf = (pid: string) => (store.db.prepare('SELECT id FROM jobs WHERE project_id = ? AND type = ? ORDER BY created_at').all(pid, UNDERSTAND_JOB_TYPE) as { id: string }[]).map((r) => r.id);
async function importClip(pid: string): Promise<string> {
  const asset = await ingestUpload(store, Readable.toWeb(fs.createReadStream(clip)) as never, 'cost.mp4', 'user:local', 1 << 30);
  return store.commit({ projectId: pid, actor: 'user:local', allowInternal: true, ops: [{ op: 'import_asset', args: { asset } }] }).results[0]!.output!.assetId as string;
}
async function settle(pid: string): Promise<string> {
  for (let i = 0; i < 600; i++) {
    const id = jobsOf(pid).at(-1);
    if (id && ['succeeded', 'failed', 'canceled'].includes(store.getJob(id).status)) return id;
    await sleep(100);
  }
  throw new Error('the understand job did not end');
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-und-cost-'));
  clip = path.join(dir, 'cost.mp4');
  // 4 s, two flat colours with one hard cut at 2 s (a synthetic clip made here; deleted at the end)
  execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x1020c0:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'color=c=0xd02020:s=320x180:r=30:d=2',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
  const keys = new AgentKeyStore(dir);
  keys.writeKey('openai', FAKE_KEY);
  keys.writeSettings({ providerId: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6-luna' });
  store = new Store(dir);
  derivatives = new Derivatives(store);
  const providers = createAgentProviders(dir, new Map<'anthropic-messages' | 'openai-chat', AgentModelAdapter>([['openai-chat', dbl]]));
  rt = createUnderstandRuntime({ cfg: { ...loadConfig({}), dataDir: dir, port: 0, backupDir: null }, store, gov: new Governance(store), lane: new FifoComputeLane(), derivatives, providers });
});
afterAll(async () => {
  await rt.stop(); await derivatives.stop(); store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('a cloud describer is never called without a request (owner, 2026-12-01)', () => {
  it('choosing it, reading the settings and the status: ready with an estimate and a spend limit, zero calls, no ledger row', async () => {
    const set = rt.setSettings(owner, { auto: true, describer: { providerId: 'openai', model: 'gpt-6-luna' } });
    expect(set.describer).toMatchObject({ state: 'ready', local: false, framesPerSpan: 3, sends: 'frames' });
    expect(set.describer.estimate?.heuristic).toBe(true);
    expect(set.describer.estimate?.perSpan.cents).toBeGreaterThan(0);
    expect(set.describer.spendLimitCents).toBeGreaterThan(0);
    const pid = store.createProject({ name: 'cost status' }).doc.id;
    await rt.status(owner, pid, store.getProject(pid).doc);
    rt.settings();
    expect({ calls: dbl.calls, ledger: ledgerRows() }).toEqual({ calls: 0, ledger: 0 });
  });
  it('an automatic run on import measures shots by itself, ends needs_request, and makes ZERO model calls', async () => {
    const pid = autoPid = store.createProject({ name: 'cost auto' }).doc.id;
    const assetId = await importClip(pid);
    const job = store.getJob(await settle(pid));
    expect(job.actor).toBe(UNDERSTAND_ACTOR);
    expect({ status: job.status, state: (job.output as { state: string }).state }).toEqual({ status: 'succeeded', state: 'needs_request' });
    expect(store.wholeProject(pid).doc.analyses[assetId]?.scenes).toBeTruthy(); // shots: no model
    expect({ calls: dbl.calls, ledger: ledgerRows() }).toEqual({ calls: 0, ledger: 0 });
  }, 120_000);
  it('an explicit start (here: an agent\'s understand_footage) describes, each call with its ledger row; the status shows spent and limit', async () => {
    const pid = autoPid;
    const a = await rt.start(agent, pid, {});
    expect(a.joined).toBe(false);
    await rt.jobs.settled(a.jobId);
    const job = store.getJob(a.jobId);
    expect(job.status).toBe('succeeded');
    expect(dbl.calls).toBeGreaterThan(0);
    expect(ledgerRows()).toBe(dbl.calls);
    const st = await rt.status(owner, pid, store.getProject(pid).doc);
    expect(st.job).toBeNull(); // ended; the spend of a run is read from its job row
    expect((job.output as { spend: { spentCents: number; limitCents: number } }).spend.spentCents).toBeGreaterThan(0);
  }, 120_000);
});

describe('a start joining an open job keeps the request (W2\'s named race)', () => {
  it('an open automatic job with no run in memory (a restart before recover): the join is written to the row, and recover describes', async () => {
    const pid = store.createProject({ name: 'cost join' }).doc.id;
    rt.setSettings(owner, { auto: false });
    const assetId = await importClip(pid);
    rt.setSettings(owner, { auto: true });
    const row = store.createJob(pid, UNDERSTAND_JOB_TYPE, UNDERSTAND_ACTOR, { assetIds: null, redescribe: false, auto: true, grant: null, spendLimitCents: 25 });
    const calls = dbl.calls;
    const a = await rt.start(agent, pid, {});
    expect({ jobId: a.jobId, joined: a.joined }).toEqual({ jobId: row.id, joined: true });
    expect((store.getJob(row.id).output as { requested?: boolean } | null)?.requested).toBe(true);
    expect(rt.recover()).toBeGreaterThanOrEqual(1);
    await rt.jobs.settled(row.id);
    // done, not needs_request: the request was honoured (the same file's spans were described above, so they are reused, not sent again)
    expect((store.getJob(row.id).output as { state: string }).state).toBe('done');
    expect(store.wholeProject(pid).doc.analyses[assetId]?.notes).toBeTruthy();
    expect(dbl.calls).toBe(calls);
  }, 120_000);
});
