/**
 * `then` of an engine run survives a restart (defect 3 of the engines integration): a run that succeeded and whose `then` was still
 * waiting when the server stopped is applied by the runner's recovery at the next start, as the submitter, with governance read again
 * then; a refusal keeps the job succeeded with the reason in the report's autoApply (persisted on the job row); an outcome already
 * recorded (applied by hand, refused, dismissed) is never run twice. The runner is the REAL one (nothing runs: no open job); only its
 * `apply` is a labelled spy, because the apply op itself is covered by routes.test.ts and engineOps.test.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ENGINE_JOB_TYPE, type EngineThen } from '@pulseframe/core';
import { loadConfig } from '../config.ts';
import { Governance, type Principal } from '../governance.ts';
import { FifoComputeLane } from '../lane.ts';
import { Store } from '../store.ts';
import type { EngineRunner } from './contract.ts';
import { createEngineRunner, type EngineRuntime } from './runner.ts';
import { createEngineService, type EngineService } from './routes.ts';

let dir: string, store: Store, gov: Governance, runtime: EngineRuntime, pid: string;
let applied: { jobId: string; actor: string; then: EngineThen | undefined; primary: string | undefined }[] = [];
const owner: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] };
const OUT = { name: 'o', kind: 'video' as const, sha256: 'a'.repeat(64), bytes: 1 };

/** the real runner with a spy for apply, wired to a fresh service the way createApp does at start */
function boot(mode: 'guarded' | 'open' = 'guarded'): EngineService {
  const spy: EngineRunner = { ...runtime, apply: async (p, _pid, jobId, req) => { applied.push({ jobId, actor: p.actor, then: req.then, primary: req.primary }); return { revision: 5, output: { assetIds: { o: 'ast_x' }, primaryAssetId: 'ast_x', deduplicated: false }, warnings: [] }; } };
  return createEngineService(store, gov, spy, { serverMode: () => mode });
}
/** a run that succeeded with a `then` nobody applied (the state a restart leaves behind) */
function waiting(actor: string, kind: 'user' | 'agent', then: EngineThen, extra: Record<string, unknown> = {}): string {
  const j = store.createJob(pid, ENGINE_JOB_TYPE, actor, { engine: 'ffmpeg', mode: 'argv', name: 'n', seconds: 60, inputs: {}, outputs: [{ name: 'o', kind: 'video', ext: 'mp4' }], then, primary: 'o', submittedKind: kind, warnings: [] });
  store.updateJob(j.id, { status: 'succeeded', stage: 'done', output: { outputs: [OUT], warnings: [], ...extra } });
  return j.id;
}

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-eng-then-'));
  store = new Store(path.join(dir, 'data'), 0);
  gov = new Governance(store);
  pid = store.createProject({ name: 'then', width: 64, height: 48 }).doc.id;
  runtime = createEngineRunner({ store, lane: new FifoComputeLane(), cfg: { ...loadConfig({}), dataDir: path.join(dir, 'data') } });
});
afterAll(async () => { await runtime.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => { applied = []; });

describe('then after a restart', () => {
  it('a run that succeeded with its then still waiting is applied by the recovery at start, as the submitter, and the outcome is kept on the row', async () => {
    const jobId = waiting('user:local', 'user', { library: true });
    const svc = boot(); // a new process: no watcher was ever registered for this job
    await runtime.recover();
    expect(applied).toEqual([{ jobId, actor: 'user:local', then: { library: true }, primary: 'o' }]);
    expect(svc.report(owner, pid, jobId).autoApply).toEqual({ status: 'applied', revision: 5 });
    expect(store.getJob(jobId).output?.autoApply).toEqual({ status: 'applied', revision: 5 });
    await runtime.recover(); // a second start does not apply it again
    expect(applied).toHaveLength(1);
  });
  it('governance is read again at that moment: a guarded server refuses an agent submitter, the job stays succeeded, the reason is in autoApply', async () => {
    const jobId = waiting('agent:local', 'agent', { library: true });
    const svc = boot('guarded');
    await runtime.recover();
    expect(applied).toEqual([]);
    const rep = svc.report(owner, pid, jobId);
    expect(rep.status).toBe('succeeded');
    expect(rep.autoApply).toMatchObject({ status: 'refused', error: { code: 'engines_guarded' } });
    await runtime.recover();
    expect(applied).toEqual([]); // a recorded refusal is not tried again
  });
  it('in open mode the same agent submitter is applied as itself', async () => {
    const jobId = waiting('agent:local', 'agent', { library: true });
    boot('open');
    await runtime.recover();
    expect(applied.map((a) => [a.jobId, a.actor])).toEqual([[jobId, 'agent:local']]);
  });
  it('a result already applied by hand, dismissed, or kept to its run (no then) is left alone', async () => {
    waiting('user:local', 'user', { library: true }, { appliedAssetIds: { o: 'ast_y' } });
    waiting('user:local', 'user', { library: true }, { dismissed: true });
    const j = store.createJob(pid, ENGINE_JOB_TYPE, 'user:local', { engine: 'ffmpeg', mode: 'argv', name: 'n', seconds: 60, inputs: {}, outputs: [], submittedKind: 'user', warnings: [] });
    store.updateJob(j.id, { status: 'succeeded', output: { outputs: [OUT], warnings: [] } });
    boot();
    await runtime.recover();
    expect(applied).toEqual([]);
  });
});
