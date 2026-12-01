/**
 * The real EngineRunner (contract.ts) of «מנועים» (wave 8 engines W1): the routes (W2) call it after their scope, project, mode, pause
 * and body checks. It adds the job rules it owns: the job must be an engine.run of THAT project (404 engine_job_not_found otherwise);
 * outputs and stills exist only for a finished run (409 engine_job_not_done, 404 engine_no_output). Who may read a run is the routes'
 * rule E2 (routes.ts ownRun).
 */
import fs from 'node:fs';
import { ENGINE_JOB_TYPE, type EngineOutputKind } from '@pulseframe/core';
import type { ComputeLane } from '../aiContracts.ts';
import type { Config } from '../config.ts';
import type { JobRow, Store } from '../store.ts';
import { engineError, type EngineFile, type EngineLinkImporter, type EngineRunner } from './contract.ts';
import { EngineDetector, type EngineExec } from './detect.ts';
import { EngineJobs, type EngineJobOutput, type EngineJobsDeps } from './job.ts';

export interface EngineRuntime extends EngineRunner {
  jobs: EngineJobs; detector: EngineDetector;
  recover(): Promise<number>;
  stop(): Promise<void>;
}

export function createEngineRunner(d: {
  store: Store; lane: ComputeLane; cfg: Pick<Config, 'dataDir' | 'enginesDir' | 'enginesExtraEnv' | 'ytDlpPath' | 'enginesTest' | 'toolsPython'>;
  importLink?: EngineLinkImporter; linkMaxBytes?: () => number | null; exec?: EngineExec;
} & Partial<Pick<EngineJobsDeps, 'spawn' | 'spawner' | 'rename' | 'platform' | 'serverEnv'>>): EngineRuntime {
  const detector = new EngineDetector({ cfg: d.cfg, ...(d.exec ? { exec: d.exec } : {}), ...(d.platform ? { platform: d.platform } : {}) });
  const jobs = new EngineJobs({ ...d, detector });
  const { store } = d;
  const jobOf = (projectId: string, jobId: string): JobRow => {
    let j: JobRow;
    try { j = store.getJob(jobId); } catch { throw engineError('jobNotFound', { jobId }); }
    if (j.type !== ENGINE_JOB_TYPE || j.projectId !== projectId) throw engineError('jobNotFound', { jobId });
    return j;
  };
  const finished = (j: JobRow): EngineJobOutput => {
    if (j.status !== 'succeeded' || !j.output?.outputs) throw engineError('jobNotDone', { jobId: j.id, status: j.status });
    return j.output as EngineJobOutput;
  };
  const outputOf = (j: JobRow, name: string) => {
    const o = finished(j).outputs.find((x) => x.name === name);
    if (!o) throw engineError('noOutput', { jobId: j.id, name });
    return o;
  };
  let afterRecover: (() => Promise<void>) | null = null;
  return {
    jobs, detector,
    list: () => detector.list(),
    async start(p, projectId, req, meta) { return jobs.start(p, projectId, req, meta); },
    async startLink(p, projectId, req) { return jobs.startLink(p, projectId, req); },
    report: (projectId, jobId) => jobs.report(jobOf(projectId, jobId)),
    log: (projectId, jobId): EngineFile => jobs.logFile(jobOf(projectId, jobId)),
    output(projectId, jobId, name) {
      const o = outputOf(jobOf(projectId, jobId), name);
      const path = store.blobPath(o.sha256);
      const m = (o.meta ?? {}) as { ext?: string };
      return { path, bytes: fs.statSync(path).size, kind: o.kind as EngineOutputKind, ext: m.ext ?? 'bin' };
    },
    still(projectId, jobId, name, index) {
      const o = outputOf(jobOf(projectId, jobId), name);
      const sha = o.stills?.[index];
      if (!sha) throw engineError('noOutput', { jobId, name, still: index });
      return { png: fs.readFileSync(store.blobPath(sha)) };
    },
    apply: async (p, projectId, jobId, req) => jobs.apply(p, jobOf(projectId, jobId), req),
    dismiss: (projectId, jobId, actor) => jobs.dismiss(jobOf(projectId, jobId).id, actor),
    cancel: (jobId, actor) => jobs.cancel(jobId, actor),
    // runs cut off by the restart end failed first; then the service applies the `then` of runs that had succeeded (it reads governance again)
    recover: async () => { const n = await jobs.recover(); if (afterRecover) await afterRecover(); return n; },
    onRecover: (step) => { afterRecover = step; },
    stop: () => jobs.stop(),
  };
}
