/**
 * «הקלטה» — the durable `recording` job (wave 8 capture; recordings/contract.ts header, verify C5–C7, plan §3.4). Precedent:
 * sources/job.ts (a .part in tmp/, free space every 64 MiB, the import job's id kept in the job row so a restart waits instead of
 * importing twice, orphan parts removed by importQueue.recover()).
 *
 *   recording  parts arrive in seq order, ONE writer per take (a second PUT while one is written: part_busy); each part is held in
 *              memory (≤ partMaxBytes), hashed, written at the acknowledged offset (header + partBytes; a crash between the write
 *              and the row update is cut back to what was acknowledged), fsynced, and only then counted in the row
 *   (finish)   the row's `finish` is written first, so a restart finishes what was asked; the file is cut to the acknowledged bytes
 *              (the voice: whole samples, RIFF sizes patched with pwrite at offset 0); hashed IN PLACE (one read)
 *   adopting   the hash is written to the row BEFORE the adopt; imports.adopt renames the part into the blob store and creates the
 *              import job in one synchronous step (idempotent per take: an import job naming this take is returned)
 *   imported   the import job's id in the row; the recording job succeeds with RecordingJobOutput
 * The row's input column holds RecordingJobInput (immutable fields and the stage record, one JSON) and is rewritten before each step.
 * Idle limit (C7): no part and no heartbeat for idleMs → finished as interrupted (with ≥ 1 part) or canceled (none). A restart leaves
 * open takes running with the idle limit re-armed from the restart, so the page's retrying queue continues the take.
 * Measured fields (startOffsetUs, voiceOver) are recorded as the page reported them (C11). A take finished by the idle limit, a
 * restart or the server's own stop keeps the last startOffsetUs the page sent in a heartbeat (lead, after W1; 0 when it sent none)
 * and is marked interrupted.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { RECORDING_JOB_TYPE, RECORDING_LIMITS, type RecordingAliveBody, type RecordingCreateAnswer, type RecordingCreateBody, type RecordingDiscardAnswer, type RecordingFinishAnswer, type RecordingFinishBody, type RecordingJobInput, type RecordingJobOutput, type RecordingPartAnswer, type RecordingRecord } from '@pulseframe/core';
import type { Readable } from 'node:stream';
import type { Principal } from '../auth.ts';
import { uploadCapFor } from '../importContracts.ts';
import { assertStorageRoom, freeDiskBytes } from '../storage.ts';
import { ApiError, type JobRow } from '../store.ts';
import { recordingError, type PartRequest, type RecordingsDeps } from './contract.ts';
import { patchWavFile, wavHeader } from './wav.ts';

const OPEN = new Set(['queued', 'running', 'cancel-requested']);
type Finish = NonNullable<RecordingJobInput['finish']>;

/** The part file of a take: `<tmp>/rec_<jobId>.part` (the import queue's recovery knows the pattern). */
export const recordingPartPath = (tmpDir: string, jobId: string): string => path.join(tmpDir, `rec_${jobId}.part`);

/** Reads a part body into memory, refusing past `max` bytes (413 part_too_large) and an aborted request (400 upload_incomplete). */
async function readPart(body: Readable, max: number, signal?: AbortSignal): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  try {
    for await (const c of body) {
      if (signal?.aborted) throw new ApiError(400, 'upload_incomplete', 'the part stopped before it all arrived; nothing was written', {}, 'Send the part again.');
      const b = Buffer.isBuffer(c) ? c : Buffer.from(c as Uint8Array);
      n += b.length;
      if (n > max) { body.destroy(); throw recordingError('partTooLarge', { maxBytes: max }, max); }
      chunks.push(b);
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    throw new ApiError(400, 'upload_incomplete', 'the part stopped before it all arrived; nothing was written', {}, 'Send the part again.');
  }
  return Buffer.concat(chunks, n);
}
async function sha256OfFile(file: string): Promise<string> {
  const h = createHash('sha256');
  for await (const c of fs.createReadStream(file)) h.update(c as Buffer);
  return h.digest('hex');
}

