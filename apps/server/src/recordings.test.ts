/**
 * «הקלטה» — the recordings runtime and the import queue's recording branch (wave 8 capture; plan check 1 server half, checks 2, 3, 6, 7
 * as server behaviour; verify C1, C2, C5–C7). The runtime is driven directly (no port) with the REAL import queue, real ffmpeg and
 * ffprobe, and fixtures made here and deleted. Labelled stand-ins: free disk space (`free.bytes`, never the machine's own) and the
 * thumbnail maker (a counting stub). The routes end to end are recordingsRoutes.test.ts.
 */
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RECORDING_API, RECORDING_CONFORM_RECIPE, RECORDING_JOB_TYPE, RECORDING_LIMITS, recordingConformNeedBytes, type Asset, type RecordingConformReading, type RecordingCreateBody, type RecordingJobInput } from '@pulseframe/core';
import { dictionaries } from '../../../packages/i18n/src/index.ts';
import type { Principal } from './auth.ts';
import { loadConfig, type Config } from './config.ts';
import { Governance } from './governance.ts';
import type { ImportQueue } from './importContracts.ts';
import { createImportQueue } from './importQueue.ts';
import { conformArgs, gridFits, NeedsConform, remainingSeconds } from './ingest.ts';
import { FifoComputeLane } from './lane.ts';
import { recordingPartPath } from './recordings/job.ts';
import { createRecordingsRuntime, RECORDINGS_RUNTIME_BUILT } from './recordings/runtime.ts';
import type { RecordingsRuntime } from './recordings/contract.ts';
import { wavHeader } from './recordings/wav.ts';
import { ApiError, Store, type JobRow } from './store.ts';

const GiB = 1024 ** 3;
const MiB = 1024 ** 2;
let root = '';
const dirs: string[] = [];
const ff = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 28 });
const owner: Principal = { actor: 'user:local', kind: 'user', scopes: ['observe', 'edit'] } as Principal;
const fx: Record<string, string> = {};
const until = async (cond: () => boolean, ms = 60_000) => { const t = Date.now(); while (!cond()) { if (Date.now() - t > ms) throw new Error('timed out waiting'); await new Promise((r) => setTimeout(r, 20)); } };
const errOf = async (p: Promise<unknown> | (() => unknown)): Promise<string> => {
  try { await (typeof p === 'function' ? p() : p); } catch (e) { return e instanceof ApiError ? `${e.status} ${e.code}` : `other: ${e}`; }
  return 'ok';
};

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-rec-fx-'));
  // a variable-rate screen take: testsrc2 with every third frame dropped (frames on change, as a screen grab), Matroska/H.264 + Opus
  fx.vfr = path.join(root, 'vfr.mkv');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '2', '-map', '0:v', '-map', '1:a', '-vf', "select='mod(n\\,3)'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'libopus', fx.vfr]);
  // a constant 25 fps camera take (WebM/VP8), no sound
  fx.cam25 = path.join(root, 'cam25.webm');
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=160x120:rate=25', '-t', '2', '-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '200k', fx.cam25]);
}, 120_000);
afterAll(() => { for (const d of [...dirs, root]) fs.rmSync(d, { recursive: true, force: true }); });

