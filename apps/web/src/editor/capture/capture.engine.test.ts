/**
 * The capture engine (capture.engine.ts) without a browser: FAKE media streams whose tracks count their stop() calls, a FAKE
 * MediaRecorder, a FAKE microphone engine standing in for the story recorder (its own tests are story/recorder.test.ts), a FAKE
 * AudioContext clock and a FAKE recording API (all labelled stand-ins, tests only). One test (at least) per rule of capture.contract.ts's
 * header; the hidden-page check (plan check 12, cut from the proof by the verifier) is a unit test here.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordingCreateBody, RecordingFinishBody } from '@pulseframe/core';
import type { RecorderPorts, RecorderState, StoryRecorderHandle } from '../story/recorder.contract.ts';
import { CAPTURE_ENGINE_BUILT, type CaptureOptions, type CapturePorts, type CaptureState, type RecordingApiPort } from './capture.contract.ts';
import { cameraConstraints, chooseMime, createCaptureEngine, defaultTakeName, displayConstraints, mediaProblem, newSessionId, pcmBytes, sampleCaptureTimeMs, startOffsetsUs } from './capture.engine.ts';

// ---------- labelled stand-ins ----------
class FakeTrack {
  readyState: 'live' | 'ended' = 'live';
  stops = 0;
  private l = new Map<string, Set<() => void>>();
  constructor(public kind: 'video' | 'audio', public label: string, private settings: Record<string, unknown> = {}) {}
  stop() { this.stops++; this.readyState = 'ended'; }
  getSettings() { return this.settings; }
  addEventListener(t: string, f: () => void) { (this.l.get(t) ?? this.l.set(t, new Set()).get(t)!).add(f); }
  removeEventListener(t: string, f: () => void) { this.l.get(t)?.delete(f); }
  /** Chromium's "Stop sharing" bar / an unplugged camera */
  endByItself() { this.readyState = 'ended'; for (const f of [...(this.l.get('ended') ?? [])]) f(); }
}
class FakeStream {
  constructor(public all: FakeTrack[]) {}
  getTracks() { return this.all as unknown as MediaStreamTrack[]; }
  getVideoTracks() { return this.all.filter((t) => t.kind === 'video') as unknown as MediaStreamTrack[]; }
  getAudioTracks() { return this.all.filter((t) => t.kind === 'audio') as unknown as MediaStreamTrack[]; }
}
let clock = 1000;
const recorders: FakeRecorder[] = [];
let startLog: string[] = [];
class FakeRecorder {
  state: 'inactive' | 'recording' = 'inactive';
  timeslice = 0;
  private l = new Map<string, ((e: any) => void)[]>();
  constructor(public stream: FakeStream, public opts: MediaRecorderOptions, public mimeType: string, public startDelayMs: number) { recorders.push(this); }
  addEventListener(t: string, f: (e: any) => void) { (this.l.get(t) ?? this.l.set(t, []).get(t)!).push(f); }
  fire(t: string, e: any = {}) { for (const f of this.l.get(t) ?? []) f(e); }
  start(ts: number) {
    this.state = 'recording'; this.timeslice = ts;
    startLog.push(`start ${this.stream.all[0]!.label}`);
    const at = clock + this.startDelayMs;
    queueMicrotask(() => this.fire('start', { timeStamp: at }));
  }
  data(n: number, v = 1) { this.fire('dataavailable', { data: new Blob([new Uint8Array(n).fill(v)]) }); }
  stop() { this.state = 'inactive'; queueMicrotask(() => { this.data(7, 9); this.fire('stop'); }); }
}
/** The story recorder engine's stand-in: start() reports recording, blocks go to onBlock, tracks count their stops. */
class FakeMic implements StoryRecorderHandle {
  track = new FakeTrack('audio', 'Fake microphone', { latency: 0.01 });
  stops = 0; releases = 0;
  constructor(public p: RecorderPorts, private deny?: string) {}
  async start() {
    this.p.onState({ kind: 'asking' });
    if (this.deny) { this.p.onState({ kind: this.deny as 'denied' }); return; }
    this.p.createContext();
    this.p.onState({ kind: 'recording', samples: 0, rate: 48000, peakDbfs: null, clipped: 0, device: 'Fake microphone' });
  }
  block(frame: number | null, n = 2048, v = 3) { this.p.onBlock!({ samples: new Int16Array(n).fill(v), frame, rate: 48000, peak: v, clipped: 0 }); }
  /** the worklet's partial block at the end of a take (samples; 0 = none) and the order of flush/stop */
  remainder = 0; log: string[] = [];
  async flush() { this.log.push('flush'); if (this.remainder && this.track.readyState === 'live') this.block(null, this.remainder); }
  stop() { this.log.push('stop'); this.stops++; this.track.stop(); this.p.onState({ kind: 'stopped', samples: 0, rate: 48000, peakDbfs: null, clipped: 0, wav: new Blob(), sunk: true } as RecorderState); }
  discard() { this.track.stop(); }
  release() { this.releases++; this.track.stop(); }
  tracks() { return this.track.readyState === 'live' ? [this.track as unknown as MediaStreamTrack] : []; }
  /** the microphone ended by itself while recording (unplugged; pagehide in the real engine) */
  endByItself() { this.track.stop(); this.p.onState({ kind: 'stopped', samples: 0, rate: 48000, peakDbfs: null, clipped: 0, wav: new Blob(), sunk: true } as RecorderState); }
}
function fakeApi(opts: { stopAtPart?: number } = {}) {
  const calls: string[] = [];
  const creates: RecordingCreateBody[] = [];
  const finishes: Record<string, RecordingFinishBody> = {};
  const parts: Record<string, number[]> = {};
  const alives: Record<string, number[]> = {};
  let n = 0;
  const kindOf = new Map<string, string>();
  const api: RecordingApiPort = {
    async create(_p, body) { const id = `job_${++n}`; kindOf.set(id, body.kind); creates.push(body); calls.push(`create ${body.kind}`); return { recordingId: id, parts: 0, partBytes: 0 }; },
    async part(id, seq, b) { const size = b instanceof Uint8Array ? b.byteLength : b.size; (parts[kindOf.get(id)!] ??= []).push(size); calls.push(`part ${kindOf.get(id)} ${seq}`); return { recordingId: id, seq, parts: seq + 1, partBytes: 0 }; },
    async alive(id, b) { if (b?.startOffsetUs !== undefined) (alives[kindOf.get(id)!] ??= []).push(b.startOffsetUs); return { recordingId: id, idleMs: 0 }; },
    async finish(id, body) { finishes[kindOf.get(id)!] = body; calls.push(`finish ${kindOf.get(id)}`); return { recordingId: id, importJob: { jobId: `imp_${kindOf.get(id)}` } as never }; },
    async discard(id) { calls.push(`discard ${kindOf.get(id)}`); return { recordingId: id, status: 'canceled' }; },
  };
  void opts;
  return { api, calls, creates, finishes, parts, alives };
}
type RigOpts = { secure?: boolean; types?: string[]; recordedMime?: string; displayAudio?: boolean; surface?: string; denyScreen?: string; denyCamera?: string; denyMic?: string; holdCamera?: boolean; startDelays?: { screen?: number; camera?: number }; test?: CapturePorts['test']; ctx?: Record<string, unknown> };
function rig(r: RigOpts = {}) {
  const screenVideo = new FakeTrack('video', 'screen', { displaySurface: r.surface ?? 'monitor' });
  const screenAudio = new FakeTrack('audio', 'system audio');
  const camVideo = new FakeTrack('video', 'camera');
  const display = new FakeStream(r.displayAudio ? [screenVideo, screenAudio] : [screenVideo]);
  const cam = new FakeStream([camVideo]);
  const f = fakeApi();
  const states: CaptureState[] = [];
  const asked: { what: string; c: unknown }[] = [];
  const mics: FakeMic[] = [];
  let grantCamera: (() => void) | null = null;
  const winL = new Map<string, () => void>();
  const docL = new Map<string, () => void>();
  (globalThis as Record<string, unknown>).document = { visibilityState: 'visible', addEventListener: (t: string, fn: () => void) => docL.set(t, fn), removeEventListener: (t: string) => docL.delete(t) };
  const micCtx = { sampleRate: 48000, currentTime: 0, outputLatency: 0.032, baseLatency: 0.01, getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }), ...(r.ctx ?? {}) };
  const ports: CapturePorts = {
    getDisplayMedia: async (c) => { asked.push({ what: 'screen', c }); if (r.denyScreen) throw Object.assign(new Error('x'), { name: r.denyScreen }); return display as unknown as MediaStream; },
    getUserMedia: async (c) => {
      asked.push({ what: (c as { video?: unknown }).video ? 'camera' : 'mic', c });
      if ((c as { video?: unknown }).video) {
        if (r.denyCamera) throw Object.assign(new Error('x'), { name: r.denyCamera });
        if (r.holdCamera) return new Promise((res) => { grantCamera = () => res(cam as unknown as MediaStream); });
        return cam as unknown as MediaStream;
      }
      throw new Error('the engine opens the microphone through the story engine');
    },
    isTypeSupported: (m) => (r.types ?? ['video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus']).includes(m),
    createRecorder: (s, o) => {
      const which = (s as unknown as FakeStream).all[0]!.label;
      return new FakeRecorder(s as unknown as FakeStream, o, r.recordedMime ?? o.mimeType!, which === 'screen' ? (r.startDelays?.screen ?? 0) : (r.startDelays?.camera ?? 0)) as unknown as MediaRecorder;
    },
    isSecureContext: () => r.secure ?? true,
    now: () => clock,
    api: f.api,
    onState: (s) => states.push(s),
    ...(r.test ? { test: r.test } : {}),
  };
  const eng = createCaptureEngine(ports, {
    projectId: 'p1',
    createMic: (p) => { const m = new FakeMic(p, r.denyMic); mics.push(m); return m; },
    createAudioContext: () => micCtx as unknown as AudioContext,
    newSession: () => 'rec_testsession01',
    win: { addEventListener: (t: string, fn: () => void) => winL.set(t, fn), removeEventListener: (t: string) => winL.delete(t) } as unknown as Window,
    countdownSeconds: 3,
  });
  const allTracks = () => [screenVideo, screenAudio, camVideo, ...mics.map((m) => m.track)];
  const opened = () => allTracks().filter((t) => (t === screenAudio ? r.displayAudio : true) && (t === camVideo ? asked.some((a) => a.what === 'camera') : true) && (t === screenVideo || t === screenAudio ? asked.some((a) => a.what === 'screen') : true));
  /** every track that was granted is stopped (readyState ended, stop() called) */
  const released = () => opened().every((t) => t.readyState === 'ended' && (t.stops >= 1));
  return { eng, f, states, asked, mics, screenVideo, screenAudio, camVideo, released, winL, docL, grantCamera: () => grantCamera!(), micCtx };
}
const opts = (o: Partial<CaptureOptions> = {}): CaptureOptions => ({ mode: 'screen-camera', rate: 30, computerSound: false, microphone: true, countdown: false, ...o });
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const kinds = (s: CaptureState[]) => s.map((x) => x.kind);