export class Recordings {
  private readonly busy = new Set<string>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** bytes (of partBytes) at which free space and the ceiling are checked next (C5e); unset = check at the next part */
  private readonly nextRoomAt = new Map<string, number>();
  private stopped = false;
  private readonly idleMs: number;
  private readonly freeBytes: (dir: string) => number | null;

  constructor(private readonly deps: RecordingsDeps) {
    this.idleMs = deps.test?.idleMs ?? RECORDING_LIMITS.idleMs;
    this.freeBytes = deps.test?.freeBytes ?? freeDiskBytes;
  }

  private get store() { return this.deps.store; }
  private part(jobId: string) { return recordingPartPath(this.store.tmpDir, jobId); }
  private headerOf(i: RecordingJobInput) { return i.kind === 'voice' ? RECORDING_LIMITS.wavHeaderBytes : 0; }
  private row(jobId: string): JobRow | null { try { return this.store.getJob(jobId); } catch { return null; } }
  /** Rewrites the stage record (the input column) before the step it names; a change of stage is also shown in the stage column. */
  private save(jobId: string, input: RecordingJobInput): void {
    const before = this.row(jobId);
    this.store.db.prepare('UPDATE jobs SET input = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(input), new Date().toISOString(), jobId);
    if (before && (before.input as RecordingJobInput).stage !== input.stage) this.store.updateJob(jobId, { stage: input.stage });
  }
  private lock(jobId: string): () => void {
    if (this.busy.has(jobId)) throw recordingError('busy', { recordingId: jobId });
    this.busy.add(jobId);
    return () => { this.busy.delete(jobId); };
  }
  private arm(jobId: string, ms = this.idleMs): void {
    this.disarm(jobId);
    if (this.stopped) return;
    const t = setTimeout(() => { void this.onIdle(jobId); }, Math.max(1, ms));
    t.unref?.();
    this.timers.set(jobId, t);
  }
  private disarm(jobId: string): void { const t = this.timers.get(jobId); if (t) clearTimeout(t); this.timers.delete(jobId); }
  /** Why a part, heartbeat or finish meets a closed take: the cap (413), else recording_closed. */
  private closedError(row: JobRow): ApiError {
    const i = row.input as RecordingJobInput;
    if (i.finish?.reason === 'recording_cap_reached') { const max = uploadCapFor(this.deps.cfg); return recordingError('capReached', { recordingId: row.id, maxBytes: max }, max); }
    if (i.finish?.reason === 'disk_full') return recordingError('diskFull', { recordingId: row.id, kept: true });
    return recordingError('closed', { recordingId: row.id, status: row.status }, row.status);
  }
  /** A take the SERVER stopped (the upload cap or a full disk) that still waits for the page's finish (lead, after W2). */
  private serverStopped(row: JobRow): boolean {
    const i = row.input as RecordingJobInput;
    return row.status === 'running' && i.stage === 'recording' && (i.finish?.reason === 'recording_cap_reached' || i.finish?.reason === 'disk_full');
  }
  /**
   * The server ends the take (cap or full disk) and keeps what arrived: the reason is written now, the page's finish brings its
   * measurements (startOffsetUs, activeMs, surface) and the take is imported then; without a finish the idle limit imports it.
   */
  private stopTake(jobId: string, input: RecordingJobInput, reason: 'recording_cap_reached' | 'disk_full'): void {
    this.save(jobId, { ...input, lastSeenAt: Date.now(), finish: { activeMs: null, startOffsetUs: input.lastStartOffsetUs ?? 0, interrupted: true, reason } });
    this.arm(jobId);
  }
  private assertOpen(row: JobRow): RecordingJobInput {
    const i = row.input as RecordingJobInput;
    if (row.status !== 'running' || i.stage !== 'recording' || i.finish) throw this.closedError(row);
    return i;
  }

  // ------------------------------------------------------------------------------------------------ the routes' runtime
  create(p: Principal, projectId: string, body: RecordingCreateBody): RecordingCreateAnswer {
    const input: RecordingJobInput = {
      kind: body.kind, session: body.session, mime: body.mime, name: body.name,
      ...(body.rate && body.kind !== 'voice' ? { rate: { ...body.rate } } : {}),
      ...(body.pcm ? { pcm: { ...body.pcm } } : {}),
      stage: 'recording', parts: 0, partBytes: 0, lastSeq: null, lastSha256: null, lastSeenAt: Date.now(),
    };
    const row = this.store.createJob(projectId, RECORDING_JOB_TYPE, p.actor, input);
    try {
      fs.mkdirSync(this.store.tmpDir, { recursive: true });
      fs.writeFileSync(this.part(row.id), body.kind === 'voice' ? wavHeader(0, body.pcm!.sampleRate) : Buffer.alloc(0), { mode: 0o600, flag: 'wx' });
    } catch (e: any) {
      this.store.updateJob(row.id, { status: 'canceled', stage: null, error: { code: 'internal_error', message: 'the recording file could not be made', status: 500 } });
      if (e?.code === 'ENOSPC') throw recordingError('diskFull', { recordingId: row.id });
      throw e;
    }
    this.store.updateJob(row.id, { status: 'running', stage: 'recording' });
    this.arm(row.id);
    return { recordingId: row.id, parts: 0, partBytes: 0 };
  }

  async putPart(_p: Principal, job: JobRow, part: PartRequest): Promise<RecordingPartAnswer> {
    const unlock = this.lock(job.id);
    try {
      let input = this.assertOpen(this.store.getJob(job.id));
      const buf = await readPart(part.body, RECORDING_LIMITS.partMaxBytes, part.signal);
      if (buf.length === 0) throw new ApiError(400, 'empty_upload', 'the part is empty', {}, 'Send the part with its bytes.');
      input = this.assertOpen(this.store.getJob(job.id)); // a discard may have come while the body arrived
      const sha = createHash('sha256').update(buf).digest('hex');
      const answer = (extra: Partial<RecordingPartAnswer> = {}): RecordingPartAnswer => ({ recordingId: job.id, seq: part.seq, parts: input.parts, partBytes: input.partBytes, ...extra });
      if (input.lastSeq !== null && part.seq === input.lastSeq) {
        if (sha !== input.lastSha256) throw recordingError('resendDiffers', { recordingId: job.id, seq: part.seq }, part.seq);
        input = { ...input, lastSeenAt: Date.now() };
        this.save(job.id, input);
        this.arm(job.id);
        return answer({ resent: true });
      }
      if (part.seq !== input.parts) throw recordingError('outOfOrder', { recordingId: job.id, expected: input.parts, seq: part.seq }, input.parts);
      const header = this.headerOf(input);
      // the upload cap (C5d; guarded mode 2 GiB): a part that would pass it is not written; the take is finished and kept
      const cap = uploadCapFor(this.deps.cfg);
      if (header + input.partBytes + buf.length > cap) {
        if (input.parts === 0) { this.close(job.id, 'canceled'); throw recordingError('capReached', { recordingId: job.id, maxBytes: cap, kept: false }, cap); }
        this.stopTake(job.id, input, 'recording_cap_reached');
        return answer({ stopped: { code: 'recording_cap_reached', maxBytes: cap } });
      }
      // free space and the storage ceiling, at the first part and then every roomCheckEveryBytes (C5e, as sources/job.ts)
      const after = input.partBytes + buf.length;
      if (after >= (this.nextRoomAt.get(job.id) ?? 0)) {
        this.nextRoomAt.set(job.id, after + RECORDING_LIMITS.roomCheckEveryBytes);
        const window = Math.max(buf.length, RECORDING_LIMITS.roomCheckEveryBytes);
        const free = this.freeBytes(this.store.dataDir);
        let full: Record<string, unknown> | null = free !== null && Number.isFinite(free) && free - this.deps.cfg.importReserveBytes < window ? { freeBytes: free, reserveBytes: this.deps.cfg.importReserveBytes, neededBytes: window } : null;
        if (!full) { try { assertStorageRoom(this.store, window, 'record into the project'); } catch (e) { if (e instanceof ApiError) full = { ceiling: e.details }; else throw e; } }
        if (full) return await this.diskFull(job.id, input, full);
      }
      try {
        const fd = fs.openSync(this.part(job.id), 'r+');
        try {
          fs.ftruncateSync(fd, header + input.partBytes); // anything past what was acknowledged (a crash mid-part) goes
          let off = 0;
          while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off, header + input.partBytes + off);
          fs.fsyncSync(fd);
        } finally { fs.closeSync(fd); }
      } catch (e: any) {
        if (e?.code === 'ENOSPC') return await this.diskFull(job.id, input, { enospc: true });
        if (e?.code === 'ENOENT') throw this.closedError(this.store.getJob(job.id)); // discarded meanwhile
        throw e;
      }
      const now = this.store.getJob(job.id);
      if (now.status !== 'running') throw this.closedError(now);
      input = { ...input, parts: input.parts + 1, partBytes: after, lastSeq: part.seq, lastSha256: sha, lastSeenAt: Date.now() };
      this.save(job.id, input);
      this.arm(job.id);
      if (header + after >= cap) {
        this.stopTake(job.id, input, 'recording_cap_reached');
        return answer({ stopped: { code: 'recording_cap_reached', maxBytes: cap } });
      }
      return answer();
    } finally { unlock(); }
  }
  /** A full disk ends the take and keeps what arrived (507 disk_full; C5e, plan «מה שהוקלט עד כאן נשמר»). */
  private async diskFull(jobId: string, input: RecordingJobInput, details: Record<string, unknown>): Promise<never> {
    if (input.parts > 0) this.stopTake(jobId, input, 'disk_full');
    else this.close(jobId, 'canceled');
    throw recordingError('diskFull', { recordingId: jobId, kept: input.parts > 0, ...details });
  }

