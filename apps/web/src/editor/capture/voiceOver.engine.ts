/**
 * «קריינות על הסרט» — voice-over against the playing film (wave 8 capture; capture.contract.ts header "Voice-over", verify C10). BUILDER W2.
 * The handle and states below are W2's (the frozen contract names only the Player port); W3 builds the bar on them.
 *
 * Flow: prepare() → player.prepareCapture() (the player's context at the document's rate exists BEFORE the microphone opens in it,
 * C10a) → the microphone through the story recorder engine IN THAT CONTEXT (sharedContext, endOnHidden: false, a block sink) →
 * start(): countdown → the take's upload queue → the film normal or muted (player.setMonitorGainDb, output only) → play from the
 * playhead → once the session is ready, K from player.captureClock() → the first block after that gives m0 (the context frame of its
 * first sample, C10c) → ANY transport change (seek, pause, loop, end of sequence: captureClock turns null or becomes another session)
 * ends the take → stop → finish with voiceOver = { anchor, sampleRate, latencySamples, latencySource: 'stated' }, where
 * latencySamples = statedLatencySamples(outputLatency, baseLatency, the track's latency, sr) — the browser's STATED figures, labelled
 * «עיכוב לפי הדפדפן (לא נמדד)», never a measurement — and anchor = voiceOverPlacement({ m0, K, latencySamples, sampleRate }).anchor.
 *
 * PRIVACY: the microphone's tracks are stopped by the story engine on every path (stop, discard, release, pagehide, a track's end,
 * failure); the player's context is NEVER closed here (sharedContext). The monitor gain is put back to normal when the take ends.
 */
import { statedLatencySamples as coreStatedLatency, voiceOverPlacement as coreVoiceOverPlacement, type VoiceOverPlacement } from '@pulseframe/core';
import type * as T from '@pulseframe/time';
import { RECORDING_LIMITS, type RecordingFinishBody } from '@pulseframe/core';
import { createRecorder as createStoryRecorder } from '../story/recorder.ts';
import type { RecorderPorts, RecorderSinkBlock, RecorderState, StoryRecorderHandle } from '../story/recorder.contract.ts';
import type { CapturePorts, CaptureProblem, PlayerCapturePort, RecordingApiPort } from './capture.contract.ts';
import { newSessionId, pcmBytes } from './capture.engine.ts';
import { createUploader, type Uploader, type UploaderEvent } from './uploader.ts';

export type VoiceOverFilm = 'normal' | 'muted';
/** Why the take ended: the stop button, a transport change, the page going away, the microphone ending by itself, the queue or server. */
export type VoiceOverEnd = 'stop' | 'transport' | 'page' | 'released' | 'microphone' | 'backlog-stop' | 'cap-reached' | 'disk-full' | 'failed';
export type VoiceOverRecord = NonNullable<RecordingFinishBody['voiceOver']>;
export type VoiceOverState =
  | { kind: 'idle' }
  | { kind: 'preparing' }
  /** latency: the browser's stated figures now (labelled «לפי הדפדפן», not measured); the take uses the figures when it begins */
  | { kind: 'ready'; latencySamples: number; latencyMs: number; sampleRate: number }
  | { kind: 'countdown'; left: number }
  | { kind: 'recording'; elapsedMs: number; savedBytes: number; backlogBytes: number; warnings: CaptureProblem[]; latencySamples: number; latencyMs: number; film: VoiceOverFilm }
  | { kind: 'finishing'; endedBy: VoiceOverEnd }
  /** importJobId null: nothing was recorded (no block after playback began) or the server refused the finish */
  | { kind: 'done'; session: string; importJobId: string | null; voiceOver: VoiceOverRecord | null; placement: VoiceOverPlacement | null; endedBy: VoiceOverEnd; interrupted: boolean }
  | { kind: 'failed'; problem: CaptureProblem };

