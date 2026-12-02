/**
 * «הקלטה» — the recordings runtime (wave 8 `capture`). BUILDER W1 owns this file (and may add recordings/job.ts, wav.ts and their
 * tests) after the pre-pass; the contract (contract.ts) and the checks (routes.ts) are lead-owned. Until W1 builds it,
 * createRecordingsRuntime returns the not-built runtime and every route answers 501 recording_not_built after its checks.
 * What W1 builds: contract.ts header (verify C5–C7, plan §3.4).
 */
import { notBuiltRecordingsRuntime, type RecordingsDeps, type RecordingsRuntime } from './contract.ts';

/** True once W1 has built this runtime (the proof and the interface read it). */
export const RECORDINGS_RUNTIME_BUILT: boolean = false;

export function createRecordingsRuntime(deps: RecordingsDeps): RecordingsRuntime {
  void deps;
  return notBuiltRecordingsRuntime;
}
