/**
 * «פרסום» W1: the durable `publish` job (core PUBLISH_JOB_TYPE). Its row holds the resolved meta (never a token, a client secret or
 * the upload session address); its stage column holds the PublishJobProgress JSON, so the editor's job SSE carries every step:
 *   validating → (youtube: uploading → thumbnail → verifying, reported by the adapter) | (folder: copying → verifying) → done.
 * - validating: the export (and thumbnail) are resolved again from their job rows and validatePublish runs again on the stored meta
 *   (the file may have gone since the start; a destination may have been disconnected).
 * - A publish job never commits an op: publishing changes nothing in the document.
 * - Cancel aborts the signal; a finished upload stays on YouTube (the failure row says so with its remoteId).
 * - Failures are PublishJobError rows {code, message, hint}; any other text passes the key store's redactor first.
 * - Shutdown aborts with the row left `running`; recover() continues it: a YouTube job hands the stored progress to the adapter
 *   (with a session file it asks `bytes * /LEN` first, C17d; without one it starts from 0 only while remoteId is null); a folder job
 *   makes a NEW folder and then removes the half-written one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PUBLISH_API, PUBLISH_JOB_TYPE, validatePublish, type PublishJobInput, type PublishJobProgress, type PublishResult, type PublishWarning } from '@pulseframe/core';
import type { OpenWarning } from '../autonomy.ts';
import type { ConnectorKeyStore } from '../connectors/keys.ts';
import { ApiError, type JobRow, type Store } from '../store.ts';
import { PublishJobError, type YoutubeAdapter } from './contract.ts';
import { copyToFolder, folderFileNames, localDate, removeHalfFolder } from './folder.ts';
import { fileFacts, resolveExport, thumbFacts } from './plan.ts';

/** What the job row's input holds (core PublishJobInput + the warnings said at the start + the folder chosen at the start). */
export type PublishJobRowInput = PublishJobInput & { warnings: PublishWarning[]; /** folder only: the destination folder when the job started */ folder?: string; /** open mode: an agent published (store.openWarningLog reads it) */ openWarnings?: OpenWarning[] };
/** The stage JSON (core PublishJobProgress; a folder job also records the folder it made, so a restart removes a half one). */
export type PublishStage = PublishJobProgress & { folderName?: string };

/** What a failure row holds (a PublishJobError, or a row built here for a non-adapter failure). */
export interface RowError { code: string; message: string; hint: string; details: Record<string, unknown> }
const OPEN = new Set(['queued', 'running', 'cancel-requested']);
const FINISHED = new Set(['succeeded', 'failed', 'canceled']);
export const sessionFileOf = (dataDir: string, jobId: string) => path.join(dataDir, 'publish', `${jobId}.session`);
export function progressOf(job: Pick<JobRow, 'stage'>): PublishStage {
  try {
    const p = JSON.parse(job.stage ?? '') as Partial<PublishStage>;
    if (p && typeof p === 'object' && typeof p.stage === 'string') return { stage: p.stage, bytes: Number(p.bytes) || 0, total: typeof p.total === 'number' ? p.total : null, remoteId: typeof p.remoteId === 'string' ? p.remoteId : null, ...(typeof p.folderName === 'string' ? { folderName: p.folderName } : {}) };
  } catch { /* not JSON yet */ }
  return { stage: 'validating', bytes: 0, total: null, remoteId: null };
}

export interface PublishJobEnv {
  store: Store; keys: ConnectorKeyStore; dataDir: string; youtube: YoutubeAdapter;
  now: () => number;
  /** the folder destination's folder now (connectors.json) */ folder: () => string | null;
  /** whether YouTube can take an upload now (a client and a sign-in) */ youtubeReady: () => boolean;
}

export class PublishJobRunner {
  private controls = new Map<string, AbortController>();
  private tasks = new Set<Promise<void>>();
  private stopping = false;
  constructor(private env: PublishJobEnv) {}

  running(jobId: string): boolean { return this.controls.has(jobId); }
  start(jobId: string): void {
    if (this.stopping || this.controls.has(jobId)) return;
    const ac = new AbortController();
    this.controls.set(jobId, ac);
    const t = this.run(jobId, ac).finally(() => this.controls.delete(jobId));
    this.tasks.add(t);
    void t.finally(() => this.tasks.delete(t));
  }
  /** Wait for a job's run to end (tests). */
  async idle(): Promise<void> { await Promise.allSettled([...this.tasks]); }

