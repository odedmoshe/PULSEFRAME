/**
 * The one place that turns a finished export job into the path of its stored file (wave 8 pickup pre-pass; pickup-verify.md C9).
 * The editor's download route (GET /api/v1/jobs/:jobId/output, http.ts) and the phone pickup door (pickupNet.ts pickupFileOf)
 * both call it, so they can never disagree about which file a job names. The path is built from the job ROW only — the output's
 * recorded basename inside the store's out/ directory — never from anything in a request.
 */
import path from 'node:path';

/**
 * `path.join(store.outDir, path.basename(job.output.file))` when the job's output records a file name (a server-route export),
 * else null (any other job, a browser-route export that stored no bytes, an unfinished job without output). It does not look at
 * the disk and does not check the job's status or type: the callers do (the download route answers 409 job_not_finished and
 * 404 not_found; the door answers not_sendable).
 */
export function exportFilePath(store: { readonly outDir: string }, job: { output?: unknown }): string | null {
  const file = (job.output as { file?: unknown } | null | undefined)?.file;
  if (typeof file !== 'string' || file === '') return null;
  const base = path.basename(file);
  if (base === '' || base === '.' || base === '..') return null;
  return path.join(store.outDir, base);
}
