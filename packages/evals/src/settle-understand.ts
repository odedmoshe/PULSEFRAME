/**
 * Proofs that measure ONE edit and its exact undo (a document hash, a revision count) take their "before" only once the
 * automatic «מה יש בקליפ» run started by an import has finished (ADR-0043: every video import is followed by a background
 * analysis commit by server:understand, kind 'background'). That commit is product behaviour, not noise: waiting for it
 * keeps the proofs' exact comparisons exact instead of loosening them. Returns at once when no such job is open (auto off).
 */
import { UNDERSTAND_JOB_TYPE } from '@pulseframe/core';

type JobsStore = { openJobs(type: string): { projectId: string }[] };

export async function settleAutoAnalysis(store: JobsStore, projectId: string, ms = 300_000): Promise<void> {
  const t = Date.now();
  await new Promise((r) => setImmediate(r)); // the run starts on the import's revision event, one setImmediate later
  while (store.openJobs(UNDERSTAND_JOB_TYPE).some((j) => j.projectId === projectId)) {
    if (Date.now() - t > ms) throw new Error(`the automatic understand run of ${projectId} did not finish in ${ms} ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