  cancel(job: JobRow, by: string): { jobId: string; status: string; outcome: string } {
    if (FINISHED.has(job.status)) return { jobId: job.id, status: job.status, outcome: 'already-finished' };
    const ac = this.controls.get(job.id);
    if (!ac) { this.finish(job.id, 'canceled', null, new PublishJobError('canceled', [], { by })); return { jobId: job.id, status: 'canceled', outcome: 'removed-from-queue' }; }
    this.env.store.updateJob(job.id, { status: 'cancel-requested' });
    ac.abort();
    return { jobId: job.id, status: 'cancel-requested', outcome: 'stopping' };
  }

  async stop(): Promise<void> {
    this.stopping = true;
    for (const ac of this.controls.values()) ac.abort();
    await Promise.race([Promise.allSettled([...this.tasks]), new Promise((r) => setTimeout(r, 15_000).unref())]);
  }

  /** Restart: a cancel asked before is honoured; a running row continues from its stage JSON (see the header). */
  recover(): number {
    const rows = this.env.store.openJobs(PUBLISH_JOB_TYPE);
    for (const j of rows) {
      if (j.status === 'cancel-requested') { this.finish(j.id, 'canceled', null, new PublishJobError('canceled', [], { by: 'restart' })); continue; }
      const input = j.input as PublishJobRowInput;
      let p = progressOf(j);
      if (input.destination === 'youtube' && p.remoteId === null && !fs.existsSync(sessionFileOf(this.env.dataDir, j.id))) p = { ...p, bytes: 0 };
      this.env.store.updateJob(j.id, { status: 'queued', stage: JSON.stringify(p) });
      this.start(j.id);
    }
    return rows.length;
  }

  private job(jobId: string): JobRow | null { try { return this.env.store.getJob(jobId); } catch { return null; } }
  private save(jobId: string, patch: Partial<PublishStage>): void {
    const j = this.job(jobId);
    if (j && OPEN.has(j.status)) this.env.store.updateJob(jobId, { stage: JSON.stringify({ ...progressOf(j), ...patch }) });
  }
  private finish(jobId: string, status: 'succeeded' | 'failed' | 'canceled', output: PublishResult | null, err: RowError | null): void {
    const j = this.job(jobId);
    if (!j || FINISHED.has(j.status)) return;
    // a finished row (succeeded, failed, a user's cancel) never resumes: its upload session address goes. Shutdown never reaches
    // here (run() returns while stopping), so a restart still finds the file and asks YouTube where it stands (C17d).
    try { fs.rmSync(sessionFileOf(this.env.dataDir, jobId), { force: true }); } catch { /* best effort */ }
    const p = progressOf(j);
    const redact = this.env.keys.redactor();
    // a cancel after YouTube took the file: the video stays there, and the row says which one
    const details = { ...(err?.details ?? {}), ...(err && p.remoteId ? { remoteId: p.remoteId } : {}) };
    this.env.store.updateJob(jobId, {
      status, stage: JSON.stringify({ ...p, stage: status === 'succeeded' ? 'done' : p.stage }),
      ...(output ? { output } : {}),
      ...(err ? { error: { code: err.code, message: redact(err.message), hint: err.hint, retryable: status !== 'canceled' && err.code !== 'copy_mismatch', ...(Object.keys(details).length ? { details: JSON.parse(redact(JSON.stringify(details))) } : {}) } } : {}),
    });
  }

