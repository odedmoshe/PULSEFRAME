/**
 * «הקלטה» — the recordings runtime (wave 8 `capture`). BUILDER W1 owns this file (and recordings/job.ts, wav.ts and their tests)
 * after the pre-pass; the contract (contract.ts) and the checks (routes.ts) are lead-owned. The behaviour is recordings/job.ts
 * (contract.ts header; verify C5–C7, plan §3.4).
 */
import type { RecordingsDeps, RecordingsRuntime } from './contract.ts';
import { Recordings } from './job.ts';

/** True once W1 has built this runtime (the proof and the interface read it). */
export const RECORDINGS_RUNTIME_BUILT: boolean = true;

export function createRecordingsRuntime(deps: RecordingsDeps): RecordingsRuntime {
  const r = new Recordings(deps);
  return {
    create: (p, projectId, body) => r.create(p, projectId, body),
    putPart: (p, job, part) => r.putPart(p, job, part),
    alive: (p, job, body) => r.alive(p, job, body),
    finish: (p, job, body) => r.finish(p, job, body),
    discard: (p, job) => r.discard(p, job),
    cancel: (p, job) => r.cancel(p, job),
    recover: () => r.recover(),
    stop: () => r.stop(),
  };
}
