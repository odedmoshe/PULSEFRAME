/**
 * «הקלטה» — the capture engine: the screen, the camera and the microphone recorded together, each take uploaded while it runs (wave 8
 * capture; capture.contract.ts header — every rule there has its own test in capture.engine.test.ts). BUILDER W2.
 *
 * Flow: prepare() opens every stream BEFORE the countdown (the browser's prompts first) → start(): the countdown, then every
 * MediaRecorder started in ONE task and the voice armed in the same task → chunks go to one upload queue per take (uploader.ts) →
 * stop() stops the recorders, releases every track, drains the queues and finishes each take with what the page measured.
 *
 * Measured, labelled so (C11, R5): `startOffsetUs` of a take = its start minus the session's earliest start, on the performance clock,
 * rounded ONCE to µs. A picture take's start is its MediaRecorder 'start' event timeStamp (the probe saw ~111 ms from start() to the
 * event: an unknown pipeline term); the voice's start is the performance time of its first sample, mapped from the context frame the
 * worklet reported (C10c) through the context's output timestamp less its stated output latencies and the track's stated latency.
 *
 * PRIVACY (the lead reviews every line that releases a track): `releaseAll()` stops EVERY track of the screen and camera streams and
 * releases the microphone engine (which stops its tracks and closes its own context). It runs on stop (right after the recorders are
 * asked to stop, before the uploads drain), discard, cancelCountdown, release (dialog closed/unmount), pagehide, a failure after any
 * stream was granted, and when a stream is granted only after the engine moved on (the late stream is stopped at once). A hidden page
 * never ends a take (the owner switches to the program being recorded); pagehide does; Chromium's "Stop sharing" (a video track's
 * 'ended') stops and keeps the take. No pause in version 1.
 */
import { RECORDING_LIMITS, RECORDING_SURFACES, type RecordingCreateBody, type RecordingKind } from '@pulseframe/core';
import { createRecorder as createStoryRecorder } from '../story/recorder.ts';
import type { RecorderPorts, RecorderSinkBlock, RecorderState, StoryRecorderHandle } from '../story/recorder.contract.ts';
import { captureApi } from './captureApi.ts';
import { CAPTURE_MIME_PREFERENCE, extensionForMime, type CaptureHandle, type CaptureOptions, type CapturePorts, type CaptureProblem, type CaptureState } from './capture.contract.ts';
import { createUploader, type Uploader, type UploaderEvent } from './uploader.ts';

/** What the engine needs beyond the frozen CapturePorts (defaults are the browser's). */
export interface CaptureEngineSetup {
  projectId: string;
  /** the microphone engine (default: the story recorder engine) */
  createMic?: (p: RecorderPorts) => StoryRecorderHandle;
  /** the microphone's own AudioContext (default: new AudioContext()) */
  createAudioContext?: () => AudioContext;
  /** the file name of a take (no device label); default «הקלטת מסך 2026-12-02 14.32.mkv» */
  name?: (kind: RecordingKind, ext: string, at: Date) => string;
  /** a new session id matching RECORDING_SESSION_RE */
  newSession?: () => string;
  /** where pagehide is heard (default globalThis.window); null = nowhere */
  win?: Pick<Window, 'addEventListener' | 'removeEventListener'> | null;
  /** seconds of the countdown (default 3) */
  countdownSeconds?: number;
}

const LABEL: Record<RecordingKind, string> = { screen: 'הקלטת מסך', camera: 'הקלטת מצלמה', voice: 'הקלטת קול' };
const pad = (n: number) => String(n).padStart(2, '0');
export const defaultTakeName = (kind: RecordingKind, ext: string, at: Date) => `${LABEL[kind]} ${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.${ext}`;
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export function newSessionId(): string {
  const b = new Uint8Array(16);
  globalThis.crypto.getRandomValues(b);
  return `rec_${Array.from(b, (x) => ALNUM[x % ALNUM.length]).join('')}`;
}