  alive(_p: Principal, job: JobRow, body: RecordingAliveBody = {}) {
    const row = this.store.getJob(job.id);
    const input = this.assertOpen(row);
    this.save(job.id, { ...input, lastSeenAt: Date.now(), ...(body.startOffsetUs !== undefined ? { lastStartOffsetUs: body.startOffsetUs } : {}) });
    this.arm(job.id);
    return { recordingId: job.id, idleMs: this.idleMs };
  }

  async finish(_p: Principal, job: JobRow, body: RecordingFinishBody): Promise<RecordingFinishAnswer> {
    const unlock = this.lock(job.id);
    try {
      const row = this.store.getJob(job.id);
      const prev = row.input as RecordingJobInput;
      // a repeated finish after the take was imported answers the same import (the page's retry after a lost answer)
      if (row.status === 'succeeded' && prev.importJobId && this.deps.imports) {
        const out = row.output as RecordingJobOutput | null;
        return { recordingId: job.id, importJob: this.deps.imports.view(this.store.getJob(prev.importJobId)), ...(out?.interrupted ? { interrupted: true as const } : {}) };
      }
      const stoppedBy = this.serverStopped(row) ? prev.finish!.reason : undefined;
      const input = stoppedBy ? prev : this.assertOpen(row);
      if (input.kind !== 'screen' && (body.surface !== undefined || body.computerSound !== undefined)) throw new ApiError(400, 'invalid_request', 'only a screen recording reports its surface and computer sound');
      if (input.kind !== 'voice' && body.voiceOver !== undefined) throw new ApiError(400, 'invalid_request', 'only a voice recording is a voice-over');
      if (input.parts === 0) {
        this.close(job.id, 'canceled');
        if (body.parts > 0) throw recordingError('partsMissing', { recordingId: job.id, sent: body.parts, held: 0 }, body.parts);
        throw recordingError('empty', { recordingId: job.id, kind: input.kind });
      }
      if (!this.deps.imports) throw new ApiError(503, 'imports_unavailable', 'the import queue is not running in this server', {}, 'The take is kept; finish it again once the server runs its import queue.');
      // after the server's own stop the page may count the part that was refused: that is not a missing part
      const missing = stoppedBy ? body.parts < input.parts : body.parts !== input.parts || body.bytes !== input.partBytes;
      const interrupted = missing || body.interrupted === true || stoppedBy !== undefined;
      const fin: Finish = {
        activeMs: body.activeMs, startOffsetUs: body.startOffsetUs,
        ...(body.surface !== undefined ? { surface: body.surface } : {}), ...(body.computerSound !== undefined ? { computerSound: body.computerSound } : {}),
        ...(body.voiceOver ? { voiceOver: body.voiceOver } : {}),
        ...(interrupted ? { interrupted: true as const, reason: stoppedBy ?? (missing ? 'parts_missing' as const : 'page' as const) } : {}),
      };
      const importJob = await this.finalize(job.id, fin);
      return { recordingId: job.id, importJob: this.deps.imports.view(importJob), ...(interrupted ? { interrupted: true as const } : {}), ...(missing ? { missing: { sent: body.parts, held: input.parts } } : {}) };
    } finally { unlock(); }
  }

