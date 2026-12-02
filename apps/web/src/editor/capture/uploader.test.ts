/**
 * The upload queue of one take (uploader.ts) against a FAKE recording API (labelled stand-in, tests only: it records every call, holds
 * the parts it accepted and answers as scripted). No server, no network. The backlog check (plan check 14, cut from the proof by the
 * verifier) is a unit test here, with bounds passed as the test-only limits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordingCreateBody, RecordingFinishBody } from '@pulseframe/core';
import { RECORDING_LIMITS } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import type { RecordingApiPort } from './capture.contract.ts';
import { classifyUploadError, createUploader, type UploaderEvent } from './uploader.ts';

// ---------- labelled stand-in: the recording routes ----------
type Script = (call: { seq: number; size: number; attempt: number }) => Error | { stopped?: true } | 'hold' | void;
function fakeApi(opts: { script?: Script; createFails?: Error[] } = {}) {
  const alives: (object | null)[] = [];
  const calls: string[] = [];
  const parts: { seq: number; bytes: Uint8Array }[] = [];
  const attempts = new Map<number, number>();
  const finishes: RecordingFinishBody[] = [];
  const held: (() => void)[] = [];
  const createFails = [...(opts.createFails ?? [])];
  const bytesOf = async (b: Blob | Uint8Array) => (b instanceof Uint8Array ? b : new Uint8Array(await b.arrayBuffer()));
  const api: RecordingApiPort = {
    async create(projectId, body) {
      calls.push(`create ${projectId} ${body.kind}`);
      const f = createFails.shift();
      if (f) throw f;
      return { recordingId: 'job_1', parts: 0, partBytes: 0 };
    },
    async part(id, seq, b) {
      const bytes = await bytesOf(b);
      const attempt = (attempts.get(seq) ?? 0) + 1;
      attempts.set(seq, attempt);
      calls.push(`part ${id} ${seq} ${bytes.byteLength}`);
      let r = opts.script?.({ seq, size: bytes.byteLength, attempt });
      if (r === 'hold') { await new Promise<void>((res) => held.push(res)); r = undefined; }
      if (r instanceof Error) throw r;
      parts.push({ seq, bytes });
      return { recordingId: id, seq, parts: parts.length, partBytes: parts.reduce((n, p) => n + p.bytes.byteLength, 0), ...(r?.stopped ? { stopped: { code: 'recording_cap_reached' as const, maxBytes: 10 } } : {}) };
    },
    async alive(id, b) { calls.push(`alive ${id}`); alives.push(b ?? null); return { recordingId: id, idleMs: 0 }; },
    async finish(id, body) {
      calls.push(`finish ${id}`);
      finishes.push(body);
      return { recordingId: id, importJob: { jobId: 'imp_1' } as never };
    },
    async discard(id) { calls.push(`discard ${id}`); return { recordingId: id, status: 'canceled' }; },
  };
  return { api, calls, parts, finishes, held, attempts, alives };
}
const body: RecordingCreateBody = { kind: 'screen', session: 'rec_abcdefgh12', mime: 'video/webm;codecs=vp9,opus', name: 'הקלטת מסך.webm', rate: { num: 30, den: 1 } };
const measured = { activeMs: 4000, startOffsetUs: 0 };
const bytes = (n: number, v = 1) => new Uint8Array(n).fill(v);
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function rig(o: { script?: Script; createFails?: Error[]; minPartBytes?: number; limits?: Parameters<typeof createUploader>[0]['limits']; body?: RecordingCreateBody } = {}) {
  const f = fakeApi(o);
  const events: UploaderEvent[] = [];
  const up = createUploader({ api: f.api, projectId: 'p1', body: o.body ?? body, onEvent: (e) => events.push(e), ...(o.minPartBytes !== undefined ? { minPartBytes: o.minPartBytes } : {}), ...(o.limits ? { limits: o.limits } : {}) });
  return { ...f, events, up };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the upload queue of one take', () => {
  it('create first, then the parts in order with one request in flight; finish sends parts/bytes as acknowledged plus the measured fields', async () => {
    let inFlight = 0, maxInFlight = 0;
    const r = rig({ script: () => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); queueMicrotask(() => inFlight--); } });
    r.up.push(bytes(100, 1)); r.up.push(bytes(50, 2)); r.up.push(new Blob([bytes(25, 3)]));
    const answer = await r.up.finish(measured);
    expect(r.calls[0]).toBe('create p1 screen');
    expect(r.calls.filter((c) => c.startsWith('part')).map((c) => Number(c.split(' ')[2]))).toEqual([...Array(r.parts.length).keys()]);
    expect(Buffer.concat(r.parts.map((p) => p.bytes))).toEqual(Buffer.concat([bytes(100, 1), bytes(50, 2), bytes(25, 3)]));
    expect(maxInFlight).toBe(1);
    expect(r.finishes).toEqual([{ ...measured, parts: r.parts.length, bytes: 175 }]);
    expect(answer?.importJob.jobId).toBe('imp_1');
    expect(r.up.savedBytes()).toBe(175);
    expect(r.up.backlogBytes()).toBe(0);
  });
  it('a network error is retried with backoff and the SAME bytes are resent; order is kept', async () => {
    const r = rig({ script: ({ seq, attempt }) => (seq === 0 && attempt < 3 ? new TypeError('fetch failed') : undefined) });
    r.up.push(bytes(10, 7));
    await flush();
    r.up.push(bytes(10, 8));
    await vi.advanceTimersByTimeAsync(500); // first backoff
    await vi.advanceTimersByTimeAsync(1000); // second backoff
    const done = r.up.finish(measured);
    await vi.advanceTimersByTimeAsync(10);
    await done;
    expect(r.attempts.get(0)).toBe(3);
    expect(r.parts.map((p) => [p.seq, p.bytes[0]])).toEqual([[0, 7], [1, 8]]);
    expect(r.finishes[0]!.parts).toBe(2);
  });
  it('part_busy (409) and 503 are retried; a final refusal (403) stops sending and finish says interrupted', async () => {
    const r = rig({ script: ({ seq, attempt }) => (seq === 0 && attempt === 1 ? new ApiFailure(409, 'part_busy', 'busy') : seq === 0 && attempt === 2 ? new ApiFailure(503, 'x', 'y') : seq === 1 ? new ApiFailure(403, 'not_your_recording', 'no') : undefined) });
    r.up.push(bytes(10));
    await vi.advanceTimersByTimeAsync(2000);
    r.up.push(bytes(10));
    await vi.advanceTimersByTimeAsync(100);
    expect(r.events.some((e) => e.kind === 'failed' && e.problem.kind === 'server' && e.problem.code === 'not_your_recording')).toBe(true);
    r.up.push(bytes(10)); // ignored: nothing more is sent
    await r.up.finish(measured);
    expect(r.parts.length).toBe(1);
    expect(r.finishes[0]).toEqual({ ...measured, interrupted: true, parts: 1, bytes: 10 });
  });
  it('401 (the owner\'s page session ended, e.g. a server restart) is retried, not final: once the person signs in again the take continues, and finish is retried too (integrator, after check 7 ran)', async () => {
    let parts401 = 2, finish401 = 1;
    const r = rig({ script: () => (parts401-- > 0 ? new ApiFailure(401, 'unauthorized', 'sign in') : undefined) });
    const fin = r.api.finish.bind(r.api);
    r.api.finish = async (id, b) => { if (finish401-- > 0) throw new ApiFailure(401, 'unauthorized', 'sign in'); return fin(id, b); };
    r.up.push(bytes(10));
    await vi.advanceTimersByTimeAsync(5000);
    expect(r.parts.length).toBe(1);
    expect(r.events.some((e) => e.kind === 'failed')).toBe(false);
    const done = r.up.finish(measured);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await done)?.importJob.jobId).toBe('imp_1');
    expect(r.finishes).toEqual([{ ...measured, parts: 1, bytes: 10 }]);
  });
  it('classifies the routes\' answers', () => {
    expect([new TypeError('x'), new ApiFailure(507, 'disk_full', ''), new ApiFailure(413, 'recording_cap_reached', ''), new ApiFailure(409, 'recording_closed', ''), new ApiFailure(409, 'part_busy', ''), new ApiFailure(500, 'e', ''), new ApiFailure(501, 'recording_not_built', ''), new ApiFailure(409, 'part_out_of_order', ''), new ApiFailure(429, 'r', ''), new ApiFailure(401, 'unauthorized', ''), new ApiFailure(403, 'not_your_recording', '')].map(classifyUploadError))
      .toEqual(['retry', 'disk', 'cap', 'closed', 'retry', 'retry', 'final', 'final', 'retry', 'retry', 'final']);
  });
  it('the server\'s stopped answer (the upload cap) ends the take: a stop event, no more parts, finish still called', async () => {
    const r = rig({ script: ({ seq }) => (seq === 1 ? { stopped: true } : undefined) });
    r.up.push(bytes(10)); await flush();
    r.up.push(bytes(10)); await flush();
    r.up.push(bytes(10)); await flush();
    expect(r.events).toContainEqual({ kind: 'stop', problem: { kind: 'cap-reached' } });
    await r.up.finish(measured);
    expect(r.parts.length).toBe(2);
    expect(r.finishes[0]).toEqual({ ...measured, parts: 2, bytes: 20 });
  });
  it('507 disk_full and 413 recording_cap_reached stop and keep (finish called with what arrived)', async () => {
    for (const [err, problem] of [[new ApiFailure(507, 'disk_full', 'full'), 'disk-full'], [new ApiFailure(413, 'recording_cap_reached', 'cap'), 'cap-reached']] as const) {
      const r = rig({ script: ({ seq }) => (seq === 1 ? err : undefined) });
      r.up.push(bytes(10)); await flush();
      r.up.push(bytes(10)); await flush();
      expect(r.events).toContainEqual({ kind: 'stop', problem: { kind: problem } });
      await r.up.finish(measured);
      expect([problem, r.finishes[0]]).toEqual([problem, { ...measured, parts: 1, bytes: 10 }]);
    }
  });
  it('recording_closed (the server ended it by its idle limit): failed, and finish is not sent', async () => {
    const r = rig({ script: () => new ApiFailure(409, 'recording_closed', 'the recording is already failed') });
    r.up.push(bytes(10)); await flush();
    expect(await r.up.finish(measured)).toBe(null);
    expect(r.finishes).toEqual([]);
    expect(r.events.some((e) => e.kind === 'failed')).toBe(true);
  });
  it('the heartbeat goes every heartbeatMs from create until finish', async () => {
    const r = rig();
    await flush();
    await vi.advanceTimersByTimeAsync(RECORDING_LIMITS.heartbeatMs * 2 + 10);
    expect(r.calls.filter((c) => c === 'alive job_1').length).toBe(2);
    await r.up.finish(measured);
    await vi.advanceTimersByTimeAsync(RECORDING_LIMITS.heartbeatMs * 3);
    expect(r.calls.filter((c) => c === 'alive job_1').length).toBe(2);
  });
  it('startOffsetUs goes in a heartbeat at once when it changes and in every later one (lead, after W1); none after finish', async () => {
    const r = rig();
    r.up.setStartOffsetUs(1500); // before create answered: sent once the take exists
    await flush();
    expect(r.alives).toEqual([{ startOffsetUs: 1500 }]);
    r.up.setStartOffsetUs(1500); // unchanged: nothing sent
    r.up.setStartOffsetUs(2750);
    await flush();
    expect(r.alives).toEqual([{ startOffsetUs: 1500 }, { startOffsetUs: 2750 }]);
    await vi.advanceTimersByTimeAsync(RECORDING_LIMITS.heartbeatMs + 10);
    expect(r.alives.at(-1)).toEqual({ startOffsetUs: 2750 });
    r.up.setStartOffsetUs(-1); r.up.setStartOffsetUs(1.5); // not a measurement: ignored
    const n = r.alives.length;
    await r.up.finish(measured);
    r.up.setStartOffsetUs(9);
    await flush();
    expect(r.alives.length).toBe(n);
  });
  it('the backlog (check 14 as a unit test): warn at the warn bound, warn-cleared when it drains, stop at the stop bound; the queue still drains', async () => {
    const r = rig({ script: () => 'hold', limits: { backlogWarnBytes: 100, backlogStopBytes: 300 } });
    r.up.push(bytes(60)); await flush();
    expect(r.events.filter((e) => e.kind === 'warn')).toEqual([]);
    r.up.push(bytes(60)); await flush(); // 120 unsent
    expect(r.events.filter((e) => e.kind === 'warn')).toEqual([{ kind: 'warn', problem: { kind: 'backlog-warn' } }]);
    r.up.push(bytes(200)); await flush(); // 320 unsent
    expect(r.events.filter((e) => e.kind === 'stop')).toEqual([{ kind: 'stop', problem: { kind: 'backlog-stop' } }]);
    expect(r.up.backlogBytes()).toBe(320);
    const done = r.up.finish(measured);
    while (r.held.length || r.parts.reduce((n, p) => n + p.bytes.byteLength, 0) < 320) { r.held.splice(0).forEach((f) => f()); await flush(); }
    await done;
    expect(r.events.some((e) => e.kind === 'warn-cleared')).toBe(true);
    expect(r.finishes[0]!.bytes).toBe(320);
  });
  it('voice: small PCM pushes are coalesced up to minPartBytes; finish flushes the rest; the create body carries pcm', async () => {
    const voice: RecordingCreateBody = { kind: 'voice', session: 'rec_abcdefgh12', mime: 'audio/wav', name: 'קול.wav', pcm: { sampleRate: 48000, channels: 1 } };
    const r = rig({ minPartBytes: 10_000, body: voice });
    await flush();
    for (let i = 0; i < 5; i++) { r.up.push(bytes(4096)); await flush(); }
    expect(r.parts.map((p) => p.bytes.byteLength)).toEqual([12_288]); // 3 blocks reach 10 000; the next 2 wait
    r.up.push(bytes(4096));
    await r.up.finish(measured);
    expect(r.parts.map((p) => p.bytes.byteLength)).toEqual([12_288, 12_288]);
    expect(r.calls[0]).toBe('create p1 voice');
  });
  it('a chunk larger than a part is split at partMaxBytes', async () => {
    const r = rig({ limits: { partMaxBytes: 64 } });
    r.up.push(bytes(150));
    await r.up.finish(measured);
    expect(r.parts.map((p) => p.bytes.byteLength)).toEqual([64, 64, 22]);
  });
  it('discard drops the queue and deletes on the server; nothing is finished', async () => {
    const r = rig({ script: () => 'hold' });
    r.up.push(bytes(10)); await flush();
    await r.up.discard();
    expect(r.calls).toContain('discard job_1');
    expect(r.up.backlogBytes()).toBe(10); // the part in flight is the server's to drop
    expect(await r.up.finish(measured)).toBe(null);
    expect(r.finishes).toEqual([]);
  });
  it('a create refused for good (501 recording_not_built) fails the take; a network error on create is retried', async () => {
    const bad = rig({ createFails: [new ApiFailure(501, 'recording_not_built', 'not built')] });
    await flush();
    expect(bad.events).toContainEqual({ kind: 'failed', problem: { kind: 'server', code: 'recording_not_built', message: 'not built' } });
    expect(await bad.up.finish(measured)).toBe(null);
    const flaky = rig({ createFails: [new TypeError('offline')] });
    flaky.up.push(bytes(5));
    await vi.advanceTimersByTimeAsync(600);
    await flaky.up.finish(measured);
    expect(flaky.parts.length).toBe(1);
  });
  it('while finishing, a part that keeps failing gives up after drainMaxAttempts and finish reports what was saved, interrupted', async () => {
    const f = fakeApi({ script: ({ seq }) => (seq === 1 ? new TypeError('offline') : undefined) });
    const events: UploaderEvent[] = [];
    const up = createUploader({ api: f.api, projectId: 'p1', body, onEvent: (e) => events.push(e), backoff: { firstMs: 1, maxMs: 1, drainMaxAttempts: 3 } });
    up.push(bytes(10)); await flush();
    up.push(bytes(10));
    const done = up.finish(measured);
    await vi.advanceTimersByTimeAsync(50);
    await done;
    expect(f.attempts.get(1)).toBe(3);
    expect(f.finishes[0]).toEqual({ ...measured, interrupted: true, parts: 1, bytes: 10 });
  });
});