/** The first type of CAPTURE_MIME_PREFERENCE the browser can record, or null (state no-codec). */
export function chooseMime(isTypeSupported: (m: string) => boolean): string | null {
  for (const m of CAPTURE_MIME_PREFERENCE) { try { if (isTypeSupported(m)) return m; } catch { /* a browser that throws on a type does not record it */ } }
  return null;
}
/** The screen constraints (C10: display audio raw). */
export function displayConstraints(o: Pick<CaptureOptions, 'rate' | 'computerSound'>): DisplayMediaStreamOptions {
  return {
    video: { frameRate: { ideal: o.rate } },
    audio: o.computerSound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
    systemAudio: 'include', surfaceSwitching: 'exclude', selfBrowserSurface: 'exclude',
  } as DisplayMediaStreamOptions;
}
/** The camera constraints: ideal only, so it never throws OverconstrainedError. */
export function cameraConstraints(o: Pick<CaptureOptions, 'rate'>): MediaStreamConstraints {
  return { video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: o.rate } }, audio: false };
}
/** A media error as a CaptureProblem (each has its sentence in i18n capture.*). */
export function mediaProblem(e: unknown, what: 'screen' | 'camera' | 'microphone'): CaptureProblem {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return { kind: 'denied', what };
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return { kind: 'no-device', what };
  if (name === 'NotReadableError' || name === 'AbortError') return { kind: 'busy' };
  if (name === 'TypeError' || e instanceof TypeError) return { kind: 'no-api' };
  return { kind: 'server', code: name || 'media_error', message: String((e as Error)?.message ?? e).slice(0, 200) };
}
/**
 * The performance time (ms) of the sample at context frame `frame` as it was CAPTURED — a measurement on stated figures, labelled so:
 * with getOutputTimestamp, the frame's output time less the context's stated output latencies (= when it was processed); without it,
 * now less how far the context's clock is past the frame. Minus the track's stated input latency in both cases.
 */
export function sampleCaptureTimeMs(ctx: Pick<AudioContext, 'sampleRate' | 'currentTime' | 'outputLatency' | 'baseLatency'> & { getOutputTimestamp?: () => AudioTimestamp }, frame: number, nowMs: number, trackLatencySec: number | undefined): number {
  const sr = ctx.sampleRate;
  const ts = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  let ms: number;
  if (ts && typeof ts.contextTime === 'number' && typeof ts.performanceTime === 'number' && ts.performanceTime > 0) ms = ts.performanceTime + (frame / sr - ts.contextTime) * 1000 - ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
  else ms = nowMs - (ctx.currentTime - frame / sr) * 1000;
  return ms - (trackLatencySec ?? 0) * 1000;
}
/** startOffsetUs of each take: start − the earliest start, rounded once to µs (clamped to the record's 0..60 s). */
export function startOffsetsUs(starts: Partial<Record<RecordingKind, number>>): Partial<Record<RecordingKind, number>> {
  const vals = Object.values(starts).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!vals.length) return {};
  const earliest = Math.min(...vals);
  const out: Partial<Record<RecordingKind, number>> = {};
  for (const [k, v] of Object.entries(starts) as [RecordingKind, number | undefined][]) if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(60_000_000, Math.max(0, Math.round((v - earliest) * 1000)));
  return out;
}
/** 16-bit little-endian bytes of a block (a copy; big-endian hosts swap). */
const LITTLE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
export function pcmBytes(samples: Int16Array): Uint8Array {
  const out = new Uint8Array(samples.byteLength);
  if (LITTLE) { out.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)); return out; }
  const v = new DataView(out.buffer);
  for (let i = 0; i < samples.length; i++) v.setInt16(2 * i, samples[i]!, true);
  return out;
}

/** The browser's ports (navigator.mediaDevices, MediaRecorder, the recording routes). A missing API throws TypeError → no-api. */
export function browserCapturePorts(onState: (s: CaptureState) => void, test?: CapturePorts['test']): CapturePorts {
  const md = (globalThis as { navigator?: Navigator }).navigator?.mediaDevices;
  const MR = (globalThis as { MediaRecorder?: typeof MediaRecorder }).MediaRecorder;
  return {
    getDisplayMedia: (c) => (md?.getDisplayMedia ? md.getDisplayMedia(c) : Promise.reject(new TypeError('getDisplayMedia is not available'))),
    getUserMedia: (c) => (md?.getUserMedia ? md.getUserMedia(c) : Promise.reject(new TypeError('getUserMedia is not available'))),
    isTypeSupported: (m) => !!MR?.isTypeSupported?.(m),
    createRecorder: (s, o) => { if (!MR) throw new TypeError('MediaRecorder is not available'); return new MR(s, o); },
    isSecureContext: () => !!(globalThis as { isSecureContext?: boolean }).isSecureContext,
    now: () => performance.now(),
    api: captureApi,
    onState,
    ...(test ? { test } : {}),
  };
}

