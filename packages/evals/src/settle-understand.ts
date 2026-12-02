/**
 * Proofs that measure ONE edit and its exact undo (a document hash, a revision count) take their "before" only once the
 * automatic «מה יש בקליפ» run started by an import has finished (ADR-0043: every video import is followed by a background
 * analysis commit by server:understand, kind 'background'). That commit is product behaviour, not noise: waiting for it
 * keeps the proofs' exact comparisons exact instead of loosening them.
 *
 * Two ways in, the same rule:
 * - settleAutoAnalysis(store, pid): in-process, reads the open jobs. Returns at once when no such job is open (auto off).
 * - settleImports({ origin, headers }, pid) / uploadAndSettle(...): over HTTP (GET …/understand, observe), for a proof that holds
 *   only a URL and a credential (a child-process server, a cookie session). The upload route answers after the import's commit, and
 *   the run starts one setImmediate later, so a video is then either in a job or «shots_pending»; this waits until no job is open
 *   and no picture is pending (a pending row with no job for SETTLE_GRACE_MS is one the run will not take: auto off, or a still).
 *   A credential that may not read the status (a range-limited grant) cannot wait: it returns at once, as before this helper.
 * The shared primitive for "upload, then compare around an edit" (sweep 3 S2, 2026-12-02): use uploadAndSettle, or call
 * settleImports right after a proof's own upload helper.
 */
import fs from 'node:fs';
import path from 'node:path';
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

/** Where a proof talks to its server: the origin (no /api/v1) and the headers of a credential that may observe the project. */
export interface ImportTarget { origin: string; headers: Record<string, string> }
/** How long a picture may stay «shots_pending» with no job before the wait ends (no run will take it). */
export const SETTLE_GRACE_MS = 2000;
type Status = { settings?: { auto?: boolean }; assets?: { state: string }[]; job?: unknown };

/** Waits until the project's automatic understand run (if any) has ended; see the header. */
export async function settleImports(t: ImportTarget, projectId: string, ms = 300_000): Promise<void> {
  const t0 = Date.now();
  let idleSince: number | null = null;
  for (;;) {
    const r = await fetch(`${t.origin}/api/v1/projects/${projectId}/understand`, { headers: { ...t.headers, connection: 'close' } });
    if (r.status !== 200) { await r.body?.cancel(); return; } // this credential cannot read the status: nothing to wait on
    const u = (await r.json()) as Status;
    const pending = (u.assets ?? []).some((a) => a.state === 'shots_pending' || a.state === 'describing');
    if (u.job == null && (!pending || u.settings?.auto === false)) return;
    if (u.job == null) { idleSince ??= Date.now(); if (Date.now() - idleSince > SETTLE_GRACE_MS) return; } else idleSince = null;
    if (Date.now() - t0 > ms) throw new Error(`the automatic understand run of ${projectId} did not finish in ${ms} ms: ${JSON.stringify(u.job).slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 100));
  }
}

/** POST one file to the project's library as `t`'s credential, then settleImports. Answers the upload's JSON (with its status). */
export async function uploadAndSettle(t: ImportTarget, projectId: string, file: string | { name: string; bytes: Uint8Array }): Promise<{ status: number; body: any }> {
  const name = typeof file === 'string' ? path.basename(file) : file.name;
  const bytes = typeof file === 'string' ? new Uint8Array(fs.readFileSync(file)) : file.bytes;
  const r = await fetch(`${t.origin}/api/v1/projects/${projectId}/assets`, { method: 'POST', headers: { ...t.headers, connection: 'close', 'x-filename': encodeURIComponent(name) }, body: bytes as Uint8Array<ArrayBuffer> });
  const body = await r.json().catch(() => null);
  if (r.status < 300) await settleImports(t, projectId);
  return { status: r.status, body };
}
