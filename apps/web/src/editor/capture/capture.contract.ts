/**
 * «הקלטה» — the browser engines' contract (wave 8 `capture`; plan §3.5 as corrected by verify C3, C6, C9, C10, C12 and the lead's cuts).
 * LEAD-OWNED and frozen after the pre-pass. BUILDER W2 builds capture.engine.ts, uploader.ts and voiceOver.engine.ts against these ports
 * (fakes in unit tests, as story/recorder.contract.ts), the story engine's additive options (`onBlock`, `sharedContext`; `endOnHidden`
 * landed in the pre-pass), the worklet's first-sample frame (apps/web/public/pf-recorder.js) and the Player's three capture methods
 * (player.ts stubs). BUILDER W3 builds the interface on the handles.
 *
 * Rules W2 keeps (each with its own unit test):
 *  - Streams are opened BEFORE the countdown (prompts first). Screen: getDisplayMedia({ video: { frameRate: { ideal } }, audio:
 *    computerSound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false, systemAudio: 'include',
 *    surfaceSwitching: 'exclude', selfBrowserSurface: 'exclude' }) (C10: display audio raw). Camera: getUserMedia ideal-only (never
 *    OverconstrainedError). Mic: the story recorder engine with endOnHidden:false and onBlock (raw PCM parts, no accumulation, C6).
 *  - Codec: the first of CAPTURE_MIME_PREFERENCE MediaRecorder.isTypeSupported accepts; the RECORDED mime is recorder.mimeType (it may be
 *    'video/x-matroska;codecs=avc1,opus', C12: the file is named .mkv then); none → 'no-codec'.
 *  - Start: every recorder in one task after the countdown; each MediaRecorder's start-event timeStamp and the voice's first-sample time
 *    give startOffsetUs = start − earliest, rounded once to µs (a measurement, labelled; ~111 ms start latency seen in the probe, R5).
 *  - Chunks: MediaRecorder.start(RECORDING_LIMITS.timesliceMs); every blob/PCM block to the uploader: one request at a time per take,
 *    in order, retry with backoff, warn at backlogWarnBytes, stop and keep at backlogStopBytes; heartbeat every heartbeatMs.
 *  - A hidden page does NOT end any take; pagehide does; Chromium's "Stop sharing" (track ended) stops and keeps. Every track is
 *    stopped on stop, discard, close, pagehide and failure (readyState 'ended'). No pause in version 1.
 *  - Voice-over (C10): prepareCapture() BEFORE the mic opens (the player's context at the document's rate exists); K only after the
 *    session's ready; ANY transport change (seek, pause, loop, end of sequence) ends the take; m0 = the frame of the first sample of the
 *    first block; latency = statedLatencySamples(...) labelled «לפי הדפדפן»; the film normal or muted on the output only, re-applied per
 *    playback session; the story engine's sharedContext never closes the player's context.
 */
import type { RecordingFinishBody, RecordingKind, VoiceOverPlacement } from '@pulseframe/core';

/** True once W2 has built the engines (the interface mounts only then; the proof reads it). */
export const CAPTURE_ENGINE_BUILT: boolean = true;