  private async run(jobId: string, ac: AbortController): Promise<void> {
    const { store } = this.env;
    const row0 = this.job(jobId);
    if (!row0 || !OPEN.has(row0.status)) return;
    if (row0.status === 'cancel-requested') return this.finish(jobId, 'canceled', null, new PublishJobError('canceled'));
    store.updateJob(jobId, { status: 'running', attempt: (row0.attempt ?? 0) + 1 });
    const input = row0.input as PublishJobRowInput;
    const prior = progressOf(row0);
    try {
      this.save(jobId, { stage: 'validating' });
      // the files again, from their job rows (they may have gone since the start)
      let film, thumb;
      try {
        film = resolveExport(store, row0.projectId, input.exportJobId);
        thumb = input.thumbnailExportJobId ? resolveExport(store, row0.projectId, input.thumbnailExportJobId) : null;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'export_file_gone') throw new PublishJobError('exportFileGone');
        throw e;
      }
      const v = validatePublish(input.destination, input.meta, fileFacts(film), thumb ? thumbFacts(thumb) : null, this.env.now());
      if (v.issues.length) throw { code: PUBLISH_API.invalid.code, message: PUBLISH_API.invalid.message, hint: PUBLISH_API.invalid.hint, details: { issues: v.issues } } satisfies RowError;
      const said = new Set(input.warnings.map((w) => w.code));
      let result: PublishResult;
      if (input.destination === 'youtube') {
        if (!this.env.youtubeReady()) throw new PublishJobError('notConnected');
        fs.mkdirSync(path.join(this.env.dataDir, 'publish'), { recursive: true, mode: 0o700 });
        const r = await this.env.youtube.upload({
          jobId,
          file: { path: film.path, bytes: film.bytes, mimeType: film.mimeType },
          thumbnail: thumb ? { path: thumb.path, bytes: thumb.bytes, mimeType: thumb.mimeType } : null,
          meta: input.meta,
          sessionFile: sessionFileOf(this.env.dataDir, jobId),
          progress: { stage: prior.stage, bytes: prior.bytes, total: prior.total ?? film.bytes, remoteId: prior.remoteId },
          report: (p) => this.save(jobId, p),
          signal: ac.signal,
        });
        result = { ...r, warnings: [...input.warnings, ...r.warnings.filter((w) => !said.has(w.code))] };
      } else {
        const parent = input.folder ?? this.env.folder();
        if (!parent) throw new PublishJobError('notConnected');
        const date = localDate(this.env.now());
        const half = prior.folderName;
        const halfDate = half?.match(/(\d{4}-\d{2}-\d{2})(?: \(\d+\))?$/)?.[1];
        const halfNames = half && halfDate ? folderFileNames(input.meta.title, halfDate, film.path, thumb?.path ?? null) : null;
        this.save(jobId, { stage: 'copying', bytes: 0, total: film.bytes + (thumb?.bytes ?? 0) });
        const r = await copyToFolder({
          parent, title: input.meta.title, date, film: { path: film.path, bytes: film.bytes }, thumbnail: thumb ? { path: thumb.path, bytes: thumb.bytes } : null,
          description: input.meta.description ?? '', signal: ac.signal,
          onFolder: (name) => {
            this.save(jobId, { folderName: name });
            // a restart: the NEW folder exists, now the half-written one goes (only the files this job writes; never a foreign file)
            if (half && half !== name && halfNames) removeHalfFolder(parent, half, [halfNames.film, halfNames.thumbnail, halfNames.description]);
          },
          onProgress: (bytes, total) => this.save(jobId, { bytes, total }),
        });
        this.save(jobId, { stage: 'verifying' });
        result = { destination: 'folder', folderName: r.folderName, files: r.files, warnings: input.warnings };
      }
      this.finish(jobId, 'succeeded', result, null);
    } catch (e) {
      if (this.stopping) return; // shutdown: the row stays running for recover()
      const row = this.job(jobId);
      if (row?.status === 'cancel-requested' || ac.signal.aborted) return this.finish(jobId, 'canceled', null, new PublishJobError('canceled'));
      const err: RowError = e instanceof PublishJobError ? e
        : e instanceof ApiError ? { code: e.code, message: e.message, hint: e.hint ?? 'Publish again.', details: e.details }
        : isRowError(e) ? e : internal(e);
      this.finish(jobId, 'failed', null, err);
    }
  }
}

const isRowError = (e: unknown): e is RowError => !!e && typeof e === 'object' && !(e instanceof Error) && typeof (e as RowError).code === 'string' && typeof (e as RowError).hint === 'string';
/** Any other failure: a row with the (redacted, cut) text, never a raw stack. */
const internal = (e: unknown): RowError => ({ code: 'internal_error', message: `the publish stopped on a server error: ${String((e as Error)?.message ?? e).slice(0, 200)}`, hint: 'Publish again; if it repeats, look at the server log.', details: {} });
