/**
 * The `.otio` writer (wave 8 interchange). BUILDER W1 owns this file. Pure.
 *
 * What it writes (plan §3.3 as corrected by verify C1, C2, C5, C11, C13): Timeline.1 → Stack.1 (child 0 = the bottom picture track,
 * then the other picture tracks, then the sound tracks) → Track.1 → Gap.1 / Transition.1 / Clip.2 with
 * media_references {DEFAULT_MEDIA: ExternalReference.1} and active_media_reference_key. Markers are Marker.2 on the Stack in stack time.
 * - Record times: rate = the double nearest the project rate (24000/1001 → 23.976023976023978), value = the integer frame index.
 * - C1: source_range = {start: availableStart + sourceIn, duration: the RECORD duration}; speed is a LinearTimeWarp.1 time_scalar (num/den as the
 *   nearest double; the reader takes that text back as the exact ratio), reverse a negative scalar with start = the earliest source
 *   time shown (a convention, not tried elsewhere), freeze a FreezeFrame.1. sourceIn is written on the asset's own frame rate when it
 *   is a whole number of frames there, else the project rate, else the sample rate, else {value: ticks, rate: timescale}; a candidate
 *   rate is used only when its double reads back as the same rate; a value above 2^53 → InterchangeError timeTooLarge.
 * - available_range {0, asset duration}; omitted for stills (C11). target_url = the percent-encoded name, never file:// (C13).
 * - metadata.pulseframe = { contentHash, linkKey, gain } (identity and level; never times, C5).
 * - Disabled track ↔ enabled:false. Audio crossfades arrive from toInterchange as a transition on the later clip (C2) and are written as
 *   SMPTE_Dissolve in 0 / out d, like a dissolve.
 * - A sound track whose items overlap (our sound tracks allow it; OTIO tracks cannot) is written as several OTIO tracks, the
 *   overlapping items moved to the next free one: nothing is shifted in time.
 */
import * as T from '@pulseframe/time';
import type { Rate } from '@pulseframe/time';
import type { ProjectDocument } from '../schema.ts';
import { InterchangeError, OTIO_DISSOLVE, OTIO_MARKER_COLOR_OUT, type IxClip, type IxMediaRef, type IxTimeline } from './contract.ts';
import { ixRate } from './decimal.ts';

const rateNumber = (r: Rate): number => (r.den === 1 ? r.num : r.num / r.den);
/** A rate whose JSON text reads back (ixRate) as exactly that rate. */
const writable = (r: Rate): boolean => {
  const back = ixRate(String(rateNumber(r)));
  return !!back && back.rate.num * r.den === r.num * back.rate.den;
};
const TWO53 = 2n ** 53n;
/** OTIO RationalTime.1 of an exact time: on the first candidate rate where it is a whole number of steps, else on its own timescale. */
function otioTime(t: T.RationalTime, candidates: readonly (Rate | undefined)[]): Record<string, unknown> {
  const v = BigInt(t.value), ts = BigInt(t.timescale);
  for (const r of candidates) {
    if (!r || !writable(r)) continue;
    const x = v * BigInt(r.num), y = ts * BigInt(r.den);
    if (x % y === 0n) return rt(x / y, rateNumber(r));
  }
  const n = T.normalize(t);
  return rt(BigInt(n.value), n.timescale);
}
function rt(value: bigint, rate: number): Record<string, unknown> {
  if (value > TWO53 || value < -TWO53) throw new InterchangeError('timeTooLarge', String(value));
  return { OTIO_SCHEMA: 'RationalTime.1', rate, value: Number(value) };
}
const range = (start: Record<string, unknown>, duration: Record<string, unknown>) => ({ OTIO_SCHEMA: 'TimeRange.1', duration, start_time: start });

