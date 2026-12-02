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
import * as T from '@pulseframe/time';
import type { CaptureRole, PlaceRecordingTake } from './captureContract.ts';

/** True once W1 has built these bodies (the proof and the web read it). */
export const CAPTURE_PLACE_BUILT: boolean = true;

export interface TakeTiming {
  assetId: string;
  role: CaptureRole;
  /** the record's startOffsetUs (as the recording page reported) */
  startOffsetUs: number;
  /** the asset's exact duration */
  duration: T.RationalTime;
}
export interface TakesPlacement { takes: PlaceRecordingTake[]; skipped: { assetId: string; why: 'shorter_than_a_frame' }[] }
const MICROS = 1_000_000;
const wholeAtLeast = (x: number, min: number, what: string): void => {
  if (!Number.isSafeInteger(x) || x < min) throw new RangeError(`${what}: ${x} is not a whole number of at least ${min}`);
};
const checkRate = (rate: T.Rate, what: string): void => {
  if (!Number.isSafeInteger(rate.num) || !Number.isSafeInteger(rate.den) || rate.num <= 0 || rate.den <= 0) throw new RangeError(`${what}: ${rate.num}/${rate.den} is not a frame rate`);
};
/** The first frame boundary at or after t (t ≥ 0). */
const ceilFrame = (t: T.RationalTime, rate: T.Rate): T.RationalTime => {
  const i = T.frameIndexAt(t, rate);
  const at = T.frameTime(i, rate);
  return T.lt(at, t) ? T.frameTime(i + 1, rate) : at;
};

export function takesPlacement(takes: readonly TakeTiming[], at: number, rate: T.Rate): TakesPlacement {
  checkRate(rate, 'takesPlacement');
  wholeAtLeast(at, 0, 'takesPlacement: the start frame');
  for (const t of takes) wholeAtLeast(t.startOffsetUs, 0, `takesPlacement: startOffsetUs of ${t.assetId}`);
  const latest = takes.reduce((m, t) => Math.max(m, t.startOffsetUs), 0);
  const start = T.frameTime(at, rate);
  const out: TakesPlacement = { takes: [], skipped: [] };
  for (const t of takes) {
    // integers in (µs), one exact rational out: no float enters a stored time
    const sourceIn = T.rt(latest - t.startOffsetUs, MICROS);
    const available = T.sub(t.duration, sourceIn);
    const frames = T.isNegative(available) ? 0 : T.frameCount(available, rate);
    if (frames < 1) { out.skipped.push({ assetId: t.assetId, why: 'shorter_than_a_frame' }); continue; }
    out.takes.push({ assetId: t.assetId, role: t.role, start, sourceIn, duration: T.frameTime(frames, rate) });
  }
  return out;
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
  checkRate(rate, 'voiceOverPlacement');
  wholeAtLeast(clock.m0, 0, 'voiceOverPlacement: m0');
  if (!Number.isSafeInteger(clock.K)) throw new RangeError(`voiceOverPlacement: K ${clock.K} is not a whole number`);
  wholeAtLeast(clock.latencySamples, 0, 'voiceOverPlacement: latencySamples');
  wholeAtLeast(clock.sampleRate, 1, 'voiceOverPlacement: sampleRate');
  // a = m0 − R − K in integers (BigInt: no rounding however large the frame counters grow)
  const a = BigInt(clock.m0) - BigInt(clock.latencySamples) - BigInt(clock.K);
  return voiceOverFromAnchor(T.rt(a, clock.sampleRate), rate);
}
/**
 * The one placement rule of a voice-over, from its exact anchor (what the record keeps): start = the first frame boundary at or after
 * max(0, anchor); sourceIn = start − anchor (≥ 0). voiceOverPlacement ends here, and the editor places a finished take with it.
 */
export function voiceOverFromAnchor(anchor: T.RationalTime, rate: T.Rate): VoiceOverPlacement {
  checkRate(rate, 'voiceOverFromAnchor');
  const start = T.isNegative(anchor) ? T.ZERO : ceilFrame(anchor, rate);
  return { anchor, start, sourceIn: T.sub(start, anchor) };
}
/** The one rounding (C10): the browser's stated latencies in seconds → whole samples (Math.round once), clamped to the record's 0..96000. */
export function statedLatencySamples(outputLatency: number, baseLatency: number, trackLatency: number | undefined, sampleRate: number): number {
  wholeAtLeast(sampleRate, 1, 'statedLatencySamples: sampleRate');
  for (const [v, what] of [[outputLatency, 'outputLatency'], [baseLatency, 'baseLatency'], [trackLatency ?? 0, 'track latency']] as const) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`statedLatencySamples: ${what} ${v} is not a delay in seconds`);
  }
  const samples = Math.round((outputLatency + baseLatency + (trackLatency ?? 0)) * sampleRate);
  return Math.min(96_000, Math.max(0, samples));
}
