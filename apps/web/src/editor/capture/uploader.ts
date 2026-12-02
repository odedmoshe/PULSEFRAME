/**
 * «הקלטה» — the upload queue of ONE take (wave 8 capture; capture.contract.ts header "Chunks", verify C5/C6, core RECORDING_LIMITS).
 * BUILDER W2. The take's bytes go to the recording routes while the take runs, so a crash keeps what arrived:
 *  - `captureApi.create` first (POST …/recordings), then the parts in order (PUT …/parts/:seq), ONE request in flight, each part formed
 *    once and resent byte-for-byte on a retry (the server compares the sha256 of a resend, C5c);
 *  - network errors, 401 (the session ended: signing in again continues the take), 5xx (not 501/507), 408/429 and 409 part_busy are retried with backoff (0.5 s doubling to 8 s); while the take
 *    records there is no retry limit (the backlog bound is the guard); while finishing a part is tried at most `drainMaxAttempts` times;
 *  - a heartbeat every RECORDING_LIMITS.heartbeatMs (POST …/alive) from create until finish/discard, carrying the take's measured
 *    startOffsetUs once the engine knows it (setStartOffsetUs; sent at once when it changes, lead after W1: a take the server finishes
 *    by itself keeps it);
 *  - unsent bytes held in the page (queued + in flight) are the backlog: at backlogWarnBytes a 'warn' event (and 'warn-cleared' when it
 *    falls back under), at backlogStopBytes a 'stop' event (the engine stops recording and keeps the take; the queue still drains);
 *  - the server's `stopped` answer (the upload cap, C5d), 413 recording_cap_reached and 507 disk_full END the take: a 'stop' event, no
 *    more parts (the server keeps what arrived), finish is still called;
 *  - any other refusal is final: a 'failed' event; finish still reports what was saved, marked interrupted;
 *  - finish sends the measured fields with parts/bytes as the server acknowledged them.
 * The voice's parts are raw 16-bit PCM (story engine onBlock); its create body carries `pcm: { sampleRate, channels: 1 }` (the caller's).
 * Small pushes are coalesced up to `minPartBytes` (the voice: about one timeslice of PCM) so a part is not sent per 2048-sample block.
 */
import { RECORDING_LIMITS, type RecordingCreateBody, type RecordingFinishAnswer, type RecordingFinishBody } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import type { CaptureProblem, RecordingApiPort } from './capture.contract.ts';

export type UploaderEvent =
  | { kind: 'progress'; savedBytes: number; backlogBytes: number; parts: number }
  | { kind: 'warn'; problem: Extract<CaptureProblem, { kind: 'backlog-warn' }> }
  | { kind: 'warn-cleared' }
  /** the engine must stop recording and keep the take (the uploader goes on draining unless the server ended the take) */
  | { kind: 'stop'; problem: CaptureProblem }
  /** nothing more can be sent */
  | { kind: 'failed'; problem: CaptureProblem };

export interface UploaderOptions {
  api: RecordingApiPort;
  projectId: string;
  body: RecordingCreateBody;
  onEvent(e: UploaderEvent): void;
  /** coalesce pushes until this many bytes are queued before a part is sent (finish flushes the rest); default 0 */
  minPartBytes?: number;
  /** TEST/PROOF only (labelled): smaller bounds */
  limits?: Partial<Pick<typeof RECORDING_LIMITS, 'backlogWarnBytes' | 'backlogStopBytes' | 'heartbeatMs' | 'partMaxBytes'>>;
  backoff?: { firstMs?: number; maxMs?: number; drainMaxAttempts?: number };
}
export type MeasuredFinish = Omit<RecordingFinishBody, 'parts' | 'bytes'>;
export interface Uploader {
  recordingId(): string | null;
  push(bytes: Blob | Uint8Array): void;
  /** the take's measured startOffsetUs so far: sent in an immediate heartbeat when it changes and in every later one */
  setStartOffsetUs(us: number): void;
  /** drains, then POST …/finish; null when the take was never created or the server refused the finish (lastError says why) */
  finish(measured: MeasuredFinish): Promise<RecordingFinishAnswer | null>;
  /** «מחיקת ההקלטה»: the queue dropped, DELETE on the server */
  discard(): Promise<void>;
  savedBytes(): number;
  backlogBytes(): number;
  lastError(): unknown;
}