export interface VoiceOverPorts {
  player: PlayerCapturePort;
  /** the transport: start playback from the playhead (Player.play) and stop it (Player.pause) */
  play(): Promise<void> | void;
  pause(): void;
  /** the document's frame rate (the placement's frame alignment) */
  frameRate(): T.Rate;
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>;
  api: RecordingApiPort;
  projectId: string;
  now(): number;
  onState(s: VoiceOverState): void;
  /** default: the story recorder engine */
  createMic?: (p: RecorderPorts) => StoryRecorderHandle;
  /** default: core capturePlace.ts (W1's bodies) */
  place?: { voiceOverPlacement: typeof coreVoiceOverPlacement; statedLatencySamples: typeof coreStatedLatency };
  newSession?: () => string;
  /** the file name; default «קריינות 2026-12-02 14.32.wav» */
  name?: (at: Date) => string;
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  countdownSeconds?: number;
  /** how often the transport is checked while recording (ms; default 50) */
  pollMs?: number;
  /** how long play() may take to reach the session's ready (ms; default 5000) */
  clockWaitMs?: number;
  test?: CapturePorts['test'];
}
export interface VoiceOverHandle {
  prepare(): Promise<void>;
  start(): Promise<void>;
  /** the film during the take: normal or muted (output only) */
  setFilm(f: VoiceOverFilm): void;
  cancelCountdown(): void;
  /** stop and keep: playback stops, the queue drains, finish */
  stop(): Promise<Extract<VoiceOverState, { kind: 'done' }> | null>;
  /** the take dropped on the server; the microphone released */
  discard(): Promise<void>;
  /** dialog closed / unmount: a running take is kept (finished, interrupted); idempotent */
  release(): void;
  tracks(): readonly MediaStreamTrack[];
}

const pad = (n: number) => String(n).padStart(2, '0');
export const defaultVoiceOverName = (at: Date) => `קריינות ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.wav`;