interface World { dir: string; store: Store; cfg: Config; queue: ImportQueue; rt: RecordingsRuntime; pid: string; free: { bytes: number | null }; spawned: string[][]; freeCalls: { n: number } }
function world(opts: { cfg?: Partial<Config>; idleMs?: number; store?: Store; dir?: string; free?: { bytes: number | null } } = {}): World {
  const dir = opts.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'pf-rec-w-'));
  if (!opts.dir) dirs.push(dir);
  const store = opts.store ?? new Store(dir);
  const cfg = { ...loadConfig({}), dataDir: dir, port: 0, importReserveBytes: 2 * GiB, ...opts.cfg } as Config;
  const free = opts.free ?? { bytes: 100 * GiB as number | null };
  const spawned: string[][] = [];
  const freeCalls = { n: 0 };
  const queue = createImportQueue({
    store, lane: new FifoComputeLane(), maxUploadBytes: GiB, reserveBytes: cfg.importReserveBytes, homeZone: 'Asia/Jerusalem',
    derivatives: { ensure: () => [] }, // labelled stub: thumbnails are not under test
    freeBytes: () => free.bytes, // labelled stand-in: free disk space
    spawnFfmpeg: (args) => { spawned.push(args); return spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] }); },
  });
  const rt = createRecordingsRuntime({ cfg, store, gov: new Governance(store), imports: queue, test: { idleMs: opts.idleMs ?? 60_000, freeBytes: () => { freeCalls.n++; return free.bytes; } } });
  const pid = opts.store ? '' : store.createProject({ name: 'rec' }).doc.id;
  return { dir, store, cfg, queue, rt, pid, free, spawned, freeCalls };
}
const close = async (w: World) => { w.rt.stop(); await w.queue.stop(); w.store.close(); };
const SCREEN: RecordingCreateBody = { kind: 'screen', session: 'rec_session0001', mime: 'video/x-matroska;codecs=avc1,opus', rate: { num: 30, den: 1 }, name: 'הקלטת מסך.mkv' };
const VOICE: RecordingCreateBody = { kind: 'voice', session: 'rec_session0001', mime: 'audio/wav', name: 'הקלטת קול.wav', pcm: { sampleRate: 48000, channels: 1 } };
const job = (w: World, id: string): JobRow => w.store.getJob(id);
const inputOf = (w: World, id: string) => job(w, id).input as RecordingJobInput;
const put = (w: World, id: string, seq: number, bytes: Buffer | Readable) => w.rt.putPart(owner, job(w, id), { seq, body: Buffer.isBuffer(bytes) ? Readable.from([bytes]) : bytes, declaredBytes: Buffer.isBuffer(bytes) ? bytes.length : null });
const slices = (file: string, n: number): Buffer[] => { const b = fs.readFileSync(file); const size = Math.ceil(b.length / n); return Array.from({ length: n }, (_, i) => b.subarray(i * size, Math.min(b.length, (i + 1) * size))).filter((x) => x.length); };
const sha = (b: Buffer) => `sha256:${createHash('sha256').update(b).digest('hex')}`;
const assetOf = (w: World, importJobId: string): Asset => w.store.getProject(w.pid).doc.assets[(job(w, importJobId).output as { assetId: string }).assetId]!;