interface Take {
  kind: RecordingKind;
  recorder: MediaRecorder | null;
  uploader: Uploader;
  startMs: number | null;
  stopped: Promise<void>;
  markStopped: () => void;
}

export function createCaptureEngine(ports: CapturePorts, setup: CaptureEngineSetup): CaptureHandle {
  const timeslice = ports.test?.timesliceMs ?? RECORDING_LIMITS.timesliceMs;
  const win = setup.win === undefined ? ((globalThis as { window?: Window }).window ?? null) : setup.win;
  const countdownS = Math.max(0, Math.floor(setup.countdownSeconds ?? 3));

  let gen = 0;
  let phase: CaptureState['kind'] = 'idle';
  let opts: CaptureOptions | null = null;
  let mime: string | null = null;
  let display: MediaStream | null = null, camera: MediaStream | null = null;
  let mic: StoryRecorderHandle | null = null;
  let micCtx: AudioContext | null = null;
  let micState: RecorderState = { kind: 'idle' };
  let micStopping = false;
  let unlisten: (() => void)[] = [];
  let takes: Take[] = [];
  let session = '';
  let startedAt = 0;
  let voiceArmed = false, voiceStartMs: number | null = null;
  let warnings: CaptureProblem[] = [];
  let pendingWarnings: CaptureProblem[] = [];
  let ticker: ReturnType<typeof setInterval> | null = null;
  let countdown: { timer: ReturnType<typeof setTimeout> | null; cancel: () => void } | null = null;
  let finishing: Promise<{ session: string; importJobIds: string[] }> | null = null;
  let fatal: CaptureProblem | null = null;

  const emit = (s: CaptureState) => { phase = s.kind; ports.onState(s); };
  const emitRecording = () => {
    if (phase !== 'recording') return;
    emit({ kind: 'recording', elapsedMs: Math.max(0, Math.round(ports.now() - startedAt)), savedBytes: takes.reduce((n, t) => n + t.uploader.savedBytes(), 0), backlogBytes: takes.reduce((n, t) => n + t.uploader.backlogBytes(), 0), warnings: [...warnings] });
  };
  /** every take's startOffsetUs as known so far goes to its queue (sent in a heartbeat; lead after W1: kept if the server finishes the take) */
  const shareOffsets = () => {
    const offsets = startOffsetsUs(Object.fromEntries(takes.filter((t) => t.startMs !== null).map((t) => [t.kind, t.startMs!])));
    for (const t of takes) { const o = offsets[t.kind]; if (o !== undefined) t.uploader.setStartOffsetUs(o); }
  };
  const addWarning = (p: CaptureProblem) => { if (!warnings.some((w) => w.kind === p.kind)) warnings.push(p); };

  /** THE release of every track (privacy). Idempotent. */
  const releaseAll = () => {
    for (const off of unlisten.splice(0)) { try { off(); } catch { /* gone */ } }
    for (const s of [display, camera]) for (const t of s?.getTracks() ?? []) { try { t.stop(); } catch { /* already ended */ } }
    display = null; camera = null;
    const m = mic;
    mic = null;
    if (m) { micStopping = true; try { m.release(); } catch { /* released */ } }
    if (ticker !== null) { clearInterval(ticker); ticker = null; }
    if (countdown) { const c = countdown; countdown = null; if (c.timer !== null) clearTimeout(c.timer); c.cancel(); }
  };
  const stopStream = (s: MediaStream) => { for (const t of s.getTracks()) { try { t.stop(); } catch { /* ended */ } } };
  const allTracks = (): MediaStreamTrack[] => [...(display?.getTracks() ?? []), ...(camera?.getTracks() ?? []), ...(mic?.tracks() ?? [])];

  const fail = (p: CaptureProblem) => {
    gen++;
    releaseAll();
    for (const t of takes) void t.uploader.discard();
    takes = [];
    emit({ kind: 'failed', problem: p });
  };

  const onVoiceBlock = (b: RecorderSinkBlock) => {
    if (!voiceArmed) return; // blocks before the recorders start are not part of the take
    const take = takes.find((t) => t.kind === 'voice');
    if (!take) return;
    if (voiceStartMs === null) {
      const nowMs = ports.now();
      const track = mic?.tracks()[0];
      const latency = (track?.getSettings?.() as { latency?: number } | undefined)?.latency;
      const ctx = micCtx;
      if (ctx) {
        const frame = b.frame ?? Math.round(ctx.currentTime * ctx.sampleRate) - b.samples.length;
        voiceStartMs = sampleCaptureTimeMs(ctx, frame, nowMs, latency);
      } else voiceStartMs = nowMs - (b.samples.length / b.rate) * 1000;
      take.startMs = voiceStartMs;
      shareOffsets();
    }
    take.uploader.push(pcmBytes(b.samples));
  };
  const onMicState = (s: RecorderState) => {
    micState = s;
    // the microphone ended by itself (pagehide, unplugged, permission revoked) while recording: stop and keep
    if ((s.kind === 'stopped' || s.kind === 'limit') && !micStopping && phase === 'recording') void stopAndKeep(true);
  };

  const onUploaderEvent = (e: UploaderEvent) => {
    if (e.kind === 'progress') { emitRecording(); return; }
    if (e.kind === 'warn') { addWarning(e.problem); emitRecording(); return; }
    if (e.kind === 'warn-cleared') { if (!takes.some((t) => t.uploader.backlogBytes() >= (ports.test?.backlogWarnBytes ?? RECORDING_LIMITS.backlogWarnBytes))) warnings = warnings.filter((w) => w.kind !== 'backlog-warn'); emitRecording(); return; }
    addWarning(e.problem);
    if (e.kind === 'failed') fatal ??= e.problem;
    if (phase === 'recording') void stopAndKeep(true); else emitRecording();
  };

  async function stopAndKeep(interrupted: boolean): Promise<{ session: string; importJobIds: string[] }> {
    if (finishing) return finishing;
    if (phase !== 'recording') {
      // nothing recorded yet: everything released, no job row
      gen++;
      releaseAll();
      if (phase !== 'idle' && phase !== 'done' && phase !== 'failed') emit({ kind: 'idle' });
      return { session, importJobIds: [] };
    }
    finishing = (async () => {
      const stopAt = ports.now();
      emit({ kind: 'finishing', takes: takes.map((t) => ({ kind: t.kind, importJobId: null })) });
      for (const t of takes) {
        if (t.recorder && t.recorder.state !== 'inactive') { try { t.recorder.stop(); } catch { t.markStopped(); } } else t.markStopped();
      }
      const screenTrack = display?.getVideoTracks()[0];
      const surfaceRaw = (screenTrack?.getSettings?.() as { displaySurface?: string } | undefined)?.displaySurface;
      const surface = (RECORDING_SURFACES as readonly string[]).includes(surfaceRaw ?? '') ? (surfaceRaw as (typeof RECORDING_SURFACES)[number]) : undefined;
      const computerSound = !!opts?.computerSound && computerSoundDelivered;
      // the worklet's partial block (under one block) reaches the take before the microphone stops (bounded wait, lead after W2)
      // only on the stop button: every other end (release, pagehide, Stop sharing, the queue) releases the microphone at once
      if (!interrupted && mic?.flush) { try { await mic.flush(); } catch { /* released meanwhile */ } }
      if (mic) { micStopping = true; try { mic.stop(); } catch { /* released */ } }
      releaseAll(); // privacy first: every track stops now; the recorders deliver their last chunk from what they hold
      await Promise.race([Promise.all(takes.map((t) => t.stopped)), new Promise((r) => setTimeout(r, 5000))]);
      for (const t of takes) if (t.startMs === null && t.kind !== 'voice') t.startMs = startedAt; // no start event seen: the start() call's time
      const offsets = startOffsetsUs(Object.fromEntries(takes.filter((t) => t.startMs !== null).map((t) => [t.kind, t.startMs!])));
      const answers = await Promise.all(takes.map((t) => t.uploader.finish({
        activeMs: Math.max(0, Math.min(24 * 3600_000, Math.round(stopAt - (t.startMs ?? startedAt)))),
        startOffsetUs: offsets[t.kind] ?? 0,
        ...(t.kind === 'screen' ? { computerSound, ...(surface ? { surface } : {}) } : {}),
        ...(interrupted ? { interrupted: true as const } : {}),
      })));
      const importJobIds = answers.flatMap((a) => (a ? [a.importJob.jobId] : []));
      gen++;
      if (!importJobIds.length && fatal) emit({ kind: 'failed', problem: fatal });
      else emit({ kind: 'done', session, importJobIds, interrupted: interrupted || answers.some((a) => !!a?.interrupted) });
      return { session, importJobIds };
    })();
    return finishing;
  }
  let computerSoundDelivered = false;

  return {
    async prepare(o) {
      const myGen = ++gen;
      releaseAll();
      for (const t of takes) void t.uploader.discard();
      takes = []; warnings = []; pendingWarnings = []; finishing = null; fatal = null; voiceArmed = false; voiceStartMs = null; micState = { kind: 'idle' }; micStopping = false;
      opts = o;
      if (!ports.isSecureContext()) { emit({ kind: 'failed', problem: { kind: 'insecure' } }); return; }
      mime = chooseMime((m) => ports.isTypeSupported(m));
      if (!mime) { emit({ kind: 'failed', problem: { kind: 'no-codec' } }); return; }
      emit({ kind: 'asking' });
      const late = (s: MediaStream) => { stopStream(s); }; // granted after the engine moved on
      try {
        if (o.mode !== 'camera') {
          let s: MediaStream;
          try { s = await ports.getDisplayMedia(displayConstraints(o)); } catch (e) { if (myGen === gen) fail(mediaProblem(e, 'screen')); return; }
          if (myGen !== gen) { late(s); return; }
          display = s;
          if (o.computerSound && !s.getAudioTracks().length) pendingWarnings.push({ kind: 'no-computer-sound' });
        }
        if (o.mode !== 'screen') {
          let s: MediaStream;
          try { s = await ports.getUserMedia(cameraConstraints(o)); } catch (e) { if (myGen === gen) fail(mediaProblem(e, 'camera')); return; }
          if (myGen !== gen) { late(s); return; }
          camera = s;
        }
        if (o.microphone) {
          const m = (setup.createMic ?? createStoryRecorder)({
            getUserMedia: (c) => ports.getUserMedia(c),
            createContext: () => (micCtx = (setup.createAudioContext ?? (() => new AudioContext()))()),
            onState: onMicState,
            endOnHidden: false,
            onBlock: onVoiceBlock,
          });
          mic = m;
          micStopping = false;
          await m.start();
          if (myGen !== gen) { m.release(); return; }
          const ms = micState as RecorderState;
          if (ms.kind !== 'recording') { fail(ms.kind === 'denied' ? { kind: 'denied', what: 'microphone' } : ms.kind === 'no-device' ? { kind: 'no-device', what: 'microphone' } : { kind: 'no-api' }); return; }
        }
        // "Stop sharing" or a camera that went away: before start it cancels; while recording it stops and keeps
        for (const t of [...(display?.getVideoTracks() ?? []), ...(camera?.getVideoTracks() ?? [])]) {
          const ended = () => { if (myGen !== gen && phase !== 'recording') return; if (phase === 'recording') void stopAndKeep(true); else if (phase === 'ready' || phase === 'countdown') { gen++; releaseAll(); emit({ kind: 'idle' }); } };
          t.addEventListener?.('ended', ended);
          unlisten.push(() => t.removeEventListener?.('ended', ended));
        }
        if (win) {
          const pagehide = () => { if (phase === 'recording') void stopAndKeep(true); else { gen++; releaseAll(); } };
          win.addEventListener('pagehide', pagehide);
          unlisten.push(() => win.removeEventListener('pagehide', pagehide));
        }
        emit({ kind: 'ready', previews: { camera } });
      } catch (e) {
        if (myGen === gen) fail(mediaProblem(e, 'screen'));
      }
    },

    async start() {
      if (phase !== 'ready' || !opts || !mime) return;
      const o = opts;
      const myGen = gen;
      // the countdown
      if (o.countdown && countdownS > 0) {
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
      // recorders and queues (no request has been made before this point: Esc in the countdown leaves no job row)
      session = (setup.newSession ?? newSessionId)();
      const at = new Date();
      const nameOf = setup.name ?? defaultTakeName;
      const made: Take[] = [];
      try {
        const add = (kind: RecordingKind, recorder: MediaRecorder | null, recMime: string, extra: Partial<RecordingCreateBody>, minPartBytes = 0) => {
          let markStopped!: () => void;
          const stopped = new Promise<void>((r) => { markStopped = r; });
          const body: RecordingCreateBody = { kind, session, mime: recMime, name: nameOf(kind, extensionForMime(recMime), at), ...extra };
          const take: Take = { kind, recorder, startMs: null, stopped, markStopped, uploader: null as unknown as Uploader };
          take.uploader = createUploader({ api: ports.api, projectId: setup.projectId, body, onEvent: onUploaderEvent, minPartBytes, limits: { ...(ports.test?.backlogWarnBytes ? { backlogWarnBytes: ports.test.backlogWarnBytes } : {}), ...(ports.test?.backlogStopBytes ? { backlogStopBytes: ports.test.backlogStopBytes } : {}) } });
          if (recorder) {
            recorder.addEventListener('dataavailable', (ev: Event) => { const d = (ev as BlobEvent).data; if (d && d.size > 0) take.uploader.push(d); });
            recorder.addEventListener('start', (ev: Event) => { if (take.startMs === null) { take.startMs = ev.timeStamp; shareOffsets(); } });
            recorder.addEventListener('stop', () => markStopped());
            recorder.addEventListener('error', () => { addWarning({ kind: 'server', code: 'recorder_error', message: 'the browser\'s recorder reported an error' }); if (phase === 'recording') void stopAndKeep(true); });
          }
          made.push(take);
        };
        const rate = { num: o.rate, den: 1 };
        if (display) {
          const r = ports.createRecorder(display, { mimeType: mime, videoBitsPerSecond: o.rate === 60 ? RECORDING_LIMITS.bitsPerSecond.screen60 : RECORDING_LIMITS.bitsPerSecond.screen30 });
          add('screen', r, r.mimeType || mime, { rate });
        }
        if (camera) {
          const r = ports.createRecorder(camera, { mimeType: mime, videoBitsPerSecond: RECORDING_LIMITS.bitsPerSecond.camera });
          add('camera', r, r.mimeType || mime, { rate });
        }
        if (mic && micState.kind === 'recording') {
          const sr = micState.rate;
          add('voice', null, 'audio/wav', { pcm: { sampleRate: sr, channels: 1 } }, Math.round((sr * 2 * timeslice) / 1000));
        }
      } catch (e) {
        for (const t of made) void t.uploader.discard();
        fail(mediaProblem(e, 'screen'));
        return;
      }
      takes = made;
      computerSoundDelivered = !!display?.getAudioTracks().some((t) => t.readyState === 'live');
      warnings = [...pendingWarnings];
      // every recorder in ONE task, the voice armed in the same task
      startedAt = ports.now();
      phase = 'recording';
      try {
        for (const t of takes) t.recorder?.start(timeslice);
        voiceArmed = true;
      } catch (e) {
        fail(mediaProblem(e, 'screen'));
        return;
      }
      emitRecording();
      ticker = setInterval(emitRecording, 1000);
    },

    cancelCountdown() {
      if (phase !== 'countdown' && !countdown) return;
      gen++;
      releaseAll(); // resolves the countdown as cancelled; start() returns without a request
      emit({ kind: 'idle' });
    },

    stop: () => stopAndKeep(false),

    async discard() {
      gen++;
      for (const t of takes) { if (t.recorder && t.recorder.state !== 'inactive') { try { t.recorder.stop(); } catch { /* inactive */ } } }
      releaseAll();
      const all = takes;
      takes = [];
      await Promise.all(all.map((t) => t.uploader.discard()));
      emit({ kind: 'idle' });
    },

    release() {
      if (phase === 'recording') { void stopAndKeep(true); return; } // never cut: what was recorded is kept
      gen++;
      releaseAll();
    },

    tracks: allTracks,
  };
}