export function writeOtio(timeline: IxTimeline, doc: ProjectDocument): string {
  const grid = timeline.gridRate;
  const rec = (t: T.RationalTime) => otioTime(t, [grid]);
  const mediaOf = new Map<string, IxMediaRef>(timeline.media.map((m) => [m.ref, m]));
  /** the sample rate of the project file with this content (for sound source times), by hash then by name */
  const sampleRate = (m: IxMediaRef | undefined): Rate | undefined => {
    if (!m) return undefined;
    const a = Object.values(doc.assets).find((x) => (m.hash && x.contentHash === m.hash)) ?? Object.values(doc.assets).find((x) => x.name === m.name);
    return a?.audio ? { num: a.audio.sampleRate, den: 1 } : { num: doc.settings.sampleRate, den: 1 };
  };
  const sourceTime = (t: T.RationalTime, m: IxMediaRef | undefined) => otioTime(t, [m?.rate, grid, sampleRate(m)]);

  const clipJson = (c: IxClip): Record<string, unknown> => {
    const m = c.media ? mediaOf.get(c.media) : undefined;
    const effects: Record<string, unknown>[] = [];
    if (c.freeze) effects.push({ OTIO_SCHEMA: 'FreezeFrame.1', name: '', effect_name: 'FreezeFrame', time_scalar: 0, metadata: {} });
    else if (c.speed || c.reverse) {
      const s = c.speed ? c.speed.num / c.speed.den : 1;
      effects.push({ OTIO_SCHEMA: 'LinearTimeWarp.1', name: '', effect_name: 'LinearTimeWarp', time_scalar: c.reverse ? -s : s, metadata: {} });
    }
    const pf: Record<string, unknown> = {};
    if (m?.hash) pf.contentHash = m.hash;
    if (c.linkKey) pf.linkKey = c.linkKey;
    if (c.gain !== undefined) pf.gain = c.gain;
    const refs: Record<string, unknown> = {};
    if (m) {
      refs.DEFAULT_MEDIA = {
        OTIO_SCHEMA: 'ExternalReference.1', name: m.name, target_url: m.url ?? encodeURIComponent(m.name),
        available_range: m.availableDuration ? range(sourceTime(m.availableStart ?? T.ZERO, m), sourceTime(m.availableDuration, m)) : null,
        available_image_bounds: null, metadata: m.hash ? { pulseframe: { contentHash: m.hash } } : {},
      };
    } else refs.DEFAULT_MEDIA = { OTIO_SCHEMA: 'MissingReference.1', name: c.name, available_range: null, available_image_bounds: null, metadata: {} };
    return {
      OTIO_SCHEMA: 'Clip.2', name: c.name, source_range: range(sourceTime(m?.availableStart ? T.add(m.availableStart, c.sourceIn) : c.sourceIn, m), rec(c.duration)),
      effects, markers: [], enabled: c.enabled, media_references: refs, active_media_reference_key: 'DEFAULT_MEDIA',
      metadata: Object.keys(pf).length ? { pulseframe: pf } : {},
    };
  };

  const children: Record<string, unknown>[] = [];
  for (const track of timeline.tracks) {
    // lanes: an item goes on the first lane whose last item ends at or before its start
    const lanes: { end: T.RationalTime; items: Record<string, unknown>[] }[] = [];
    const items = [...track.items].sort((a, b) => T.cmp(a.at, b.at));
    for (const c of items) {
      let lane = lanes.find((l) => T.lte(l.end, c.at));
      if (!lane) { lane = { end: T.ZERO, items: [] }; lanes.push(lane); }
      if (T.lt(lane.end, c.at)) lane.items.push({ OTIO_SCHEMA: 'Gap.1', name: '', source_range: range(rec(T.ZERO), rec(T.sub(c.at, lane.end))), effects: [], markers: [], enabled: true, metadata: {} });
      if (c.transitionIn) {
        const tr = c.transitionIn;
        lane.items.push({
          OTIO_SCHEMA: 'Transition.1', name: '', transition_type: OTIO_DISSOLVE, in_offset: rec(tr.inOffset), out_offset: rec(tr.outOffset),
          metadata: tr.type === 'other' && tr.name ? { pulseframe: { transition: tr.name } } : {},
        });
      }
      lane.items.push(clipJson(c));
      lane.end = T.add(c.at, c.duration);
    }
    if (!lanes.length) lanes.push({ end: T.ZERO, items: [] });
    lanes.forEach((l, j) => children.push({
      OTIO_SCHEMA: 'Track.1', name: j === 0 ? track.name : `${track.name} (${j + 1})`, kind: track.kind === 'video' ? 'Video' : 'Audio',
      source_range: null, effects: [], markers: [], enabled: track.enabled, children: l.items, metadata: {},
    }));
  }
  const markers = timeline.markers.map((m) => ({
    OTIO_SCHEMA: 'Marker.2', name: m.label, color: OTIO_MARKER_COLOR_OUT[m.color], comment: '', marked_range: range(rec(m.at), rec(T.ZERO)), metadata: {},
  }));
  const out = {
    OTIO_SCHEMA: 'Timeline.1', name: timeline.name, global_start_time: null, metadata: { pulseframe: { version: 1 } },
    tracks: { OTIO_SCHEMA: 'Stack.1', name: 'tracks', source_range: null, effects: [], markers, enabled: true, children, metadata: {} },
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}