describe('the recordings runtime (check 1, verify C5–C7)', () => {
  it('is built', () => expect(RECORDINGS_RUNTIME_BUILT).toBe(true));

  it('parts in order; a resend with the same sha256 writes nothing; other bytes part_resend_differs; out of order 409 with expected; finish ADOPTS the part (the blob is the renamed part file) and the import conforms it with conform-rec-1 at the panel\'s rate', async () => {
    const w = world();
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      const part = recordingPartPath(w.store.tmpDir, id);
      expect(fs.statSync(part).mode & 0o777).toBe(0o600);
      expect(job(w, id)).toMatchObject({ type: RECORDING_JOB_TYPE, status: 'running', actor: 'user:local' });
      const s = slices(fx.vfr!, 3);
      expect((await put(w, id, 0, s[0]!)).parts).toBe(1);
      const resent = await put(w, id, 0, s[0]!);
      expect([resent.resent, resent.parts, fs.statSync(part).size]).toEqual([true, 1, s[0]!.length]);
      expect(await errOf(put(w, id, 0, s[1]!))).toBe(`409 ${RECORDING_API.resendDiffers.code}`);
      try { await put(w, id, 2, s[2]!); expect.unreachable(); } catch (e) { expect([(e as ApiError).code, (e as ApiError).details.expected]).toEqual([RECORDING_API.outOfOrder.code, 1]); }
      await put(w, id, 1, s[1]!); await put(w, id, 2, s[2]!);
      const whole = fs.readFileSync(fx.vfr!);
      expect(sha(fs.readFileSync(part))).toBe(sha(whole));
      const inode = fs.statSync(part).ino;
      const fin = await w.rt.finish(owner, job(w, id), { parts: 3, bytes: whole.length, activeMs: 9000, startOffsetUs: 700_000, surface: 'monitor', computerSound: true });
      expect(fin.interrupted).toBeUndefined();
      expect(fs.existsSync(part)).toBe(false);
      expect(fs.statSync(w.store.blobPath(sha(whole))).ino).toBe(inode); // no second copy: a rename
      expect(job(w, id)).toMatchObject({ status: 'succeeded', output: { importJobId: fin.importJob.jobId } });
      expect(inputOf(w, id)).toMatchObject({ stage: 'imported', adoptHash: sha(whole), importJobId: fin.importJob.jobId });
      const imp = await w.queue.wait(fin.importJob.jobId);
      expect(imp.status, JSON.stringify(imp.error)).toBe('succeeded');
      const a = assetOf(w, imp.id);
      expect(a.provenance.upload?.recording).toEqual({ kind: 'screen', session: SCREEN.session, mime: SCREEN.mime, rate: { num: 30, den: 1 }, startOffsetUs: 700_000, surface: 'monitor', computerSound: true });
      expect(a.provenance.importedBy).toBe('user:local');
      expect(a.conform?.reasons).toContain('variable-frame-rate');
      expect(a.conform?.frameMapping).toBe('cfr-nearest-timestamp');
      expect(a.conform?.method).toContain('veryfast');
      expect(a.conform?.method).toContain(RECORDING_CONFORM_RECIPE); // the asset's conform record names the recipe (integrator: the proof reads it)
      // the record keeps the original's probed duration (≈ 2 s), never the page's wall time (9 s, progress and timeout only; integrator)
      expect(a.conform?.original.durationSeconds).toBeLessThan(3);
      expect(a.video?.frameRate).toEqual({ num: 30, den: 1 });
      expect(a.name).toBe('הקלטת מסך.mkv');
      expect((imp.output as { recipe: string }).recipe).toBe(RECORDING_CONFORM_RECIPE);
      const reading = (imp.output as { recordingConform: RecordingConformReading }).recordingConform;
      expect(reading).toMatchObject({ rate: { num: 30, den: 1 }, recipe: RECORDING_CONFORM_RECIPE, gridFit: false }); // every third frame missing: not on one grid with one packet per slot
      expect(reading.packets).toBe(40);
      expect(w.spawned.some((a) => a.includes('veryfast'))).toBe(true);
      // a repeated finish answers the same import; a part after the finish is recording_closed
      expect((await w.rt.finish(owner, job(w, id), { parts: 3, bytes: whole.length, activeMs: 9000, startOffsetUs: 700_000 })).importJob.jobId).toBe(imp.id);
      expect(await errOf(put(w, id, 3, s[0]!))).toBe(`409 ${RECORDING_API.closed.code}`);
    } finally { await close(w); }
  }, 120_000);

  it('one writer per recording: a second PUT while one is written is 409 part_busy; a part past partMaxBytes is 413', async () => {
    const w = world();
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      const slow = new PassThrough();
      const first = put(w, id, 0, slow);
      slow.write(Buffer.alloc(10, 1));
      expect(await errOf(put(w, id, 0, Buffer.alloc(10, 1)))).toBe(`409 ${RECORDING_API.busy.code}`);
      expect(await errOf(w.rt.finish(owner, job(w, id), { parts: 1, bytes: 10, activeMs: 1, startOffsetUs: 0 }))).toBe(`409 ${RECORDING_API.busy.code}`);
      slow.end(Buffer.alloc(10, 2));
      expect((await first).partBytes).toBe(20);
      const big = Readable.from((function* () { for (let i = 0; i < 33; i++) yield Buffer.alloc(MiB); })());
      expect(await errOf(put(w, id, 1, big))).toBe(`413 ${RECORDING_API.partTooLarge.code}`);
      expect(inputOf(w, id).partBytes).toBe(20);
    } finally { await close(w); }
  });

  it('the upload cap (guarded mode; scaled to 100 bytes here) finishes and keeps the take: the part that would pass it answers stopped, later parts 413 recording_cap_reached, the page\'s finish imports what arrived with its measurements', async () => {
    const w = world({ cfg: { maxUploadBytes: 100, maxUploadBytesSet: true } });
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, id, 0, Buffer.alloc(60, 1));
      const r = await put(w, id, 1, Buffer.alloc(60, 2));
      expect(r.stopped).toEqual({ code: 'recording_cap_reached', maxBytes: 100 });
      expect(inputOf(w, id).finish).toMatchObject({ interrupted: true, reason: 'recording_cap_reached' });
      expect(await errOf(put(w, id, 2, Buffer.alloc(10)))).toBe(`413 ${RECORDING_API.capReached.code}`);
      // the page still finishes (lead, after W2): its measurements go on the record, the answer is the import of what arrived
      const fin = await w.rt.finish(owner, job(w, id), { parts: 2, bytes: 120, activeMs: 3000, startOffsetUs: 41_000 });
      expect([fin.interrupted, fin.missing]).toEqual([true, undefined]);
      expect(job(w, id).status).toBe('succeeded');
      const imp = job(w, fin.importJob.jobId);
      expect((imp.input as { byteSize: number }).byteSize).toBe(60);
      expect((imp.input as { recording: { record: unknown } }).recording.record).toMatchObject({ startOffsetUs: 41_000, interrupted: true });
      expect(inputOf(w, id).finish).toMatchObject({ reason: 'recording_cap_reached', activeMs: 3000 });
      // the first part alone past the cap: nothing to keep, the take is closed
      const { recordingId: id2 } = w.rt.create(owner, w.pid, SCREEN);
      expect(await errOf(put(w, id2, 0, Buffer.alloc(101)))).toBe(`413 ${RECORDING_API.capReached.code}`);
      expect(job(w, id2).status).toBe('canceled');
      await w.queue.wait(imp.id); // garbage bytes: the import fails in words, the take's bytes stay
      expect(fs.existsSync(w.store.blobPath((imp.input as { originalHash: string }).originalHash))).toBe(true);
    } finally { await close(w); }
  });

  it('a take the server stopped (cap) and the page never finished is imported by the idle limit with what arrived; a discard before that discards it', async () => {
    const w = world({ cfg: { maxUploadBytes: 100, maxUploadBytesSet: true }, idleMs: 150 });
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, id, 0, Buffer.alloc(60, 1));
      expect((await put(w, id, 1, Buffer.alloc(60, 2))).stopped?.code).toBe('recording_cap_reached');
      await until(() => job(w, id).status !== 'running', 5000);
      expect(job(w, id).status).toBe('succeeded');
      const imp = job(w, inputOf(w, id).importJobId!);
      expect((imp.input as { recording: { record: unknown; activeMs: unknown } }).recording).toMatchObject({ record: { interrupted: true, startOffsetUs: 0 }, activeMs: null });
      await w.queue.wait(imp.id);
      const { recordingId: id2 } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, id2, 0, Buffer.alloc(60, 1)); await put(w, id2, 1, Buffer.alloc(60, 2));
      expect(w.rt.discard(owner, job(w, id2)).status).toBe('canceled');
    } finally { await close(w); }
  });

  it('a full disk (free-space stand-in) finishes the take as interrupted with what arrived: 507 disk_full; room checked at the first part and then every 64 MiB, not per part', async () => {
    const w = world({ cfg: { importReserveBytes: 0 } });
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, id, 0, Buffer.alloc(1000, 1));
      expect(w.freeCalls.n).toBe(1);
      for (let i = 1; i <= 5; i++) await put(w, id, i, Buffer.alloc(1000, i));
      expect(w.freeCalls.n).toBe(1); // not per part
      w.free.bytes = 10 * MiB;
      const half = RECORDING_LIMITS.roomCheckEveryBytes / 2; // a part is at most 32 MiB: two of them cross the next 64 MiB mark
      await put(w, id, 6, Buffer.alloc(half, 6));
      expect(w.freeCalls.n).toBe(1);
      try { await put(w, id, 7, Buffer.alloc(half, 7)); expect.unreachable(); } catch (e) {
        expect([(e as ApiError).status, (e as ApiError).code, (e as ApiError).details.kept]).toEqual([507, RECORDING_API.diskFull.code, true]);
        expect((e as ApiError).message).toBe(RECORDING_API.diskFull.message());
      }
      expect(w.freeCalls.n).toBe(2);
      expect(inputOf(w, id).finish).toMatchObject({ interrupted: true, reason: 'disk_full' });
      expect(await errOf(put(w, id, 8, Buffer.alloc(10)))).toBe(`507 ${RECORDING_API.diskFull.code}`);
      const fin = await w.rt.finish(owner, job(w, id), { parts: 8, bytes: 6000 + RECORDING_LIMITS.roomCheckEveryBytes, activeMs: 9000, startOffsetUs: 0 });
      expect([fin.interrupted, fin.missing, job(w, id).status]).toEqual([true, undefined, 'succeeded']);
      expect((job(w, fin.importJob.jobId).input as { byteSize: number }).byteSize).toBe(6000 + RECORDING_LIMITS.roomCheckEveryBytes / 2);
      await w.queue.wait(fin.importJob.jobId);
      // no room at the first part: nothing kept, the take closed
      const { recordingId: id2 } = w.rt.create(owner, w.pid, SCREEN);
      w.free.bytes = 1000;
      expect(await errOf(put(w, id2, 0, Buffer.alloc(10)))).toBe(`507 ${RECORDING_API.diskFull.code}`);
      expect(job(w, id2).status).toBe('canceled');
    } finally { await close(w); }
  }, 120_000); // test harness limit as the file's other tests that wait for a real import (final audit F1: 5.0–6.7 s in the whole suite, under 1 s alone)

  it('a parts/bytes mismatch keeps the take as interrupted with `missing`; no part at all imports nothing (partsMissing / recording_empty, a voice take too)', async () => {
    const w = world();
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, id, 0, Buffer.alloc(100, 3));
      const fin = await w.rt.finish(owner, job(w, id), { parts: 2, bytes: 200, activeMs: 4000, startOffsetUs: 0 });
      expect([fin.interrupted, fin.missing]).toEqual([true, { sent: 2, held: 1 }]);
      expect(inputOf(w, id).finish).toMatchObject({ interrupted: true, reason: 'parts_missing' });
      await w.queue.wait(fin.importJob.jobId);
      const { recordingId: id2 } = w.rt.create(owner, w.pid, SCREEN);
      expect(await errOf(w.rt.finish(owner, job(w, id2), { parts: 3, bytes: 300, activeMs: 1, startOffsetUs: 0 }))).toBe(`409 ${RECORDING_API.partsMissing.code}`);
      expect(job(w, id2).status).toBe('canceled');
      // the server held NO part: the refusal says nothing was kept, in both languages (lead, after W1: the hint must be true)
      const { recordingId: id2b } = w.rt.create(owner, w.pid, SCREEN);
      let lost: ApiError | null = null;
      try { await w.rt.finish(owner, job(w, id2b), { parts: 3, bytes: 300, activeMs: 1, startOffsetUs: 0 }); } catch (e) { lost = e as ApiError; }
      expect(lost?.message).toMatch(/nothing was kept/);
      expect(`${lost?.message} ${lost?.hint}`).not.toMatch(/kept as interrupted|what arrived is kept/);
      expect(dictionaries.he['error.code.recording_parts_missing']).not.toMatch(/מה שהגיע נשמר/);
      expect(dictionaries.en['error.code.recording_parts_missing']).not.toMatch(/is kept/);
      const { recordingId: id3 } = w.rt.create(owner, w.pid, SCREEN);
      expect(await errOf(w.rt.finish(owner, job(w, id3), { parts: 0, bytes: 0, activeMs: 1, startOffsetUs: 0 }))).toBe(`400 ${RECORDING_API.empty.code}`);
      const { recordingId: v0 } = w.rt.create(owner, w.pid, VOICE);
      expect(await errOf(w.rt.finish(owner, job(w, v0), { parts: 0, bytes: 0, activeMs: 1, startOffsetUs: 0 }))).toBe(`400 ${RECORDING_API.empty.code}`);
      expect([job(w, v0).status, fs.existsSync(recordingPartPath(w.store.tmpDir, v0))]).toEqual(['canceled', false]);
      // a screen-only field on a camera take is refused before anything changes
      const { recordingId: id4 } = w.rt.create(owner, w.pid, { ...SCREEN, kind: 'camera' });
      await put(w, id4, 0, Buffer.alloc(10));
      expect(await errOf(w.rt.finish(owner, job(w, id4), { parts: 1, bytes: 10, activeMs: 1, startOffsetUs: 0, surface: 'window' }))).toBe('400 invalid_request');
      expect(job(w, id4).status).toBe('running');
    } finally { await close(w); }
  });

  it('the voice: raw PCM parts after a 44-byte placeholder; at finish an odd byte count is cut to whole samples and the RIFF sizes are patched in place; imported as it is with its voice-over record', async () => {
    const w = world();
    try {
      const { recordingId: id } = w.rt.create(owner, w.pid, VOICE);
      const part = recordingPartPath(w.store.tmpDir, id);
      expect(fs.readFileSync(part)).toEqual(wavHeader(0, 48000));
      const pcm = Buffer.alloc(48000 * 2 + 1); // one second and one stray byte
      for (let i = 0; i < 48000; i++) pcm.writeInt16LE(Math.round(Math.sin(i / 10) * 8000), i * 2);
      await put(w, id, 0, pcm.subarray(0, 50_001)); await put(w, id, 1, pcm.subarray(50_001));
      const voiceOver = { anchor: { value: '-2400', timescale: 48000 }, sampleRate: 48000, latencySamples: 2400, latencySource: 'stated' as const };
      const fin = await w.rt.finish(owner, job(w, id), { parts: 2, bytes: pcm.length, activeMs: 1000, startOffsetUs: 120_000, voiceOver });
      const imp = await w.queue.wait(fin.importJob.jobId);
      expect(imp.status, JSON.stringify(imp.error)).toBe('succeeded');
      const blob = fs.readFileSync(w.store.blobPath((imp.input as { originalHash: string }).originalHash));
      expect(blob.length).toBe(44 + 96_000);
      expect([blob.toString('ascii', 0, 4), blob.readUInt32LE(4), blob.readUInt32LE(40)]).toEqual(['RIFF', 36 + 96_000, 96_000]);
      const a = assetOf(w, imp.id);
      expect([a.kind, a.conform, a.duration]).toEqual(['audio', undefined, { value: '1', timescale: 1 }]);
      expect(a.provenance.upload?.recording).toEqual({ kind: 'voice', session: VOICE.session, mime: 'audio/wav', startOffsetUs: 120_000, voiceOver });
    } finally { await close(w); }
  }, 120_000); // test harness limit as the file's other tests that wait for a real import (final audit F1: 5.0–6.7 s in the whole suite, under 1 s alone)

  it('discard and cancel remove the part and import nothing; the idle limit finishes a silent take as interrupted and cancels an empty one', async () => {
    const w = world({ idleMs: 150 });
    try {
      const { recordingId: a } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, a, 0, Buffer.alloc(10));
      expect(w.rt.discard(owner, job(w, a))).toEqual({ recordingId: a, status: 'canceled' });
      expect(fs.existsSync(recordingPartPath(w.store.tmpDir, a))).toBe(false);
      expect(w.rt.discard(owner, job(w, a)).status).toBe('already-finished');
      const { recordingId: b } = w.rt.create(owner, w.pid, SCREEN);
      expect(w.rt.cancel(owner, job(w, b))).toEqual({ jobId: b, status: 'canceled', outcome: 'canceled' });
      expect(w.store.db.prepare("SELECT COUNT(*) AS n FROM jobs WHERE type = 'import'").get()).toEqual({ n: 0 });
      // the heartbeat keeps a take open past the idle limit
      const { recordingId: c } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, c, 0, Buffer.alloc(10));
      for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 80)); expect(w.rt.alive(owner, job(w, c)).idleMs).toBe(150); }
      expect(job(w, c).status).toBe('running');
      await until(() => job(w, c).status !== 'running', 5000);
      expect(job(w, c).status).toBe('succeeded');
      expect(inputOf(w, c).finish).toMatchObject({ interrupted: true, reason: 'idle', activeMs: null });
      const imp = job(w, inputOf(w, c).importJobId!);
      expect((imp.input as { recording: { record: { interrupted?: true } } }).recording.record.interrupted).toBe(true);
      const { recordingId: d } = w.rt.create(owner, w.pid, SCREEN);
      await until(() => job(w, d).status !== 'running', 5000);
      expect(job(w, d).status).toBe('canceled');
      expect(await errOf(() => w.rt.alive(owner, job(w, d)))).toBe(`409 ${RECORDING_API.closed.code}`);
      await w.queue.wait(imp.id);
    } finally { await close(w); }
  }, 120_000); // test harness limit as the file's other tests that wait for a real import (final audit F1: 5.0–6.7 s in the whole suite, under 1 s alone)

  it('the page\'s measured startOffsetUs sent in alive is kept: a take finished by the idle limit (or after the server\'s own stop) keeps it instead of 0 (lead, after W1)', async () => {
    const w = world({ cfg: { maxUploadBytes: 100, maxUploadBytesSet: true }, idleMs: 150 });
    try {
      const { recordingId: a } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, a, 0, Buffer.alloc(10));
      w.rt.alive(owner, job(w, a), { startOffsetUs: 41_250 });
      w.rt.alive(owner, job(w, a), {}); // a heartbeat without it keeps the last one
      expect(inputOf(w, a).lastStartOffsetUs).toBe(41_250);
      await until(() => job(w, a).status !== 'running', 5000);
      const impA = job(w, inputOf(w, a).importJobId!);
      expect((impA.input as { recording: { record: unknown } }).recording.record).toMatchObject({ interrupted: true, startOffsetUs: 41_250 });
      // the cap stops the take; no finish comes: the idle limit imports it with the offset the page last sent
      const { recordingId: b } = w.rt.create(owner, w.pid, SCREEN);
      await put(w, b, 0, Buffer.alloc(60, 1));
      w.rt.alive(owner, job(w, b), { startOffsetUs: 7 });
      expect((await put(w, b, 1, Buffer.alloc(60, 2))).stopped?.code).toBe('recording_cap_reached');
      await until(() => job(w, b).status !== 'running', 5000);
      const impB = job(w, inputOf(w, b).importJobId!);
      expect((impB.input as { recording: { record: unknown } }).recording.record).toMatchObject({ interrupted: true, startOffsetUs: 7 });
      await w.queue.wait(impA.id); await w.queue.wait(impB.id);
    } finally { await close(w); }
  });

  it('restart (C7): an open take stays running and later parts are accepted, the take complete; a crash after the write and before the row update is cut back to what was acknowledged', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-rec-r-')); dirs.push(dir);
    const w1 = world({ dir });
    const s = slices(fx.vfr!, 4);
    const { recordingId: id } = w1.rt.create(owner, w1.pid, SCREEN);
    await put(w1, id, 0, s[0]!); await put(w1, id, 1, s[1]!);
    const pid = w1.pid;
    await close(w1);
    // the process died mid-part: bytes on disk past the acknowledged offset
    fs.appendFileSync(path.join(dir, 'tmp', `rec_${id}.part`), Buffer.alloc(77, 9));
    const w2 = world({ dir, store: new Store(dir) });
    try {
      expect(w2.queue.recover()).toBe(0);
      expect(w2.rt.recover()).toBe(1);
      expect(job(w2, id).status).toBe('running');
      await put(w2, id, 2, s[2]!); await put(w2, id, 3, s[3]!);
      const whole = fs.readFileSync(fx.vfr!);
      const fin = await w2.rt.finish(owner, job(w2, id), { parts: 4, bytes: whole.length, activeMs: 2000, startOffsetUs: 0 });
      expect(fin.interrupted).toBeUndefined();
      expect((job(w2, fin.importJob.jobId).input as { originalHash: string }).originalHash).toBe(sha(whole));
      expect(job(w2, fin.importJob.jobId).projectId).toBe(pid);
      await w2.queue.wait(fin.importJob.jobId);
    } finally { await close(w2); }
  }, 120_000);

  it('restart (C7): adopting with the blob present creates the import once; imported succeeds without a second import; orphan rec_* parts of finished or unknown jobs are removed, an open take keeps its part', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pf-rec-a-')); dirs.push(dir);
    const store = new Store(dir);
    const pid = store.createProject({ name: 'rec' }).doc.id;
    const bytes = Buffer.alloc(500, 5);
    const hash = sha(bytes);
    const base: RecordingJobInput = { kind: 'screen', session: 'rec_session0001', mime: 'video/webm', name: 's.webm', stage: 'adopting', parts: 1, partBytes: 500, lastSeq: 0, lastSha256: null, lastSeenAt: 0, adoptHash: hash, finish: { activeMs: 1000, startOffsetUs: 0 } };
    // crashed after the rename into the blob store and before the import job's row: the part is gone, the blob is there
    const adopting = store.createJob(pid, RECORDING_JOB_TYPE, 'user:local', base);
    store.updateJob(adopting.id, { status: 'running' });
    fs.writeFileSync(store.blobPath(hash), bytes);
    // finished as imported, but the job row was not marked
    const imported = store.createJob(pid, RECORDING_JOB_TYPE, 'user:local', { ...base, stage: 'imported', importJobId: 'job_elsewhere' });
    store.updateJob(imported.id, { status: 'running' });
    // an open take and two orphans
    const open = store.createJob(pid, RECORDING_JOB_TYPE, 'user:local', { ...base, stage: 'recording', adoptHash: undefined, finish: undefined, parts: 0, partBytes: 0, lastSeq: null });
    store.updateJob(open.id, { status: 'running' });
    fs.writeFileSync(recordingPartPath(store.tmpDir, open.id), '');
    const done = store.createJob(pid, RECORDING_JOB_TYPE, 'user:local', base);
    store.updateJob(done.id, { status: 'canceled' });
    fs.writeFileSync(recordingPartPath(store.tmpDir, done.id), 'x');
    fs.writeFileSync(recordingPartPath(store.tmpDir, 'job_gone'), 'x');
    const w = world({ dir, store });
    try {
      w.queue.recover();
      expect(fs.existsSync(recordingPartPath(store.tmpDir, done.id))).toBe(false);
      expect(fs.existsSync(recordingPartPath(store.tmpDir, 'job_gone'))).toBe(false);
      expect(fs.existsSync(recordingPartPath(store.tmpDir, open.id))).toBe(true);
      expect(w.rt.recover()).toBe(1);
      await until(() => job(w, adopting.id).status === 'succeeded' && job(w, imported.id).status === 'succeeded');
      const imports = store.db.prepare("SELECT id FROM jobs WHERE type = 'import' AND json_extract(input, '$.recording.recordingJobId') = ?").all(adopting.id);
      expect(imports).toHaveLength(1);
      expect((job(w, adopting.id).input as RecordingJobInput).importJobId).toBe((imports[0] as { id: string }).id);
      expect(job(w, imported.id).output).toEqual({ importJobId: 'job_elsewhere' });
      // the adopt is idempotent per take
      expect(w.queue.adopt({ projectId: pid, actor: 'user:local', path: recordingPartPath(store.tmpDir, adopting.id), hash, byteSize: 500, name: 's.webm', recording: { record: { kind: 'screen', session: 'rec_session0001', mime: 'video/webm', startOffsetUs: 0 }, recordingJobId: adopting.id, activeMs: 1000 } }).id).toBe((imports[0] as { id: string }).id);
      await w.queue.wait((imports[0] as { id: string }).id);
    } finally { await close(w); }
  });
});

