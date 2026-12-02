/**
 * The microphone recorder's contract (wave 7 story track; lead pre-pass). W2 builds the engine (recorder.ts, apps/web/public/pf-recorder.js);
 * W3 builds the interface on it (StoryRecorder.tsx). Ports are injected so the engine is unit-tested without a browser.
 *
 * - Capture: getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } })
 *   → MediaStreamAudioSourceNode → the static worklet '/pf-recorder.js' (the page policy allows only same-origin scripts) which
 *   posts mono Int16 blocks of at least RECORDER_LIMITS.blockSamples, the running peak and a count of full-scale samples. Never
 *   connected to the output. The default device only.
 * - Stop builds a 16-bit mono WAV at the context's own rate (encodeWav). Nothing is stored until «שמירה»: then the WAV goes
 *   through the import queue (POST …/imports, via 'browser'), named with a date only («קריינות 2026-11-25 14.32.wav»).
 * - Release (privacy, C10): every track of the stream is stopped and the context closed on stop, on «הקלטה מחדש», on closing the
 *   dialog, on unmount and when the page is hidden. A check reads readyState === 'ended' for each track (U12).
 * - The limit: the engine stops by itself when the sample count reaches maxMs at the context's rate (state 'limit').
 * - The meter shows numbers (dBFS of the peak, clipped samples); it never says the recording is good.
 */
export const RECORDER_LIMITS = {
  /** The recorder stops by itself after this many milliseconds of samples (core STORY.maxRecordMs). */
  maxMs: 600_000,
  /** Samples per worklet message, at least. */
  blockSamples: 2048,
  /** Peak under this many dBFS while speaking is shown as «שקט מדי». */
  quietDbfs: -38,
  worklet: '/pf-recorder.js',
} as const;
export type RecorderState =
  | { kind: 'idle' } | { kind: 'unsupported' } | { kind: 'asking' } | { kind: 'denied' } | { kind: 'no-device' }
  | { kind: 'recording'; samples: number; rate: number; peakDbfs: number | null; clipped: number; device: string | null }
  | { kind: 'stopped' | 'limit'; samples: number; rate: number; peakDbfs: number | null; clipped: number; wav: Blob; /** wave 8 capture: the samples went to ports.onBlock; `wav` is then a WAV of zero samples (nothing was kept in memory) */ sunk?: true };
/**
 * Wave 8 capture (verify C6, C10c): one block as the worklet posted it, handed to ports.onBlock. `frame` is the context frame of the
 * block's FIRST sample (AudioWorkletGlobalScope currentFrame at the process() call that wrote index 0, plus that index); null when the
 * worklet did not report it. `rate` is the context's rate. The samples array is the block's own (transferred from the worklet).
 */
export interface RecorderSinkBlock { samples: Int16Array; frame: number | null; rate: number; peak: number; clipped: number }
/** What the engine needs from the browser (injected; the tests pass fakes). */
export interface RecorderPorts {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
  /** A new AudioContext (its own rate). */
  createContext(): AudioContext;
  /** Called on every state change. */
  onState(state: RecorderState): void;
  /** Test hook of the proof (U5): a lower limit than RECORDER_LIMITS.maxMs. */
  maxMs?: number;
  /**
   * Wave 8 capture (verify C3): false = a hidden page does NOT end the take (the owner switches to the program being recorded, and
   * Chromium on Windows reports a covered window as hidden). pagehide, a track's own end, stop, discard and release still release the
   * microphone. Default true (the story recorder's rule, path 4).
   */
  endOnHidden?: boolean;
  /**
   * Wave 8 capture (verify C6): a block sink. When given, every block goes here as it arrives and NOTHING is accumulated (no array of
   * the whole take, no encodeWav copy at stop: 'stopped'/'limit' carry a zero-sample WAV and sunk: true), and there is no sample
   * limit unless `maxMs` is passed explicitly (C4: the ten-minute cap is the story recorder's, not a capture take's).
   */
  onBlock?(block: RecorderSinkBlock): void;
  /**
   * Wave 8 capture (verify C10): record in THIS context (the player's, at the document's rate) instead of a new one; createContext is
   * not called. Release disconnects the source and the worklet but NEVER closes this context (the player plays on it); every track of
   * the stream is still stopped on every path.
   */
  sharedContext?: AudioContext;
}
export interface StoryRecorderHandle {
  start(): Promise<void>;
  /**
   * Wave 8 capture (integrator; lead after W2): with ports.onBlock, asks the worklet for its partial block (under one block of samples
   * at the end of a take) and resolves once it reached the sink (or after 250 ms if the worklet does not answer). Without a sink, or
   * when not recording, it resolves at once and does nothing (the story recorder is unchanged). Call it before stop().
   */
  flush?(): Promise<void>;
  stop(): void;
  /** Drops the take and releases the microphone (also «הקלטה מחדש» before starting again). */
  discard(): void;
  /** Releases everything (dialog closed, unmount, page hidden). Idempotent. */
  release(): void;
  /** The tracks of the current stream, for the release check (U12); [] when none. */
  tracks(): readonly MediaStreamTrack[];
}