type Chunk = Blob | Uint8Array;
const sizeOf = (c: Chunk) => (c instanceof Uint8Array ? c.byteLength : c.size);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** How an error of the routes is handled. */
export function classifyUploadError(e: unknown): 'retry' | 'cap' | 'disk' | 'closed' | 'final' {
  if (!(e instanceof ApiFailure)) return 'retry'; // fetch's TypeError: the network
  if (e.status === 507) return 'disk';
  if (e.code === 'recording_cap_reached') return 'cap';
  if (e.code === 'recording_closed') return 'closed';
  // 401: the page's session ended (the owner's session lives in the server's memory: a server restart ends it). The take keeps
  // recording and its bytes wait in the page (the backlog bounds guard memory) until the person signs in again; then it continues.
  if (e.code === 'part_busy' || e.status === 401 || e.status === 408 || e.status === 429) return 'retry';
  if (e.status >= 500 && e.status !== 501) return 'retry';
  return 'final';
}
const serverProblem = (e: unknown): CaptureProblem => (e instanceof ApiFailure ? { kind: 'server', code: e.code, message: e.message } : { kind: 'server', code: 'network', message: String((e as Error)?.message ?? e) });

export function createUploader(o: UploaderOptions): Uploader {
  const warnAt = o.limits?.backlogWarnBytes ?? RECORDING_LIMITS.backlogWarnBytes;
  const stopAt = o.limits?.backlogStopBytes ?? RECORDING_LIMITS.backlogStopBytes;
  const heartbeatMs = o.limits?.heartbeatMs ?? RECORDING_LIMITS.heartbeatMs;
  const partMax = o.limits?.partMaxBytes ?? RECORDING_LIMITS.partMaxBytes;
  const minPart = Math.max(0, o.minPartBytes ?? 0);
  const firstMs = o.backoff?.firstMs ?? 500, maxMs = o.backoff?.maxMs ?? 8000, drainMax = o.backoff?.drainMaxAttempts ?? 20;

  let id: string | null = null;
  const queue: Chunk[] = [];
  let queued = 0;
  let inflight: { seq: number; part: Chunk; size: number } | null = null;
  let seq = 0, saved = 0;
  /** the server ended the take (cap, disk, closed) or a final refusal: nothing more is sent */
  let ended: 'cap' | 'disk' | 'closed' | 'final' | 'gave-up' | null = null;
  let discarded = false, flushing = false, pumping = false;
  let warned = false, stopSent = false;
  let heartbeat: ReturnType<typeof setInterval> | null = null;
  let error: unknown = null;
  let created: 'pending' | 'ok' | 'failed' = 'pending';
  let offsetUs: number | null = null;
  const beat = () => { if (id && !discarded && !flushing) void o.api.alive(id, offsetUs === null ? {} : { startOffsetUs: offsetUs }).catch(() => { /* the next part or heartbeat tries again */ }); };
  const drained: (() => void)[] = [];

  const backlog = () => queued + (inflight?.size ?? 0);
  const progress = () => o.onEvent({ kind: 'progress', savedBytes: saved, backlogBytes: backlog(), parts: seq });
  const checkBacklog = () => {
    const b = backlog();
    if (!warned && b >= warnAt) { warned = true; o.onEvent({ kind: 'warn', problem: { kind: 'backlog-warn' } }); }
    else if (warned && b < warnAt) { warned = false; o.onEvent({ kind: 'warn-cleared' }); }
    if (!stopSent && b >= stopAt) { stopSent = true; o.onEvent({ kind: 'stop', problem: { kind: 'backlog-stop' } }); }
  };
  const stopHeartbeat = () => { if (heartbeat !== null) { clearInterval(heartbeat); heartbeat = null; } };
  const settle = () => { if (idle()) for (const f of drained.splice(0)) f(); };
  const idle = () => discarded || ended !== null || (id !== null && !inflight && queued === 0) || (id === null && created === 'failed');
  const end = (why: NonNullable<typeof ended>, e: unknown) => {
    ended = why; error = e;
    if (why === 'cap') o.onEvent({ kind: 'stop', problem: { kind: 'cap-reached' } });
    else if (why === 'disk') o.onEvent({ kind: 'stop', problem: { kind: 'disk-full' } });
    else o.onEvent({ kind: 'failed', problem: serverProblem(e) });
    // the server keeps what arrived; the page no longer holds bytes it cannot send
    queue.length = 0; queued = 0; inflight = null;
    settle();
  };

  /** the next part: the queued chunks in order, at most partMax bytes (a larger chunk is split) */
  const formPart = (): Chunk => {
    const take: Chunk[] = [];
    let n = 0;
    while (queue.length && n < partMax) {
      const c = queue[0]!, s = sizeOf(c);
      if (n + s <= partMax) { take.push(c); n += s; queue.shift(); continue; }
      const cut = partMax - n;
      take.push(c.slice(0, cut)); n += cut;
      queue[0] = c.slice(cut);
    }
    queued -= n;
    if (take.length === 1) return take[0]!;
    if (take.every((c) => c instanceof Uint8Array)) {
      const out = new Uint8Array(n);
      let at = 0;
      for (const c of take as Uint8Array[]) { out.set(c, at); at += c.byteLength; }
      return out;
    }
    return new Blob(take as BlobPart[]);
  };

  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      let attempt = 0;
      while (!discarded && ended === null && id !== null) {
        if (!inflight) {
          if (queued === 0 || (queued < minPart && !flushing)) break;
          const part = formPart();
          inflight = { seq, part, size: sizeOf(part) };
          attempt = 0;
        }
        const p = inflight;
        try {
          const a = await o.api.part(id, p.seq, p.part);
          if (discarded || ended !== null) break;
          inflight = null;
          seq = p.seq + 1; saved += p.size;
          progress(); checkBacklog();
          if (a.stopped) { end('cap', null); break; }
        } catch (e) {
          if (discarded || ended !== null) break;
          const how = classifyUploadError(e);
          if (how !== 'retry') { end(how, e); break; }
          error = e;
          attempt++;
          if (flushing && attempt >= drainMax) { end('gave-up', e); break; }
          await sleep(Math.min(maxMs, firstMs * 2 ** Math.min(attempt - 1, 10)));
        }
      }
    } finally {
      pumping = false;
      settle();
    }
  };

  // create (retried like a part; a final refusal fails the take)
  void (async () => {
    for (let attempt = 1; !discarded; attempt++) {
      try {
        const a = await o.api.create(o.projectId, o.body);
        if (discarded) { void o.api.discard(a.recordingId).catch(() => { /* already gone */ }); return; }
        id = a.recordingId; created = 'ok';
        heartbeat = setInterval(beat, heartbeatMs);
        if (offsetUs !== null) beat();
        void pump();
        return;
      } catch (e) {
        error = e;
        const how = classifyUploadError(e);
        if (how !== 'retry' || (flushing && attempt >= drainMax)) {
          created = 'failed';
          o.onEvent({ kind: 'failed', problem: serverProblem(e) });
          queue.length = 0; queued = 0;
          settle();
          return;
        }
        await sleep(Math.min(maxMs, firstMs * 2 ** Math.min(attempt - 1, 10)));
      }
    }
  })();

  return {
    recordingId: () => id,
    push(bytes) {
      const s = sizeOf(bytes);
      if (discarded || ended !== null || created === 'failed' || s === 0) return;
      queue.push(bytes); queued += s;
      checkBacklog();
      progress();
      void pump();
    },
    setStartOffsetUs(us) {
      if (!Number.isSafeInteger(us) || us < 0 || us === offsetUs) return;
      offsetUs = us;
      beat();
    },
    async finish(measured) {
      flushing = true;
      void pump();
      if (!idle()) await new Promise<void>((r) => drained.push(r));
      stopHeartbeat();
      if (discarded || id === null) return null;
      if (ended === 'closed') return null; // the server finished the take by itself (idle limit)
      const interrupted = ended === 'final' || ended === 'gave-up' || measured.interrupted ? { interrupted: true as const } : {};
      // a finish that meets a retryable answer (the network, a restart, a session to sign in again) is tried again, at most drainMax times
      for (let attempt = 1; ; attempt++) {
        try {
          return await o.api.finish(id, { ...measured, ...interrupted, parts: seq, bytes: saved });
        } catch (e) {
          error = e;
          if (discarded || classifyUploadError(e) !== 'retry' || attempt >= drainMax) return null;
          await sleep(Math.min(maxMs, firstMs * 2 ** Math.min(attempt - 1, 10)));
        }
      }
    },
    async discard() {
      discarded = true;
      queue.length = 0; queued = 0;
      stopHeartbeat();
      settle();
      if (id) await o.api.discard(id).catch((e) => { error = e; });
    },
    savedBytes: () => saved,
    backlogBytes: backlog,
    lastError: () => error,
  };
}