describe('the import queue\'s recording branch (C1, C2; check 2 server half)', () => {
  const recv = (w: World, file: string, record: Record<string, unknown>, activeMs: number | null = 2000) => w.queue.receive({
    projectId: w.pid, actor: 'user:local', body: fs.createReadStream(file), name: path.basename(file), via: 'browser', declaredBytes: fs.statSync(file).size, maxBytes: GiB, commitKind: 'background',
    recording: { record: { session: 'rec_session0001', mime: 'video/webm', startOffsetUs: 0, ...record } as never, recordingJobId: 'job_rec1', activeMs },
  });

  it('a camera take is conformed at the standard rate nearest its MEASURED rate (25, not the panel\'s 30); the same file without the branch is used as it is (the control)', async () => {
    const w = world();
    try {
      const ctl = await w.queue.wait((await w.queue.receive({ projectId: w.pid, actor: 'user:local', body: fs.createReadStream(fx.cam25!), name: 'c.webm', via: 'browser', declaredBytes: fs.statSync(fx.cam25!).size, maxBytes: GiB, commitKind: 'background' })).id);
      expect((ctl.output as { converted: boolean }).converted).toBe(false);
      const w2 = world();
      try {
        const imp = await w2.queue.wait((await recv(w2, fx.cam25!, { kind: 'camera', rate: { num: 30, den: 1 } })).id);
        expect(imp.status, JSON.stringify(imp.error)).toBe('succeeded');
        const a = assetOf(w2, imp.id);
        expect(a.video?.frameRate).toEqual({ num: 25, den: 1 });
        expect(a.provenance.upload?.recording?.rate).toEqual({ num: 25, den: 1 });
        expect(a.video?.frameCount).toBe(50);
        expect((imp.output as { recordingConform: RecordingConformReading }).recordingConform).toEqual({ gridFit: true, rate: { num: 25, den: 1 }, packets: 50, recipe: RECORDING_CONFORM_RECIPE });
      } finally { await close(w2); }
    } finally { await close(w); }
  }, 120_000);

  it('the space a take\'s conversion asks is recordingConformNeedBytes (2.5 × its bytes, an estimate), not the 0.6 bit/pixel figure', async () => {
    const w = world();
    try {
      const size = fs.statSync(fx.cam25!).size;
      w.free.bytes = w.cfg.importReserveBytes + recordingConformNeedBytes(size) - 1;
      const imp = await w.queue.wait((await recv(w, fx.cam25!, { kind: 'camera' })).id);
      expect([imp.status, imp.error?.code, imp.error?.details?.needBytes]).toEqual(['failed', 'disk_full', recordingConformNeedBytes(size)]);
      expect(fs.existsSync(w.store.blobPath((imp.input as { originalHash: string }).originalHash))).toBe(true); // the take is kept
    } finally { await close(w); }
  }, 60_000);

  it('a voice record on a picture file, or a screen record on a sound file, fails in words and keeps the bytes; a bad record is refused before anything is stored', async () => {
    const w = world();
    try {
      const imp = await w.queue.wait((await recv(w, fx.cam25!, { kind: 'voice', mime: 'audio/wav' })).id);
      expect([imp.status, imp.error?.code]).toEqual(['failed', 'unsupported_media']);
      expect(fs.existsSync(w.store.blobPath((imp.input as { originalHash: string }).originalHash))).toBe(true);
      const bad = w.queue.receive({ projectId: w.pid, actor: 'user:local', body: Readable.from([Buffer.alloc(10)]), name: 'x.webm', via: 'browser', declaredBytes: 10, maxBytes: GiB, commitKind: 'background', recording: { record: { kind: 'screen', session: 'nope', mime: 'video/webm', startOffsetUs: 0 } as never, recordingJobId: 'job_rec1', activeMs: 1 } });
      expect(await errOf(bad)).toBe('400 invalid_request');
    } finally { await close(w); }
  });
});