export function createVoiceOverEngine(ports: VoiceOverPorts): VoiceOverHandle {
  const place = ports.place ?? { voiceOverPlacement: coreVoiceOverPlacement, statedLatencySamples: coreStatedLatency };
  const win = ports.win === undefined ? ((globalThis as { window?: Window }).window ?? null) : ports.win;
  const countdownS = Math.max(0, Math.floor(ports.countdownSeconds ?? 3));
  const pollMs = ports.pollMs ?? 50;
  const clockWaitMs = ports.clockWaitMs ?? 5000;
  const timeslice = ports.test?.timesliceMs ?? RECORDING_LIMITS.timesliceMs;

  let gen = 0;
  let phase: VoiceOverState['kind'] = 'idle';
  let ctx: AudioContext | null = null;
  let mic: StoryRecorderHandle | null = null;
  let micState: RecorderState = { kind: 'idle' };
  let micStopping = false;
  let unlisten: (() => void)[] = [];
  let uploader: Uploader | null = null;
  let session = '';
  let film: VoiceOverFilm = 'normal';
  let clock: { ctx: AudioContext; K: number; sampleRate: number } | null = null;
  let latencySamples = 0;
  let m0: number | null = null;
  let armed = false;
  let startedAt = 0;
  let warnings: CaptureProblem[] = [];
  let poll: ReturnType<typeof setInterval> | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;
  let countdown: { timer: ReturnType<typeof setTimeout> | null; cancel: () => void } | null = null;
  let ending: Promise<Extract<VoiceOverState, { kind: 'done' }> | null> | null = null;
  let fatal: CaptureProblem | null = null;

  const emit = (s: VoiceOverState) => { phase = s.kind; ports.onState(s); };
  const sr = () => ctx?.sampleRate ?? 0;
  const msOf = (samples: number) => (sr() ? Math.round((samples / sr()) * 1000) : 0);
  const trackLatency = () => (mic?.tracks()[0]?.getSettings?.() as { latency?: number } | undefined)?.latency;
  const stated = () => (ctx ? place.statedLatencySamples(ctx.outputLatency || 0, ctx.baseLatency || 0, trackLatency(), ctx.sampleRate) : 0);
  const emitRecording = () => {
    if (phase !== 'recording') return;
    emit({ kind: 'recording', elapsedMs: Math.max(0, Math.round(ports.now() - startedAt)), savedBytes: uploader?.savedBytes() ?? 0, backlogBytes: uploader?.backlogBytes() ?? 0, warnings: [...warnings], latencySamples, latencyMs: msOf(latencySamples), film });
  };
  const timers = () => {
    if (poll !== null) { clearInterval(poll); poll = null; }
    if (ticker !== null) { clearInterval(ticker); ticker = null; }
    if (countdown) { const c = countdown; countdown = null; if (c.timer !== null) clearTimeout(c.timer); c.cancel(); }
  };
  /** THE release of the microphone (its tracks stopped by the story engine; the player's context is never closed). Idempotent. */
  const releaseMic = () => {
    timers();
    for (const off of unlisten.splice(0)) { try { off(); } catch { /* gone */ } }
    const m = mic;
    mic = null;
    if (m) { micStopping = true; try { m.release(); } catch { /* released */ } }
  };
  const fail = (p: CaptureProblem) => {
    gen++;
    releaseMic();
    if (uploader) { void uploader.discard(); uploader = null; }
    ports.player.setMonitorGainDb(null);
    emit({ kind: 'failed', problem: p });
  };

  const onBlock = (b: RecorderSinkBlock) => {
    if (!armed || !uploader) return; // blocks before the session's ready are not part of the take
    if (clockChanged()) { void end('transport'); return; }
    if (m0 === null) m0 = b.frame ?? Math.round((ctx?.currentTime ?? 0) * b.rate) - b.samples.length;
    uploader.push(pcmBytes(b.samples));
  };
  const clockChanged = () => { const c = ports.player.captureClock(); return !c || c !== clock || c.K !== clock.K; };
  const onMicState = (s: RecorderState) => {
    micState = s;
    if ((s.kind === 'stopped' || s.kind === 'limit') && !micStopping && (phase === 'recording' || phase === 'countdown')) void end('microphone');
  };
  const onUploaderEvent = (e: UploaderEvent) => {
    if (e.kind === 'progress') { emitRecording(); return; }
    if (e.kind === 'warn') { if (!warnings.some((w) => w.kind === 'backlog-warn')) warnings.push(e.problem); emitRecording(); return; }
    if (e.kind === 'warn-cleared') { warnings = warnings.filter((w) => w.kind !== 'backlog-warn'); emitRecording(); return; }
    if (!warnings.some((w) => w.kind === e.problem.kind)) warnings.push(e.problem);
    if (e.kind === 'failed') fatal ??= e.problem;
    const why: VoiceOverEnd = e.problem.kind === 'backlog-stop' ? 'backlog-stop' : e.problem.kind === 'cap-reached' ? 'cap-reached' : e.problem.kind === 'disk-full' ? 'disk-full' : 'failed';
    if (phase === 'recording') void end(why);
  };

  function end(endedBy: VoiceOverEnd): Promise<Extract<VoiceOverState, { kind: 'done' }> | null> {
    if (ending) return ending;
    if (phase !== 'recording') {
      gen++;
      releaseMic();
      ports.player.setMonitorGainDb(null);
      if (uploader) { void uploader.discard(); uploader = null; }
      if (phase !== 'idle' && phase !== 'failed' && phase !== 'done') emit({ kind: 'idle' });
      return Promise.resolve(null);
    }
    ending = (async () => {
      const stopAt = ports.now();
      emit({ kind: 'finishing', endedBy });
      armed = false;
      if (mic) { micStopping = true; try { mic.stop(); } catch { /* released */ } }
      releaseMic();
      if (endedBy !== 'transport') ports.pause(); // the transport already changed by itself otherwise
      ports.player.setMonitorGainDb(null);
      const up = uploader!;
      const interrupted = endedBy === 'page' || endedBy === 'released' || endedBy === 'microphone' || endedBy === 'backlog-stop' || endedBy === 'cap-reached' || endedBy === 'disk-full' || endedBy === 'failed';
      let record: VoiceOverRecord | null = null;
      let placement: VoiceOverPlacement | null = null;
      if (m0 !== null && clock) {
        try {
          placement = place.voiceOverPlacement({ m0, K: clock.K, latencySamples, sampleRate: clock.sampleRate }, ports.frameRate());
          record = { anchor: placement.anchor, sampleRate: clock.sampleRate, latencySamples, latencySource: 'stated' };
        } catch (e) {
          fatal ??= { kind: 'server', code: 'placement_failed', message: String((e as Error)?.message ?? e).slice(0, 200) };
        }
      }
      let importJobId: string | null = null;
      let serverInterrupted = false;
      if (record) {
        const a = await up.finish({ activeMs: Math.max(0, Math.min(24 * 3600_000, Math.round(stopAt - startedAt))), startOffsetUs: 0, voiceOver: record, ...(interrupted ? { interrupted: true as const } : {}) });
        importJobId = a?.importJob.jobId ?? null;
        serverInterrupted = !!a?.interrupted;
      } else await up.discard(); // nothing after playback began, or no placement: no take to keep
      uploader = null;
      gen++;
      if (!importJobId && fatal) { emit({ kind: 'failed', problem: fatal }); return null; }
      const done: Extract<VoiceOverState, { kind: 'done' }> = { kind: 'done', session, importJobId, voiceOver: record, placement, endedBy, interrupted: interrupted || serverInterrupted };
      emit(done);
      return done;
    })();
    return ending;
  }

  return {
    async prepare() {
      const myGen = ++gen;
      releaseMic();
      if (uploader) { void uploader.discard(); uploader = null; }
      ending = null; fatal = null; warnings = []; m0 = null; armed = false; clock = null; micStopping = false; micState = { kind: 'idle' };
      emit({ kind: 'preparing' });
      const c = await ports.player.prepareCapture();
      if (myGen !== gen) return;
      if (!c) { fail({ kind: 'no-api' }); return; }
      ctx = c;
      if (win) {
        // registered before the microphone's own pagehide listener, so the take ends as 'page'
        const pagehide = () => { void end('page'); };
        win.addEventListener('pagehide', pagehide);
        unlisten.push(() => win.removeEventListener('pagehide', pagehide));
      }
      const m = (ports.createMic ?? createStoryRecorder)({
        getUserMedia: (k) => ports.getUserMedia(k),
        createContext: () => c,
        sharedContext: c,
        endOnHidden: false,
        onBlock,
        onState: onMicState,
      });
      mic = m;
      await m.start();
      if (myGen !== gen) { m.release(); return; }
      const ms = micState as RecorderState;
      if (ms.kind !== 'recording') { fail(ms.kind === 'denied' ? { kind: 'denied', what: 'microphone' } : ms.kind === 'no-device' ? { kind: 'busy' } : { kind: 'no-api' }); return; }
      let l = 0;
      try { l = stated(); } catch (e) { fail({ kind: 'server', code: 'capture_not_built', message: String((e as Error)?.message ?? e).slice(0, 200) }); return; }
      emit({ kind: 'ready', latencySamples: l, latencyMs: msOf(l), sampleRate: c.sampleRate });
    },

    async start() {
      if (phase !== 'ready' || !ctx || !mic) return;
      const myGen = gen;
      if (countdownS > 0) {
        const ok = await new Promise<boolean>((resolve) => {
          let left = countdownS;
          const c = { timer: null as ReturnType<typeof setTimeout> | null, cancel: () => resolve(false) };
          countdown = c;
          const step = () => {
            if (myGen !== gen || countdown !== c) { resolve(false); return; }
            if (left === 0) { countdown = null; resolve(true); return; }
            emit({ kind: 'countdown', left });
            left--;
            c.timer = setTimeout(step, 1000);
          };
          step();
        });
        if (!ok || myGen !== gen) return;
      }
      session = (ports.newSession ?? newSessionId)();
      const rate = ctx.sampleRate;
      uploader = createUploader({
        api: ports.api, projectId: ports.projectId, onEvent: onUploaderEvent,
        body: { kind: 'voice', session, mime: 'audio/wav', name: (ports.name ?? defaultVoiceOverName)(new Date()), pcm: { sampleRate: rate, channels: 1 } },
        minPartBytes: Math.round((rate * 2 * timeslice) / 1000),
        limits: { ...(ports.test?.backlogWarnBytes ? { backlogWarnBytes: ports.test.backlogWarnBytes } : {}), ...(ports.test?.backlogStopBytes ? { backlogStopBytes: ports.test.backlogStopBytes } : {}) },
      });
      ports.player.setMonitorGainDb(film === 'muted' ? -Infinity : null);
      phase = 'recording'; // a stop during play() ends the take properly
      startedAt = ports.now();
      await ports.play();
      // K only after the session's ready
      const deadline = ports.now() + clockWaitMs;
      let c = ports.player.captureClock();
      while (!c && myGen === gen && !ending && ports.now() < deadline) { await new Promise((r) => setTimeout(r, Math.min(pollMs, 20))); c = ports.player.captureClock(); }
      if (myGen !== gen || ending) return;
      if (!c) { ports.pause(); fail({ kind: 'server', code: 'no_playback_clock', message: 'playback did not start on the audio clock' }); return; }
      if (c.ctx !== ctx) { ports.pause(); fail({ kind: 'server', code: 'context_replaced', message: 'the player\'s audio context changed after the microphone opened in it' }); return; }
      clock = c;
      try { latencySamples = stated(); } catch (e) { ports.pause(); fail({ kind: 'server', code: 'capture_not_built', message: String((e as Error)?.message ?? e).slice(0, 200) }); return; }
      startedAt = ports.now();
      armed = true;
      emitRecording();
      poll = setInterval(() => { if (phase === 'recording' && clockChanged()) void end('transport'); }, pollMs);
      ticker = setInterval(emitRecording, 1000);
    },

    setFilm(f) {
      film = f;
      if (phase === 'recording') { ports.player.setMonitorGainDb(f === 'muted' ? -Infinity : null); emitRecording(); }
    },

    cancelCountdown() {
      if (phase !== 'countdown' && !countdown) return;
      gen++;
      releaseMic();
      emit({ kind: 'idle' });
    },

    stop: () => end('stop'),

    async discard() {
      gen++;
      const wasRecording = phase === 'recording';
      armed = false;
      releaseMic();
      if (wasRecording) ports.pause();
      ports.player.setMonitorGainDb(null);
      const up = uploader;
      uploader = null;
      if (up) await up.discard();
      emit({ kind: 'idle' });
    },

    release() {
      if (phase === 'recording') { void end('released'); return; }
      gen++;
      releaseMic();
    },

    tracks: () => mic?.tracks() ?? [],
  };
}