  discard(_p: Principal, job: JobRow): RecordingDiscardAnswer {
    return { recordingId: job.id, status: this.cancelTake(job.id) === 'canceled' ? 'canceled' : 'already-finished' };
  }
  cancel(_p: Principal, job: JobRow) {
    const outcome = this.cancelTake(job.id);
    return { jobId: job.id, status: this.store.getJob(job.id).status, outcome };
  }
  /** Discard: the part removed, the job canceled, nothing imported. A take already being adopted or imported is left to finish. */
  private cancelTake(jobId: string): 'canceled' | 'already-finished' {
    const row = this.store.getJob(jobId);
    const i = row.input as RecordingJobInput;
    if (!OPEN.has(row.status) || i.stage !== 'recording' || (i.finish && !this.serverStopped(row))) return 'already-finished';
    this.close(jobId, 'canceled');
    return 'canceled';
  }
  private close(jobId: string, status: 'canceled'): void {
    this.disarm(jobId);
    this.nextRoomAt.delete(jobId);
    this.store.updateJob(jobId, { status, stage: null, error: { code: 'canceled', message: 'the recording was discarded; nothing was imported', status: 409 } });
    try { fs.rmSync(this.part(jobId), { force: true }); } catch { /* busy (Windows): importQueue.recover() removes it */ }
  }

