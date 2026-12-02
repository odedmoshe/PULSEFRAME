/**
 * The voice-over engine (voiceOver.engine.ts) without a browser: a FAKE player (its clock sessions set by the test), a FAKE microphone
 * engine standing in for the story recorder (sharedContext/onBlock are tested on the real engine in story/recorder.test.ts), a FAKE
 * recording API, and LABELLED STAND-INS for core voiceOverPlacement / statedLatencySamples (W1 builds the bodies; these follow the
 * formulas of capturePlace.ts's header) — all tests only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecordingCreateBody, RecordingFinishBody } from '@pulseframe/core';
import { CaptureNotBuilt } from '@pulseframe/core';
import type { RecorderPorts, RecorderState, StoryRecorderHandle } from '../story/recorder.contract.ts';
import type { RecordingApiPort } from './capture.contract.ts';
import { createVoiceOverEngine, defaultVoiceOverName, type VoiceOverPorts, type VoiceOverState } from './voiceOver.engine.ts';

// ---------- labelled stand-ins ----------
const SR = 48000;
class FakeCtx { sampleRate = SR; currentTime = 0; outputLatency = 0.032; baseLatency = 0.01; closes = 0; async close() { this.closes++; } }
class FakePlayer {
  log: string[] = [];
  ctx = new FakeCtx();
  session: { ctx: AudioContext; K: number; sampleRate: number } | null = null;
  readyAfterPlay = true;
  prepareNull = false;
  async prepareCapture() { this.log.push('prepareCapture'); return this.prepareNull ? null : (this.ctx as unknown as AudioContext); }
  captureClock() { return this.session; }
  setMonitorGainDb(db: number | null) { this.log.push(`gain ${db}`); }
  /** play from the playhead: a new session whose K the test reads */
  play(K = -1_000_000) { this.log.push('play'); if (this.readyAfterPlay) this.session = { ctx: this.ctx as unknown as AudioContext, K, sampleRate: SR }; }
  pause() { this.log.push('pause'); this.session = null; }
  /** a seek or loop while playing: a NEW session */
  seek(K: number) { this.session = { ctx: this.ctx as unknown as AudioContext, K, sampleRate: SR }; }
}
class FakeMic implements StoryRecorderHandle {
  track = new (class { readyState = 'live'; stops = 0; stop() { this.stops++; this.readyState = 'ended'; } getSettings() { return { latency: 0.01 }; } })();
  constructor(public p: RecorderPorts, private deny?: string) {}
  async start() { this.p.onState({ kind: 'asking' }); if (this.deny) { this.p.onState({ kind: this.deny as 'denied' }); return; } this.p.onState({ kind: 'recording', samples: 0, rate: SR, peakDbfs: null, clipped: 0, device: 'Fake microphone' }); }
  block(frame: number | null, n = 2048) { this.p.onBlock!({ samples: new Int16Array(n).fill(2), frame, rate: SR, peak: 2, clipped: 0 }); }
  remainder = 0; flushes = 0;
  async flush() { this.flushes++; if (this.remainder && this.track.readyState === 'live') this.block(null, this.remainder); }
  stop() { this.track.stop(); this.p.onState({ kind: 'stopped', samples: 0, rate: SR, peakDbfs: null, clipped: 0, wav: new Blob(), sunk: true } as RecorderState); }
  discard() { this.track.stop(); }
  release() { this.track.stop(); }
  tracks() { return this.track.readyState === 'live' ? [this.track as unknown as MediaStreamTrack] : []; }
  endByItself() { this.track.stop(); this.p.onState({ kind: 'stopped', samples: 0, rate: SR, peakDbfs: null, clipped: 0, wav: new Blob(), sunk: true } as RecorderState); }
}
/** labelled stand-ins for core capturePlace.ts (formulas of its header) */
const placeStandIn = {
  statedLatencySamples: (o: number, b: number, t: number | undefined, sr: number) => Math.min(96_000, Math.max(0, Math.round((o + b + (t ?? 0)) * sr))),
  voiceOverPlacement: (c: { m0: number; K: number; latencySamples: number; sampleRate: number }) => {
    const a = c.m0 - c.latencySamples - c.K;
    return { anchor: { value: String(a), timescale: c.sampleRate }, start: { value: '0', timescale: 1 }, sourceIn: { value: '0', timescale: 1 } };
  },
};
function fakeApi() {
  const calls: string[] = [];
  const creates: RecordingCreateBody[] = [];
  const finishes: RecordingFinishBody[] = [];
  const bytes: number[] = [];
  const api: RecordingApiPort = {
    async create(_p, body) { creates.push(body); calls.push('create'); return { recordingId: 'job_v', parts: 0, partBytes: 0 }; },
    async part(id, seq, b) { bytes.push(b instanceof Uint8Array ? b.byteLength : b.size); calls.push(`part ${seq}`); return { recordingId: id, seq, parts: seq + 1, partBytes: 0 }; },
    async alive(id) { return { recordingId: id, idleMs: 0 }; },
    async finish(id, body) { finishes.push(body); calls.push('finish'); return { recordingId: id, importJob: { jobId: 'imp_v' } as never }; },
    async discard(id) { calls.push('discard'); return { recordingId: id, status: 'canceled' }; },
  };
  return { api, calls, creates, finishes, bytes };
}
function rig(o: { denyMic?: string; place?: VoiceOverPorts['place']; K?: number } = {}) {
  const player = new FakePlayer();
  const f = fakeApi();
  const states: VoiceOverState[] = [];
  const mics: FakeMic[] = [];
  const winL = new Map<string, () => void>();
  let now = 0;
  const eng = createVoiceOverEngine({
    player, play: () => player.play(o.K), pause: () => player.pause(), frameRate: () => ({ num: 30, den: 1 }),
    getUserMedia: async () => { throw new Error('the engine opens the microphone through the story engine'); },
    api: f.api, projectId: 'p1', now: () => now, onState: (s) => states.push(s),
    createMic: (p) => { player.log.push('mic'); const m = new FakeMic(p, o.denyMic); mics.push(m); return m; },
    place: o.place ?? placeStandIn, newSession: () => 'rec_voicesession1',
    win: { addEventListener: (t: string, fn: () => void) => winL.set(t, fn), removeEventListener: (t: string) => winL.delete(t) } as unknown as Window,
    countdownSeconds: 0, pollMs: 10,
  });
  return { eng, player, f, states, mics, winL, advance: (ms: number) => { now += ms; } };
}
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const last = (s: VoiceOverState[]) => s.at(-1)!;

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('the voice-over engine (C10)', () => {
  it('prepareCapture runs BEFORE the microphone opens; the microphone records in the player\'s context (sharedContext), endOnHidden false, a block sink; ready shows the stated latency', async () => {
    const r = rig();
    await r.eng.prepare();
    expect(r.player.log.slice(0, 2)).toEqual(['prepareCapture', 'mic']);
    const p = r.mics[0]!.p;
    expect([p.sharedContext, p.endOnHidden, typeof p.onBlock]).toEqual([r.player.ctx, false, 'function']);
    // (0.032 + 0.01 + 0.01) · 48000 = 2496 samples = 52 ms, the browser's stated figures (not measured)
    expect(last(r.states)).toEqual({ kind: 'ready', latencySamples: 2496, latencyMs: 52, sampleRate: SR });
    expect(r.f.calls).toEqual([]);
    r.eng.release();
  });

  it('a take: plays from the playhead, K after ready, m0 from the first block after it; stop pauses playback and finishes with voiceOver { anchor, sampleRate, latencySamples, stated }', async () => {
    const r = rig({ K: -500_000 });
    await r.eng.prepare();
    r.mics[0]!.block(10_000); // before start: not part of the take
    await r.eng.start();
    expect(last(r.states).kind).toBe('recording');
    r.mics[0]!.block(600_000);
    r.mics[0]!.block(602_048);
    r.advance(3000);
    const done = await r.eng.stop();
    expect(r.player.log).toContain('pause');
    expect(r.f.creates[0]).toMatchObject({ kind: 'voice', session: 'rec_voicesession1', mime: 'audio/wav', pcm: { sampleRate: SR, channels: 1 } });
    expect(r.f.creates[0]!.name).toMatch(/^קריינות .*\.wav$/);
    expect(r.f.bytes.reduce((a, b) => a + b, 0)).toBe(2 * 2048 * 2);
    // anchor = (m0 − R − K) / sr = (600 000 − 2496 + 500 000) / 48000
    expect(r.f.finishes[0]).toEqual({ activeMs: 3000, startOffsetUs: 0, voiceOver: { anchor: { value: String(600_000 - 2496 + 500_000), timescale: SR }, sampleRate: SR, latencySamples: 2496, latencySource: 'stated' }, parts: 1, bytes: 8192 });
    expect(done).toMatchObject({ kind: 'done', importJobId: 'imp_v', endedBy: 'stop', interrupted: false });
    expect(last(r.states)).toBe(done);
  });

  it('stop flushes the partial block at the end of the take before the microphone stops and playback pauses (lead, after W2); a transport change does not', async () => {
    const r = rig({ K: -500_000 });
    await r.eng.prepare();
    await r.eng.start();
    r.mics[0]!.block(600_000);
    r.mics[0]!.remainder = 512;
    await r.eng.stop();
    expect(r.mics[0]!.flushes).toBe(1);
    expect(r.f.finishes[0]!.bytes).toBe((2048 + 512) * 2);
    const t = rig({ K: -500_000 });
    await t.eng.prepare();
    await t.eng.start();
    t.mics[0]!.block(600_000);
    t.mics[0]!.remainder = 512;
    t.player.pause();
    await vi.waitFor(() => expect(last(t.states).kind).toBe('done'));
    expect(t.mics[0]!.flushes).toBe(0);
    expect(t.f.finishes[0]!.bytes).toBe(2048 * 2);
  });
  it('the film normal or muted on the output only: set before play, switched during the take, back to normal at the end', async () => {
    const r = rig();
    await r.eng.prepare();
    r.eng.setFilm('muted');
    await r.eng.start();
    const log = r.player.log;
    expect(log.indexOf('gain -Infinity')).toBeLessThan(log.indexOf('play'));
    r.eng.setFilm('normal');
    expect(log.at(-1)).toBe('gain null');
    r.eng.setFilm('muted');
    expect((last(r.states) as Extract<VoiceOverState, { kind: 'recording' }>).film).toBe('muted');
    r.mics[0]!.block(1);
    await r.eng.stop();
    expect(log.at(-1)).toBe('gain null');
  });

  for (const [what, change] of [
    ['a seek (a new session, another K)', (p: FakePlayer) => p.seek(123)],
    ['a loop (a new session with the same K)', (p: FakePlayer) => p.seek(p.session!.K)],
    ['a pause or the end of the sequence (no session)', (p: FakePlayer) => { p.session = null; }],
  ] as const) {
    it(`ANY transport change ends the take — ${what}; the take is kept and the engine does not pause again`, async () => {
      const r = rig();
      await r.eng.prepare();
      await r.eng.start();
      r.mics[0]!.block(5000);
      change(r.player);
      await vi.waitFor(() => expect(last(r.states).kind).toBe('done'));
      expect(last(r.states)).toMatchObject({ endedBy: 'transport', importJobId: 'imp_v', interrupted: false });
      expect(r.player.log.filter((x) => x === 'pause')).toEqual([]);
      expect(r.mics[0]!.track.readyState).toBe('ended');
    });
  }
  it('a block that arrives after the transport changed is not uploaded and ends the take', async () => {
    const r = rig();
    await r.eng.prepare();
    await r.eng.start();
    r.mics[0]!.block(5000);
    r.player.seek(42);
    r.mics[0]!.block(7048);
    await vi.waitFor(() => expect(last(r.states).kind).toBe('done'));
    expect(r.f.finishes[0]!.bytes).toBe(4096);
  });

  describe('the microphone is released and the player\'s context never closed, on every path', () => {
    const check = (r: ReturnType<typeof rig>) => { expect(r.mics[0]!.track.readyState).toBe('ended'); expect(r.player.ctx.closes).toBe(0); expect(r.eng.tracks()).toEqual([]); };
    it('stop', async () => { const r = rig(); await r.eng.prepare(); await r.eng.start(); r.mics[0]!.block(1); await r.eng.stop(); check(r); });
    it('discard: deleted on the server, playback paused, nothing finished', async () => {
      const r = rig(); await r.eng.prepare(); await r.eng.start(); r.mics[0]!.block(1);
      await r.eng.discard();
      check(r);
      expect([r.f.calls.includes('discard'), r.f.finishes, r.player.log.includes('pause'), last(r.states).kind]).toEqual([true, [], true, 'idle']);
    });
    it('release while ready', async () => { const r = rig(); await r.eng.prepare(); r.eng.release(); r.eng.release(); check(r); });
    it('release while recording: kept, finished as interrupted', async () => {
      const r = rig(); await r.eng.prepare(); await r.eng.start(); r.mics[0]!.block(1);
      r.eng.release();
      await vi.waitFor(() => expect(last(r.states).kind).toBe('done'));
      check(r);
      expect(r.f.finishes[0]).toMatchObject({ interrupted: true });
    });
    it('pagehide while recording: kept, interrupted, ended as page', async () => {
      const r = rig(); await r.eng.prepare(); await r.eng.start(); r.mics[0]!.block(1);
      r.winL.get('pagehide')!();
      await vi.waitFor(() => expect(last(r.states).kind).toBe('done'));
      check(r);
      expect(last(r.states)).toMatchObject({ endedBy: 'page', interrupted: true });
      expect(r.winL.has('pagehide')).toBe(false);
    });
    it('the microphone ends by itself: kept, interrupted', async () => {
      const r = rig(); await r.eng.prepare(); await r.eng.start(); r.mics[0]!.block(1);
      r.mics[0]!.endByItself();
      await vi.waitFor(() => expect(last(r.states).kind).toBe('done'));
      expect(last(r.states)).toMatchObject({ endedBy: 'microphone', interrupted: true });
      expect(r.player.ctx.closes).toBe(0);
    });
    it('failure: playback never reached the audio clock', async () => {
      const r = rig();
      r.player.readyAfterPlay = false;
      const started = createVoiceOverEngineClockWait(r);
      await started;
      check(r);
      expect(last(r.states)).toEqual({ kind: 'failed', problem: { kind: 'server', code: 'no_playback_clock', message: 'playback did not start on the audio clock' } });
      expect(r.f.calls).toContain('discard');
    });
  });

  it('honest states: no audio context, microphone denied, placement not built yet (W1\'s bodies)', async () => {
    const a = rig();
    a.player.prepareNull = true;
    await a.eng.prepare();
    expect(last(a.states)).toEqual({ kind: 'failed', problem: { kind: 'no-api' } });
    expect(a.mics.length).toBe(0);
    const b = rig({ denyMic: 'denied' });
    await b.eng.prepare();
    expect(last(b.states)).toEqual({ kind: 'failed', problem: { kind: 'denied', what: 'microphone' } });
    expect(b.mics[0]!.track.readyState).toBe('ended');
    const nd = rig({ denyMic: 'no-device' });
    await nd.eng.prepare();
    expect(last(nd.states)).toEqual({ kind: 'failed', problem: { kind: 'no-device', what: 'microphone' } });
    const c = rig({ place: { voiceOverPlacement: () => { throw new CaptureNotBuilt('voiceOverPlacement'); }, statedLatencySamples: () => { throw new CaptureNotBuilt('statedLatencySamples'); } } });
    await c.eng.prepare();
    expect(last(c.states)).toMatchObject({ kind: 'failed', problem: { kind: 'server', code: 'capture_not_built' } });
    expect(c.mics[0]!.track.readyState).toBe('ended');
  });

  it('nothing recorded after playback began (stopped at once): no take kept, the queue discarded', async () => {
    const r = rig();
    await r.eng.prepare();
    await r.eng.start();
    const done = await r.eng.stop();
    expect(done).toMatchObject({ importJobId: null, voiceOver: null });
    expect(r.f.finishes).toEqual([]);
    expect(r.f.calls).toContain('discard');
  });

  it('the countdown and its cancel: no request, the microphone released', async () => {
    vi.useFakeTimers();
    const player = new FakePlayer();
    const f = fakeApi();
    const states: VoiceOverState[] = [];
    let mic: FakeMic | null = null;
    const eng = createVoiceOverEngine({ player, play: () => player.play(), pause: () => player.pause(), frameRate: () => ({ num: 30, den: 1 }), getUserMedia: async () => { throw new Error('x'); }, api: f.api, projectId: 'p1', now: () => 0, onState: (s) => states.push(s), createMic: (p) => (mic = new FakeMic(p)), place: placeStandIn, win: null, countdownSeconds: 3 });
    await eng.prepare();
    const started = eng.start();
    expect(last(states)).toEqual({ kind: 'countdown', left: 3 });
    eng.cancelCountdown();
    await started;
    expect([last(states).kind, f.calls, player.log.includes('play'), mic!.track.readyState]).toEqual(['idle', [], false, 'ended']);
  });

  it('the default file name carries a date only', () => expect(defaultVoiceOverName(new Date(2026, 11, 2, 9, 5))).toBe('קריינות 2026-12-02 09.05.wav'));
});

/** start() with a clock that never comes: the engine waits clockWaitMs (shortened here) then fails honestly */
async function createVoiceOverEngineClockWait(r: ReturnType<typeof rig>) {
  const eng = createVoiceOverEngine({
    player: r.player, play: () => r.player.play(), pause: () => r.player.pause(), frameRate: () => ({ num: 30, den: 1 }),
    getUserMedia: async () => { throw new Error('x'); }, api: r.f.api, projectId: 'p1', now: () => performance.now(), onState: (s) => r.states.push(s),
    createMic: (p) => { const m = new FakeMic(p); r.mics.splice(0, r.mics.length, m); return m; }, place: placeStandIn, win: null, countdownSeconds: 0, pollMs: 5, clockWaitMs: 60,
  });
  await eng.prepare();
  await eng.start();
}
