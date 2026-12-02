/**
 * «הקלטה» — where the takes of one session go on the timeline (wave 8 `capture`; plan §3.3 with verify C10). SIGNATURES by the lead
 * pre-pass; BUILDER W1 owns this file and writes the bodies with fast-check property tests (capturePlace.property.test.ts):
 * `start` is frame-aligned; `start − sourceIn === anchor` exactly in rationals; no input ever gives a negative sourceIn; no float ever
 * enters a stored time (inputs are integers: µs, frames, samples).
 *
 * takesPlacement — every take starts at timeline frame `at`. The take that started LAST has sourceIn 0; each earlier take gets
 *   sourceIn = (latestOffsetUs − offsetUs_i) / 1_000_000 (exact, timescale 10⁶). Durations: the rest of each source after sourceIn,
 *   floored to whole frames at `rate`; a take shorter than one frame after its sourceIn is left out (named in `skipped`).
 * voiceOverPlacement — the timeline sample of mic sample 0 is a = m0 − R − K (m0: the context frame of the first sample of the take's
 *   first block, C10c; K: the player session's integer origin, valid after its `ready`, C10a; R: latencySamples). anchor = a / sr exact.
 *   start = the first frame boundary at or after max(0, anchor); sourceIn = start − anchor (≥ 0). anchor < 0 → start 0, sourceIn −anchor.
 */
import type * as T from '@pulseframe/time';
import { CaptureNotBuilt, type CaptureRole, type PlaceRecordingTake } from './captureContract.ts';

/** True once W1 has built these bodies (the proof and the web read it). */
export const CAPTURE_PLACE_BUILT: boolean = false;

export interface TakeTiming {
  assetId: string;
  role: CaptureRole;
  /** the record's startOffsetUs (as the recording page reported) */
  startOffsetUs: number;
  /** the asset's exact duration */
  duration: T.RationalTime;
}
export interface TakesPlacement { takes: PlaceRecordingTake[]; skipped: { assetId: string; why: 'shorter_than_a_frame' }[] }
export function takesPlacement(takes: readonly TakeTiming[], at: number, rate: T.Rate): TakesPlacement {
  void takes; void at; void rate;
  throw new CaptureNotBuilt('takesPlacement');
}

export interface VoiceOverClock {
  /** context frame of the first sample of the take (integer) */
  m0: number;
  /** the player session's origin: context frame K plays timeline sample 0 (integer) */
  K: number;
  /** latency subtracted, whole samples */
  latencySamples: number;
  sampleRate: number;
}
export interface VoiceOverPlacement { anchor: T.RationalTime; start: T.RationalTime; sourceIn: T.RationalTime }
export function voiceOverPlacement(clock: VoiceOverClock, rate: T.Rate): VoiceOverPlacement {
  void clock; void rate;
  throw new CaptureNotBuilt('voiceOverPlacement');
}
/** The one rounding (C10): the browser's stated latencies in seconds → whole samples (Math.round once), clamped to the record's 0..96000. */
export function statedLatencySamples(outputLatency: number, baseLatency: number, trackLatency: number | undefined, sampleRate: number): number {
  void outputLatency; void baseLatency; void trackLatency; void sampleRate;
  throw new CaptureNotBuilt('statedLatencySamples');
}