/** MediaRecorder types in the order asked (C12: Chromium may answer the first with Matroska). */
export const CAPTURE_MIME_PREFERENCE = ['video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] as const;
/** File extension for a recorder's reported type. */
export const extensionForMime = (mime: string): 'mkv' | 'webm' | 'mp4' | 'wav' => (mime.startsWith('video/x-matroska') ? 'mkv' : mime.startsWith('video/mp4') ? 'mp4' : mime.startsWith('audio/wav') ? 'wav' : 'webm');

export type CaptureMode = 'screen' | 'camera' | 'screen-camera';
export interface CaptureOptions {
  mode: CaptureMode;
  /** screen: the panel's 30 or 60 (default the project's rate when it is 30 or 60, else 30) */
  rate: 30 | 60;
  computerSound: boolean;
  microphone: boolean;
  countdown: boolean;
}
/** Why a capture could not start or stopped early — each has a sentence in i18n capture.ts (capture.*). */
export type CaptureProblem =
  | { kind: 'denied'; what: 'screen' | 'camera' | 'microphone' } | { kind: 'busy' }
  /** the browser found no such device (NotFoundError / OverconstrainedError; the microphone engine's 'no-device'): lead, after W2 */
  | { kind: 'no-device'; what: 'screen' | 'camera' | 'microphone' } | { kind: 'no-codec' } | { kind: 'insecure' } | { kind: 'no-api' }
  | { kind: 'no-computer-sound' } | { kind: 'backlog-warn' } | { kind: 'backlog-stop' } | { kind: 'cap-reached' } | { kind: 'disk-full' } | { kind: 'server'; code: string; message: string };
export type CaptureState =
  | { kind: 'idle' }
  | { kind: 'asking' }
  | { kind: 'ready'; previews: { camera: MediaStream | null } }
  | { kind: 'countdown'; left: number }
  | { kind: 'recording'; elapsedMs: number; savedBytes: number; backlogBytes: number; warnings: CaptureProblem[] }
  | { kind: 'finishing'; takes: { kind: RecordingKind; importJobId: string | null }[] }
  | { kind: 'done'; session: string; importJobIds: string[]; interrupted: boolean }
  | { kind: 'failed'; problem: CaptureProblem };

/** What the capture engine needs from the browser and the server (injected; the tests pass labelled fakes). */
export interface CapturePorts {
  getDisplayMedia(c: DisplayMediaStreamOptions): Promise<MediaStream>;
  getUserMedia(c: MediaStreamConstraints): Promise<MediaStream>;
  isTypeSupported(mime: string): boolean;
  createRecorder(stream: MediaStream, opts: MediaRecorderOptions): MediaRecorder;
  isSecureContext(): boolean;
  now(): number;
  /** the recording routes (captureApi.ts) */
  api: RecordingApiPort;
  onState(s: CaptureState): void;
  /** TEST/PROOF only: smaller backlog bounds and timeslice (labelled) */
  test?: { backlogWarnBytes?: number; backlogStopBytes?: number; timesliceMs?: number };
}
export interface CaptureHandle {
  /** opens every stream (the browser's prompts) and shows the camera preview; nothing is recorded yet */
  prepare(o: CaptureOptions): Promise<void>;
  /** countdown (if on) then every recorder in one task */
  start(): Promise<void>;
  /** Esc during the countdown: everything released, no job row */
  cancelCountdown(): void;
  /** stop and keep: the uploader drains, finish per take; resolves with the session's import job ids */
  stop(): Promise<{ session: string; importJobIds: string[] }>;
  /** «מחיקת ההקלטה»: every take discarded on the server, every track released */
  discard(): Promise<void>;
  /** dialog closed / unmount / pagehide: idempotent */
  release(): void;
  /** every track currently open (the release checks read readyState) */
  tracks(): readonly MediaStreamTrack[];
}

/** The recording routes as the engines use them (captureApi.ts implements it). */
export interface RecordingApiPort {
  create(projectId: string, body: import('@pulseframe/core').RecordingCreateBody): Promise<import('@pulseframe/core').RecordingCreateAnswer>;
  part(recordingId: string, seq: number, bytes: Blob | Uint8Array): Promise<import('@pulseframe/core').RecordingPartAnswer>;
  /** body: the take's startOffsetUs as measured so far (lead, after W1); the server keeps the last one */
  alive(recordingId: string, body?: import('@pulseframe/core').RecordingAliveBody): Promise<import('@pulseframe/core').RecordingAliveAnswer>;
  finish(recordingId: string, body: import('@pulseframe/core').RecordingFinishBody): Promise<import('@pulseframe/core').RecordingFinishAnswer>;
  discard(recordingId: string): Promise<import('@pulseframe/core').RecordingDiscardAnswer>;
}

/** The Player's capture methods (player.ts; W2 builds them, stubs until then). */
export interface PlayerCapturePort {
  /** ensureAudio(doc.settings.sampleRate) BEFORE the mic opens in the player's context (C10a); null when audio cannot start */
  prepareCapture(): Promise<AudioContext | null>;
  /** the live session's context, its integer origin K and rate; null before the session's ready or when not playing */
  captureClock(): { ctx: AudioContext; K: number; sampleRate: number } | null;
  /** output only, never an edit, never exported; null = normal; re-applied by the player on every new session */
  setMonitorGainDb(db: number | null): void;
}

// ------------------------------------------------------------------------------------------------ voice-over (W2's states, moved here by the integrator)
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