beforeEach(() => { clock = 1000; recorders.length = 0; startLog = []; });
afterEach(() => { delete (globalThis as Record<string, unknown>).document; vi.useRealTimers(); });

describe('the capture engine', () => {
  it('is built', () => expect(CAPTURE_ENGINE_BUILT).toBe(true));

  it('opens every stream BEFORE the countdown (prompts first): screen raw audio, camera ideal-only, microphone through the story engine with endOnHidden false and a block sink; nothing is sent to the server yet', async () => {
    const r = rig();
    await r.eng.prepare(opts({ computerSound: true, countdown: true }));
    expect(r.asked.map((a) => a.what)).toEqual(['screen', 'camera']);
    expect(r.asked[0]!.c).toEqual({ video: { frameRate: { ideal: 30 } }, audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }, systemAudio: 'include', surfaceSwitching: 'exclude', selfBrowserSurface: 'exclude' });
    expect(r.asked[1]!.c).toEqual({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }, audio: false });
    expect(r.mics.length).toBe(1);
    expect([r.mics[0]!.p.endOnHidden, typeof r.mics[0]!.p.onBlock]).toEqual([false, 'function']);
    expect(kinds(r.states)).toEqual(['asking', 'ready']);
    expect((r.states.at(-1) as Extract<CaptureState, { kind: 'ready' }>).previews.camera).not.toBe(null);
    expect(r.f.calls).toEqual([]);
    expect(r.eng.tracks().length).toBe(3);
    r.eng.release();
  });
  it('constraints helpers: no computer sound asks no display audio; camera never uses exact/min (no OverconstrainedError)', () => {
    expect((displayConstraints({ rate: 60, computerSound: false }) as { audio: unknown }).audio).toBe(false);
    expect(JSON.stringify(cameraConstraints({ rate: 60 }))).not.toMatch(/exact|min|max/);
  });

  it('codec: the first type of the preference the browser accepts; the RECORDED type is recorder.mimeType (x-matroska → .mkv); none → no-codec with no prompt', async () => {
    expect(chooseMime((m) => m === 'video/webm;codecs=vp8,opus' || m === 'video/webm')).toBe('video/webm;codecs=vp8,opus');
    const r = rig({ recordedMime: 'video/x-matroska;codecs=avc1,opus' });
    await r.eng.prepare(opts({ mode: 'screen', microphone: false }));
    await r.eng.start();
    await flush();
    expect(recorders[0]!.opts).toEqual({ mimeType: 'video/webm;codecs=h264,opus', videoBitsPerSecond: 8_000_000 });
    expect(r.f.creates[0]).toMatchObject({ kind: 'screen', session: 'rec_testsession01', mime: 'video/x-matroska;codecs=avc1,opus', rate: { num: 30, den: 1 } });
    expect(r.f.creates[0]!.name).toMatch(/^הקלטת מסך \d{4}-\d\d-\d\d \d\d\.\d\d\.mkv$/);
    await r.eng.stop();
    const none = rig({ types: [] });
    await none.eng.prepare(opts());
    expect(none.states).toEqual([{ kind: 'failed', problem: { kind: 'no-codec' } }]);
    expect(none.asked).toEqual([]);
  });

  it('starts every recorder in ONE task (no microtask runs between them) and arms the voice in the same task: blocks before start are not part of the take', async () => {
    const r = rig();
    await r.eng.prepare(opts());
    r.mics[0]!.block(100); // the microphone is open (ready), not yet recording a take
    let seenBetween = -1;
    const firstStart = FakeRecorder.prototype.start;
    let once = false;
    FakeRecorder.prototype.start = function (this: FakeRecorder, ts: number) { if (!once) { once = true; queueMicrotask(() => { seenBetween = startLog.length; }); } firstStart.call(this, ts); };
    try { await r.eng.start(); } finally { FakeRecorder.prototype.start = firstStart; }
    await flush();
    expect(seenBetween).toBe(2); // both recorders had started before the first microtask
    expect(recorders.map((x) => x.timeslice)).toEqual([2000, 2000]);
    expect(r.f.creates.map((c) => c.kind)).toEqual(['screen', 'camera', 'voice']);
    expect(r.f.creates[2]).toMatchObject({ mime: 'audio/wav', pcm: { sampleRate: 48000, channels: 1 } });
    expect(r.f.creates[2]!.name).toMatch(/\.wav$/);
    expect(r.f.creates[2]!.rate).toBeUndefined();
    r.mics[0]!.block(5000);
    await r.eng.stop();
    expect(r.f.finishes.voice!.bytes).toBe(4096); // one block after start, not the one before
  });
  it('the partial block at the end of the voice take is flushed before the microphone stops (lead, after W2)', async () => {
    const r = rig();
    await r.eng.prepare(opts({ mode: 'screen' }));
    await r.eng.start();
    r.mics[0]!.block(5000);
    r.mics[0]!.remainder = 700;
    await r.eng.stop();
    expect(r.mics[0]!.log).toEqual(['flush', 'stop']);
    expect(r.f.finishes.voice!.bytes).toBe((2048 + 700) * 2);
    expect(r.released()).toBe(true);
  });

  it('startOffsetUs from the start events and the voice\'s first-sample time, rounded ONCE to µs', async () => {
    // voice first sample at frame 480 000 = context second 10.0 = performance 4000 ms at the output, less 42 ms output latencies, less 10 ms track latency = 3948 ms
    const r = rig({ startDelays: { screen: 3958 - 1000, camera: 3958.1234 - 1000 }, ctx: { getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 4000 }) } });
    await r.eng.prepare(opts());
    await r.eng.start();
    await flush();
    r.mics[0]!.block(480_000);
    recorders[0]!.data(100);
    await r.eng.stop();
    expect(r.f.finishes.screen!.startOffsetUs).toBe(10_000); // 3958 − 3948 ms
    expect(r.f.finishes.camera!.startOffsetUs).toBe(10_123); // 3958.1234 − 3948 → 10 123.4 µs → 10 123
    expect(r.f.finishes.voice!.startOffsetUs).toBe(0);
    // the same offsets went to the server in heartbeats while the take ran (lead, after W1): the last one sent equals the finish's
    expect([r.f.alives.screen?.at(-1), r.f.alives.camera?.at(-1), r.f.alives.voice?.at(-1)]).toEqual([10_000, 10_123, 0]);
    expect(startOffsetsUs({ screen: 1.0000004, camera: 1 })).toEqual({ screen: 0, camera: 0 });
  });
  it('sampleCaptureTimeMs: with the output timestamp, and without it (now less how far the clock is past the frame), each less the track latency', () => {
    expect(sampleCaptureTimeMs({ sampleRate: 48000, currentTime: 0, outputLatency: 0.032, baseLatency: 0.01, getOutputTimestamp: () => ({ contextTime: 10, performanceTime: 5000 }) }, 480_000 + 4800, 0, 0.01)).toBeCloseTo(5000 + 100 - 42 - 10, 9);
    expect(sampleCaptureTimeMs({ sampleRate: 48000, currentTime: 2, outputLatency: 0, baseLatency: 0 }, 48_000, 9000, undefined)).toBe(8000);
  });

  it('computerSound is true only when an audio track was actually delivered; asked without one: false and the no-computer-sound warning; surface from displaySurface', async () => {
    const yes = rig({ displayAudio: true, surface: 'window' });
    await yes.eng.prepare(opts({ mode: 'screen', microphone: false, computerSound: true }));
    await yes.eng.start(); await flush();
    await yes.eng.stop();
    expect(yes.f.finishes.screen).toMatchObject({ computerSound: true, surface: 'window' });
    const no = rig({ surface: 'application' });
    await no.eng.prepare(opts({ mode: 'screen', microphone: false, computerSound: true }));
    await no.eng.start(); await flush();
    expect((no.states.find((s) => s.kind === 'recording') as Extract<CaptureState, { kind: 'recording' }>).warnings).toEqual([{ kind: 'no-computer-sound' }]);
    await no.eng.stop();
    expect(no.f.finishes.screen!.computerSound).toBe(false);
    expect(no.f.finishes.screen!.surface).toBeUndefined(); // not a type of RECORDING_SURFACES
  });

  it('chunks go to the take\'s queue in order; stop finishes each take with activeMs and its import job id', async () => {
    const r = rig();
    await r.eng.prepare(opts({ microphone: false }));
    await r.eng.start(); await flush();
    recorders[0]!.data(100); recorders[0]!.data(200); recorders[1]!.data(50);
    clock += 4000;
    const out = await r.eng.stop();
    expect(r.f.parts.screen!.reduce((a, b) => a + b, 0)).toBe(307); // + the last chunk the recorder delivers on stop
    expect(r.f.finishes.screen).toMatchObject({ bytes: 307, activeMs: 4000 });
    expect(out).toEqual({ session: 'rec_testsession01', importJobIds: ['imp_screen', 'imp_camera'] });
    expect(r.states.at(-1)).toEqual({ kind: 'done', session: 'rec_testsession01', importJobIds: ['imp_screen', 'imp_camera'], interrupted: false });
  });

  it('"Stop sharing" (the screen track ends) stops and KEEPS the take, marked interrupted; every track released', async () => {
    const r = rig();
    await r.eng.prepare(opts());
    await r.eng.start(); await flush();
    recorders[0]!.data(10);
    r.screenVideo.endByItself();
    await flush(); await flush();
    await vi.waitFor(() => expect(r.states.at(-1)!.kind).toBe('done'));
    expect(r.f.finishes.screen).toMatchObject({ interrupted: true });
    expect(Object.keys(r.f.finishes).sort()).toEqual(['camera', 'screen', 'voice']);
    expect(r.released()).toBe(true);
  });
  it('"Stop sharing" before start: everything released, idle, no job row', async () => {
    const r = rig();
    await r.eng.prepare(opts());
    r.screenVideo.endByItself();
    expect([r.released(), r.states.at(-1)!.kind, r.f.calls]).toEqual([true, 'idle', []]);
  });

  it('a hidden page does NOT end a take (check 12 as a unit test); pagehide does, and keeps it', async () => {
    const r = rig();
    await r.eng.prepare(opts());
    await r.eng.start(); await flush();
    expect(r.docL.has('visibilitychange')).toBe(false); // the engine never listens to visibility
    expect(r.mics[0]!.p.endOnHidden).toBe(false);
    (globalThis as { document: { visibilityState: string } }).document.visibilityState = 'hidden';
    expect(r.states.at(-1)!.kind).toBe('recording');
    expect(r.eng.tracks().every((t) => t.readyState === 'live')).toBe(true);
    r.winL.get('pagehide')!();
    await vi.waitFor(() => expect(r.states.at(-1)!.kind).toBe('done'));
    expect(r.f.finishes.screen).toMatchObject({ interrupted: true });
    expect(r.released()).toBe(true);
    expect(r.winL.has('pagehide')).toBe(false);
  });
  it('the microphone ending by itself while recording stops and keeps the take', async () => {
    const r = rig();
    await r.eng.prepare(opts());
    await r.eng.start(); await flush();
    r.mics[0]!.endByItself();
    await vi.waitFor(() => expect(r.states.at(-1)!.kind).toBe('done'));
    expect(r.f.finishes.voice).toMatchObject({ interrupted: true });
    expect(r.released()).toBe(true);
  });

  describe('every track is released on every path', () => {
    it('stop', async () => {
      const r = rig({ displayAudio: true });
      await r.eng.prepare(opts({ computerSound: true }));
      await r.eng.start(); await flush();
      await r.eng.stop();
      expect([r.released(), r.eng.tracks()]).toEqual([true, []]);
    });
    it('discard: every take deleted on the server, nothing finished', async () => {
      const r = rig();
      await r.eng.prepare(opts());
      await r.eng.start(); await flush();
      recorders[0]!.data(10);
      await r.eng.discard();
      expect(r.released()).toBe(true);
      expect(r.f.calls.filter((c) => c.startsWith('discard')).sort()).toEqual(['discard camera', 'discard screen', 'discard voice']);
      expect(r.f.finishes).toEqual({});
      expect(r.states.at(-1)!.kind).toBe('idle');
    });
    it('cancelCountdown (Esc): released, idle, no job row', async () => {
      vi.useFakeTimers();
      const r = rig();
      await r.eng.prepare(opts({ countdown: true }));
      const started = r.eng.start();
      expect(r.states.at(-1)).toEqual({ kind: 'countdown', left: 3 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(r.states.at(-1)).toEqual({ kind: 'countdown', left: 2 });
      r.eng.cancelCountdown();
      await started;
      await vi.advanceTimersByTimeAsync(5000);
      expect([r.released(), r.states.at(-1)!.kind, r.f.calls, recorders.length]).toEqual([true, 'idle', [], 0]);
    });
    it('the countdown runs 3-2-1 and then starts', async () => {
      vi.useFakeTimers();
      const r = rig();
      await r.eng.prepare(opts({ countdown: true, microphone: false }));
      const started = r.eng.start();
      await vi.advanceTimersByTimeAsync(3000);
      await started;
      expect(r.states.filter((s) => s.kind === 'countdown').map((s) => (s as { left: number }).left)).toEqual([3, 2, 1]);
      expect(r.states.at(-1)!.kind).toBe('recording');
      vi.useRealTimers();
      await r.eng.stop();
    });
    it('release while ready (dialog closed): released; idempotent', async () => {
      const r = rig();
      await r.eng.prepare(opts());
      r.eng.release(); r.eng.release();
      expect(r.released()).toBe(true);
      expect([r.screenVideo.stops, r.camVideo.stops]).toEqual([1, 1]);
    });
    it('release while recording (unmount): released, and the take is KEPT (finished as interrupted), never discarded', async () => {
      const r = rig();
      await r.eng.prepare(opts());
      await r.eng.start(); await flush();
      r.eng.release();
      expect(r.released()).toBe(true);
      await vi.waitFor(() => expect(r.states.at(-1)!.kind).toBe('done'));
      expect(r.f.calls.some((c) => c.startsWith('discard'))).toBe(false);
      expect(r.f.finishes.screen).toMatchObject({ interrupted: true });
    });
    it('pagehide while ready: released', async () => {
      const r = rig();
      await r.eng.prepare(opts());
      r.winL.get('pagehide')!();
      expect(r.released()).toBe(true);
    });
    it('failure after the screen was granted (camera denied): the screen is released, state failed with the camera named', async () => {
      const r = rig({ denyCamera: 'NotAllowedError' });
      await r.eng.prepare(opts());
      expect(r.screenVideo.readyState).toBe('ended');
      expect(r.states.at(-1)).toEqual({ kind: 'failed', problem: { kind: 'denied', what: 'camera' } });
    });
    it('failure of the microphone after screen and camera: all released', async () => {
      const r = rig({ denyMic: 'denied' });
      await r.eng.prepare(opts());
      expect([r.screenVideo.readyState, r.camVideo.readyState, r.mics[0]!.releases]).toEqual(['ended', 'ended', 1]);
      expect(r.states.at(-1)).toEqual({ kind: 'failed', problem: { kind: 'denied', what: 'microphone' } });
    });
    it('a stream granted after release (the browser was still asking): stopped at once, never recorded', async () => {
      const r = rig({ holdCamera: true });
      const p = r.eng.prepare(opts());
      await flush();
      r.eng.release();
      r.grantCamera();
      await p;
      expect([r.screenVideo.readyState, r.camVideo.readyState, r.camVideo.stops]).toEqual(['ended', 'ended', 1]);
      expect(r.states.some((s) => s.kind === 'ready')).toBe(false);
    });
  });

  it('honest states: insecure page, denied screen, busy camera, no API', async () => {
    const insecure = rig({ secure: false });
    await insecure.eng.prepare(opts());
    expect([insecure.states, insecure.asked]).toEqual([[{ kind: 'failed', problem: { kind: 'insecure' } }], []]);
    const denied = rig({ denyScreen: 'NotAllowedError' });
    await denied.eng.prepare(opts());
    expect(denied.states.at(-1)).toEqual({ kind: 'failed', problem: { kind: 'denied', what: 'screen' } });
    expect([mediaProblem({ name: 'NotReadableError' }, 'camera'), mediaProblem(new TypeError('x'), 'screen')]).toEqual([{ kind: 'busy' }, { kind: 'no-api' }]);
  });
  it('no device (lead, after W2): a missing camera or microphone is no-device with what, not busy', async () => {
    expect([mediaProblem({ name: 'NotFoundError' }, 'camera'), mediaProblem({ name: 'OverconstrainedError' }, 'screen')]).toEqual([{ kind: 'no-device', what: 'camera' }, { kind: 'no-device', what: 'screen' }]);
    const cam = rig({ denyCamera: 'NotFoundError' });
    await cam.eng.prepare(opts());
    expect(cam.states.at(-1)).toEqual({ kind: 'failed', problem: { kind: 'no-device', what: 'camera' } });
    expect(cam.screenVideo.readyState).toBe('ended'); // the screen granted before it is released
    const mic = rig({ denyMic: 'no-device' });
    await mic.eng.prepare(opts({ mode: 'screen' }));
    expect(mic.states.at(-1)).toEqual({ kind: 'failed', problem: { kind: 'no-device', what: 'microphone' } });
    expect(mic.released()).toBe(true);
  });

  it('the backlog stop (test bounds through ports.test) stops recording and keeps the take', async () => {
    const r = rig({ test: { backlogWarnBytes: 50, backlogStopBytes: 100 } });
    // a server that never answers a part: everything stays in the backlog
    r.f.api.part = () => new Promise(() => {});
    await r.eng.prepare(opts({ mode: 'screen', microphone: false }));
    await r.eng.start(); await flush();
    recorders[0]!.data(60);
    await flush();
    expect((r.states.at(-1) as Extract<CaptureState, { kind: 'recording' }>).warnings).toContainEqual({ kind: 'backlog-warn' });
    recorders[0]!.data(60);
    await flush();
    expect(r.states.some((s) => s.kind === 'finishing')).toBe(true);
    expect(r.released()).toBe(true);
  });

  it('no pause in version 1: the handle has none', () => {
    const r = rig();
    expect('pause' in r.eng).toBe(false);
    expect('resume' in r.eng).toBe(false);
  });

  it('helpers: session ids match the server\'s pattern; take names carry no device label; PCM is little-endian', () => {
    expect(newSessionId()).toMatch(/^rec_[A-Za-z0-9_-]{8,40}$/);
    expect(defaultTakeName('voice', 'wav', new Date(2026, 11, 2, 14, 32))).toBe('הקלטת קול 2026-12-02 14.32.wav');
    expect(Array.from(pcmBytes(new Int16Array([1, -2])))).toEqual([1, 0, 0xfe, 0xff]);
  });
});