  // ------------------------------------------------------------------------------------------------ finishing (shared)
  /** Builds the asset's record from the job and its finish (what the page reported, C11). */
  private recordOf(i: RecordingJobInput, f: Finish): RecordingRecord {
    return {
      kind: i.kind, session: i.session, mime: i.mime,
      ...(i.rate && i.kind !== 'voice' ? { rate: { ...i.rate } } : {}),
      startOffsetUs: f.startOffsetUs,
      ...(f.interrupted ? { interrupted: true as const } : {}),
      ...(i.kind === 'screen' && f.surface ? { surface: f.surface } : {}),
      ...(i.kind === 'screen' && f.computerSound !== undefined ? { computerSound: f.computerSound } : {}),
      ...(i.kind === 'voice' && f.voiceOver ? { voiceOver: f.voiceOver } : {}),
    };
  }
  /**
   * The finish of a take, from wherever it is (also the restart's continuation): `finish` written → the file cut to what was
   * acknowledged (voice: RIFF patched) → hashed in place → stage 'adopting' with the hash written → imports.adopt → stage 'imported'
   * → the recording job succeeds. Returns the import job's row.
   */
  private async finalize(jobId: string, fin: Finish | null): Promise<JobRow> {
    const imports = this.deps.imports;
    if (!imports) throw new ApiError(503, 'imports_unavailable', 'the import queue is not running in this server', {}, 'The take is kept; it is imported once the server runs its import queue.');
    this.disarm(jobId);
    let input = this.store.getJob(jobId).input as RecordingJobInput;
    if (input.stage === 'recording') {
      if (fin) { input = { ...input, finish: fin }; this.save(jobId, input); }
      const file = this.part(jobId);
      const header = this.headerOf(input);
      fs.truncateSync(file, header + input.partBytes);
      if (input.kind === 'voice') patchWavFile(file, input.pcm?.sampleRate ?? 48_000);
      else { const fd = fs.openSync(file, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
      const hash = `sha256:${await sha256OfFile(file)}`;
      input = { ...input, stage: 'adopting', adoptHash: hash };
      this.save(jobId, input);
    }
    if (input.stage === 'adopting') {
      const row = this.store.getJob(jobId);
      const file = this.part(jobId);
      const hash = input.adoptHash!;
      const sizeOf = (f: string) => { try { return fs.statSync(f).size; } catch { return -1; } };
      const byteSize = sizeOf(file) >= 0 ? sizeOf(file) : sizeOf(this.store.blobPath(hash));
      const f = input.finish ?? { activeMs: null, startOffsetUs: input.lastStartOffsetUs ?? 0, interrupted: true as const, reason: 'idle' as const };
      const imp = imports.adopt({ projectId: row.projectId, actor: row.actor, path: file, hash, byteSize, name: input.name, batchId: input.session, recording: { record: this.recordOf(input, f), recordingJobId: jobId, activeMs: f.activeMs } });
      input = { ...input, stage: 'imported', importJobId: imp.id };
      this.save(jobId, input);
    }
    const out: RecordingJobOutput = { importJobId: input.importJobId!, ...(input.finish?.interrupted ? { interrupted: true as const } : {}) };
    this.nextRoomAt.delete(jobId);
    if (this.store.getJob(jobId).status !== 'succeeded') this.store.updateJob(jobId, { status: 'succeeded', stage: 'imported', output: out });
    return this.store.getJob(input.importJobId!);
  }

  /** The idle limit (C7): a take with no part and no heartbeat for idleMs is finished as interrupted (≥ 1 part) or canceled. */
  private async onIdle(jobId: string): Promise<void> {
    this.timers.delete(jobId);
    if (this.stopped) return;
    const row = this.row(jobId);
    if (!row || row.status !== 'running') return;
    const i = row.input as RecordingJobInput;
    if (i.stage !== 'recording' || (i.finish && !this.serverStopped(row))) return;
    if (this.busy.has(jobId)) return this.arm(jobId); // a part is being written: not idle
    const since = Date.now() - i.lastSeenAt;
    if (since < this.idleMs) return this.arm(jobId, this.idleMs - since);
    if (i.parts === 0) { this.close(jobId, 'canceled'); return; }
    this.busy.add(jobId);
    try { await this.finalize(jobId, i.finish ? null : { activeMs: null, startOffsetUs: i.lastStartOffsetUs ?? 0, interrupted: true, reason: 'idle' }); } catch { /* the row stays running; recovery or the next start finishes it */ } finally { this.busy.delete(jobId); }
  }

  /**
   * Restart recovery (C7; index.ts after imports.recover()): open takes still 'recording' continue (the idle limit re-armed from
   * now, lastSeenAt reset so the page's retrying queue has the whole window); a take whose finish was asked, or which was being
   * adopted, is finished (the adopt is idempotent per take); 'imported' succeeds. Returns how many takes are open.
   */
  recover(): number {
    let open = 0;
    for (const row of this.store.openJobs(RECORDING_JOB_TYPE)) {
      const i = row.input as RecordingJobInput;
      if (row.status === 'cancel-requested') { this.close(row.id, 'canceled'); continue; }
      if (i.stage === 'recording' && !i.finish) {
        if (!fs.existsSync(this.part(row.id))) { this.close(row.id, 'canceled'); continue; }
        if (row.status !== 'running') this.store.updateJob(row.id, { status: 'running' });
        this.save(row.id, { ...i, lastSeenAt: Date.now() });
        this.arm(row.id);
        open++;
        continue;
      }
      if (!this.deps.imports) continue;
      this.busy.add(row.id);
      void this.finalize(row.id, null).catch(() => { /* left running; the next start tries again */ }).finally(() => this.busy.delete(row.id));
    }
    return open;
  }
  stop(): void {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }
}