describe('pure helpers of the branch', () => {
  it('conform-rec-1 is the conform-1 chain at -preset veryfast; conform-1 stays medium', () => {
    const n = new NeedsConform(['variable-frame-rate'], { codec: 'h264', width: 2, height: 2, avgFrameRate: '20/1', rFrameRate: '20/1', rotation: 0, frameCount: 1, durationSeconds: 1 }, { num: 30, den: 1 });
    const plain = conformArgs('in', 'out', n);
    n.recipe = RECORDING_CONFORM_RECIPE;
    const rec = conformArgs('in', 'out', n);
    expect(plain[plain.indexOf('-preset') + 1]).toBe('medium');
    expect(rec[rec.indexOf('-preset') + 1]).toBe('veryfast');
    expect(rec.filter((x, i) => x !== plain[i])).toEqual(['veryfast']);
    expect(rec[rec.indexOf('-crf') + 1]).toBe('15');
  });
  it('the grid reading (a heuristic): one packet per slot within half a frame of one grid', () => {
    const r = { num: 20, den: 1 };
    expect(gridFits([0, 0.05, 0.1, 0.15], r)).toBe(true);
    expect(gridFits([0.013, 0.051, 0.087, 0.162], r)).toBe(true); // the probe's 1–13 ms jitter
    expect(gridFits([0, 0.05, 0.15, 0.2], r)).toBe(false); // a missing slot
    expect(gridFits([0, 0.01, 0.05, 0.1], r)).toBe(false); // two in one slot
  });
  it('the measured remaining time: what is left at the speed so far, whole seconds; null without a speed', () => {
    expect(remainingSeconds(2400, 600, 2)).toBe(900);
    expect(remainingSeconds(10, 9.5, 0.3)).toBe(2);
    expect(remainingSeconds(10, 1, 0)).toBeNull();
    expect(remainingSeconds(10, 12, 1)).toBe(0);
  });
});
