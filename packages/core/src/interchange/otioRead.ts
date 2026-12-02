/**
 * The `.otio` reader (wave 8 interchange). BUILDER W1 owns this file. Pure: no fs/net import (contract.test.ts walks the folder).
 *
 * What it does (contract.ts header; verify C1, C3, C4, C5, C11, C12, C15):
 * - Timeline.1 → its Stack.1 → Track.1 items: Clip.1 (media_reference) / Clip.2 (media_references + active_media_reference_key),
 *   Gap.1, Transition.1. A nested Stack, an unknown schema (`Python.1`, …), a GeneratorReference → a note each; an unknown item that
 *   carries a source_range still takes its length so the items after it keep their places.
 * - C1: a clip's record length is `source_range.duration` (a null source_range = the media's available range); a LinearTimeWarp only
 *   says how fast media is read inside it (speed = |time_scalar|; negative → reverse, a convention; 0 or FreezeFrame.1 → freeze).
 * - Record positions: the exact sum of the lengths before each item (from 0; global_start_time is the file's display offset and is
 *   not added), in BigInt fractions; each edge is snapped ONCE to the project frame grid from its own exact absolute time (C4a), so
 *   nothing accumulates. A clip that snaps to no length → ix_clip_zero. `maxShiftFrames` is the largest edge shift, rounded up.
 * - C3: a transition is kept on the neutral form as offsets (each snapped to the project grid) on the clip AFTER it; the planner
 *   places it at the cut. A transition with no clip after it → ix_transition_dropped.
 * - C4: every number is its source text (jsonWithSource), times are value / ixRate(rate) exactly; sourceIn = source start − available
 *   start, rounded to the clip's own rate grid when within 1/1000 frame, else to IX_FINE_TIMESCALE (ix_source_rounded, shift stated).
 *   C4d: clip markers map through source_range to record time (outside the clip → ix_marker_outside). C4e: a Track or the Stack with
 *   its own source_range or effects → ix_track_range, its items read untrimmed.
 * - C5: metadata.pulseframe gives contentHash, linkKey and gain only; times differing from the ranges → ix_metadata_times_differ.
 * - C11: Track enabled:false → enabled false (ix_track_disabled). C12: every name through cleanIxName / ixBasename; schema names and
 *   keys are read with Object.hasOwn. Caps: InterchangeError tooManyClips / unreadable with a short why.
 */
import * as T from '@pulseframe/time';
import type { Rate } from '@pulseframe/time';
import { TRANSITION_IDS } from '../effects.ts';
import {
  cleanIxName, IX_FINE_TIMESCALE, IX_LIMITS, ixBasename, IxTimelineSchema, InterchangeError, OTIO_DISSOLVE, OTIO_MARKER_COLOR_IN, OTIO_SCHEMAS,
  type IxClip, type IxMediaRef, type IxNote, type IxTimeline, type IxTrack,
} from './contract.ts';
import {
  isIxNumber, IX_ZERO, ixAbs, ixAdd, ixCmp, ixDecimalText, ixDiv, ixFrac, ixFromDecimal, ixFromRate, ixGridTime, IxNoteBag, ixRate,
  ixSnapSeconds, ixSub, ixToTime, jsonWithSource, parseIxDecimal, type IxFrac,
} from './decimal.ts';

/** True once W1 has built decimal.ts, otioRead.ts, otioWrite.ts, fromDocument.ts, relink.ts and planImport.ts (routes, fuzz, proof read it). */
export const INTERCHANGE_PURE_BUILT: boolean = true;

export interface ReadOtioOptions { /** the project frame rate: record edges are snapped to it (C4a) */ projectRate: Rate }

type J = Record<string, unknown>;
const obj = (x: unknown): J | null => (x !== null && typeof x === 'object' && !Array.isArray(x) ? (x as J) : null);
const own = (o: J | null, k: string): unknown => (o && Object.hasOwn(o, k) ? o[k] : undefined);
const str = (o: J | null, k: string): string | undefined => { const v = own(o, k); return typeof v === 'string' ? v : undefined; };
const arr = (o: J | null, k: string): unknown[] => { const v = own(o, k); return Array.isArray(v) ? v : []; };
const schemaOf = (o: J | null): string | null => str(o, 'OTIO_SCHEMA') ?? null;
const KNOWN: ReadonlySet<string> = new Set(OTIO_SCHEMAS);
const unreadable = (why: string) => new InterchangeError('unreadable', why);
const ONE: IxFrac = { n: 1n, d: 1n };
const FINE: Rate = { num: IX_FINE_TIMESCALE, den: 1 };
const isClip = (s: string | null) => s === 'Clip.1' || s === 'Clip.2';
const isMarker = (s: string | null) => s === 'Marker.1' || s === 'Marker.2';

interface Time { sec: IxFrac; rate: Rate | null }
interface Range { start: Time; dur: Time }

/** The best ratio p/q (p, q ≤ 8000) for a positive speed; exact when the decimal is that ratio or the double nearest it (C4: float text is not intent). */
export function ixSpeedRatio(x: IxFrac): { num: number; den: number; exact: boolean; error: IxFrac } {
  const M = BigInt(IX_LIMITS.maxSpeedTerm);
  if (x.n <= M && x.d <= M) return { num: Number(x.n), den: Number(x.d), exact: true, error: IX_ZERO };
  let best: IxFrac;
  if (ixCmp(x, ixFrac(M)) >= 0) best = ixFrac(M);
  else if (ixCmp(x, ixFrac(1n, M)) <= 0) best = ixFrac(1n, M);
  else {
    // convergents of the continued fraction, with the last semiconvergent that still fits
    let [p0, q0, p1, q1] = [0n, 1n, 1n, 0n];
    let n = x.n, d = x.d;
    best = ixFrac(1n);
    for (let i = 0; i < 64 && d !== 0n; i++) {
      const a = n / d;
      const p2 = a * p1 + p0, q2 = a * q1 + q0;
      if (p2 > M || q2 > M) {
        const k = [(M - p0) / (p1 || 1n), (M - q0) / (q1 || 1n)].reduce((u, v) => (u < v ? u : v));
        const semi = ixFrac(k * p1 + p0, k * q1 + q0);
        const conv = ixFrac(p1, q1);
        best = k > 0n && ixCmp(ixAbs(ixSub(semi, x)), ixAbs(ixSub(conv, x))) < 0 ? semi : conv;
        break;
      }
      [p0, q0, p1, q1] = [p1, q1, p2, q2];
      best = ixFrac(p1, q1);
      [n, d] = [d, n - a * d];
    }
  }
  const error = ixAbs(ixSub(best, x));
  // |x − p/q| · 2^53 ≤ p/q: x is the text of the double nearest p/q
  const exact = error.n * 2n ** 53n * best.d <= best.n * error.d;
  return { num: Number(best.n), den: Number(best.d), exact, error };
}

export function readOtio(text: string, opts: ReadOtioOptions): { timeline: IxTimeline; notes: IxNote[]; /** largest record-edge shift, in project frames (rounded up) */ maxShiftFrames: number } {
  const grid = opts.projectRate;
  const bag = new IxNoteBag();
  const root = obj(jsonWithSource(text));
  if (!root || schemaOf(root) !== 'Timeline.1') throw unreadable('it is not an OpenTimelineIO Timeline (OTIO_SCHEMA Timeline.1)');
  let fileRate: Rate | null = null;
  let maxShift: IxFrac = IX_ZERO;
  let anyRateShort = false;

  const num = (x: unknown, what: string): IxFrac => {
    if (!isIxNumber(x)) throw unreadable(`${what} is not a number`);
    const d = parseIxDecimal(x.ixNumber);
    if (!d) throw unreadable(`${what} is not a number this reader takes (${x.ixNumber.slice(0, 40)})`);
    return ixFromDecimal(d);
  };
  const readTime = (x: unknown, what: string): Time => {
    const o = obj(x);
    if (!o || (schemaOf(o) !== null && schemaOf(o) !== 'RationalTime.1')) throw unreadable(`${what} is not a RationalTime`);
    const v = num(own(o, 'value'), `${what}.value`);
    const rv = own(o, 'rate');
    if (!isIxNumber(rv)) throw unreadable(`${what}.rate is not a number`);
    const r = ixRate(rv.ixNumber);
    let rate: IxFrac, recognised: Rate | null = null;
    if (r) { rate = ixFromRate(r.rate); recognised = r.rate; if (r.rateShort) { anyRateShort = true; } }
    else rate = num(rv, `${what}.rate`);
    if (rate.n <= 0n) throw unreadable(`${what}.rate is not positive`);
    return { sec: ixDiv(v, rate), rate: recognised };
  };
  const readRange = (x: unknown, what: string): Range | null => {
    if (x === null || x === undefined) return null;
    const o = obj(x);
    if (!o) throw unreadable(`${what} is not a TimeRange`);
    const start = readTime(own(o, 'start_time'), `${what}.start_time`), dur = readTime(own(o, 'duration'), `${what}.duration`);
    if (dur.sec.n < 0n) throw unreadable(`${what}.duration is negative`);
    return { start, dur };
  };
  const noteRate = (t: Time) => { if (!fileRate && t.rate) fileRate = t.rate; };
  const snapEdge = (sec: IxFrac): bigint => {
    const { index, shift } = ixSnapSeconds(sec, grid);
    if (ixCmp(ixAbs(shift), maxShift) > 0) maxShift = ixAbs(shift);
    return index;
  };
  const snapLen = (sec: IxFrac): T.RationalTime => { const i = ixSnapSeconds(sec, grid).index; return ixGridTime(i < 0n ? 0n : i, grid); };
  const atOf = (sec: IxFrac) => ixGridTime(ixSnapSeconds(sec, grid).index, grid);
  /** A time of the file as an IxTime: exact when its denominator is safe, else on the fine grid. */
  const looseTime = (sec: IxFrac): T.RationalTime => ixToTime(sec) ?? ixGridTime(ixSnapSeconds(sec, FINE).index, FINE);
  const clean = (raw: string | undefined, max: number): string => {
    const r = raw ?? '';
    const c = cleanIxName(r, max);
    if (c !== r.normalize('NFC').trim() && Array.from(r).length <= max) bag.add('ix_name_cleaned', null);
    return c;
  };
  const metaPf = (o: J | null): J | null => obj(own(obj(own(o, 'metadata')), 'pulseframe'));

  const stack = obj(own(root, 'tracks'));
  if (!stack || schemaOf(stack) !== 'Stack.1') throw unreadable('its tracks are not a Stack');
  if (own(stack, 'source_range') != null || arr(stack, 'effects').length) bag.add('ix_track_range', null, { where: 'stack' });
  const children = own(stack, 'children');
  if (!Array.isArray(children)) throw unreadable('its Stack has no children list');
  // caps first (cheap): clips over all tracks, tracks
  let clipCount = 0;
  for (const c of children) if (schemaOf(obj(c)) === 'Track.1') for (const it of arr(obj(c), 'children')) if (isClip(schemaOf(obj(it)))) clipCount++;
  if (clipCount > IX_LIMITS.maxClips) throw new InterchangeError('tooManyClips', clipCount);

  const media: IxMediaRef[] = [];
  const mediaKey = new Map<string, IxMediaRef>();
  const markers: IxTimeline['markers'] = [];
  const pushMarker = (rec: IxFrac, m: J) => {
    const idx = ixSnapSeconds(rec, grid).index;
    if (idx < 0n) { bag.add('ix_marker_outside', null); return; }
    const raw = str(m, 'color') ?? 'BLUE';
    const color = Object.hasOwn(OTIO_MARKER_COLOR_IN, raw) ? OTIO_MARKER_COLOR_IN[raw]! : 'blue';
    const at = ixGridTime(idx, grid);
    if (!['BLUE', 'GREEN', 'YELLOW', 'RED', 'PURPLE'].includes(raw)) bag.add('ix_marker_color', at, { color: cleanIxName(raw, 40) });
    if (markers.length >= IX_LIMITS.maxMarkers) throw unreadable(`it has more than ${IX_LIMITS.maxMarkers} markers`);
    markers.push({ at, label: clean(str(m, 'name'), 200), color });
  };
  const markerStart = (m: J, what: string): IxFrac | null => {
    const r = readRange(own(m, 'marked_range'), `${what}.marked_range`);
    return r ? r.start.sec : null;
  };
  /** The length of an item that is not read (unknown schema, nested stack): its source_range, else for a stack its longest track. */
  const lengthOf = (o: J | null, depth = 0): IxFrac => {
    const r = own(o, 'source_range') != null ? readRange(own(o, 'source_range'), 'an item\'s source_range') : null;
    if (r) return r.dur.sec;
    if (schemaOf(o) === 'Stack.1' && depth < 8) {
      let best = IX_ZERO;
      for (const c of arr(o, 'children')) {
        const co = obj(c);
        let sum = IX_ZERO;
        if (schemaOf(co) === 'Track.1') for (const it of arr(co, 'children')) { if (schemaOf(obj(it)) !== 'Transition.1') sum = ixAdd(sum, lengthOf(obj(it), depth + 1)); }
        else sum = lengthOf(co, depth + 1);
        if (ixCmp(sum, best) > 0) best = sum;
      }
      return best;
    }
    if (isClip(schemaOf(o)) || schemaOf(o) === 'Gap.1') {
      const d = own(o, 'duration');
      if (d != null) return readTime(d, 'an item\'s duration').sec;
    }
    return IX_ZERO;
  };

  const mediaFor = (ref: J | null, clipName: string, md: J | null): string | null => {
    const s = schemaOf(ref);
    let name = '', url: string | undefined;
    if (s === 'ExternalReference.1') { url = str(ref, 'target_url'); name = (url ? ixBasename(url) : '') || clean(str(ref, 'name'), IX_LIMITS.maxName); }
    else if (s === 'MissingReference.1') name = clean(str(ref, 'name'), IX_LIMITS.maxName);
    else return null;
    name ||= clipName;
    if (!name) return null;
    const hashRaw = str(md, 'contentHash') ?? str(metaPf(ref), 'contentHash');
    const hash = hashRaw && /^sha256:[0-9a-f]{64}$/.test(hashRaw) ? hashRaw : undefined;
    const avail = readRange(own(ref, 'available_range'), 'a media available_range');
    const key = `${url ?? ''}\u0000${name}\u0000${hash ?? ''}`;
    const had = mediaKey.get(key);
    if (had) return had.ref;
    if (media.length >= IX_LIMITS.maxMedia) throw unreadable(`it names more than ${IX_LIMITS.maxMedia} media files`);
    const m: IxMediaRef = {
      ref: `m${media.length}`, name,
      ...(url !== undefined ? { url: cleanIxName(url, 2048) } : {}),
      ...(avail ? { availableStart: looseTime(avail.start.sec), availableDuration: looseTime(avail.dur.sec) } : {}),
      ...(avail?.dur.rate ? { rate: avail.dur.rate } : avail?.start.rate ? { rate: avail.start.rate } : {}),
      ...(hash ? { hash } : {}),
    };
    media.push(m); mediaKey.set(key, m);
    return m.ref;
  };

  interface Pending { type: 'dissolve' | 'other'; name?: string; inOffset: T.RationalTime; outOffset: T.RationalTime }
  const readTrack = (tr: J, kind: 'video' | 'audio'): IxTrack => {
    if (own(tr, 'source_range') != null || arr(tr, 'effects').length) bag.add('ix_track_range', null, { where: 'track' });
    const enabled = own(tr, 'enabled') !== false;
    if (!enabled) bag.add('ix_track_disabled', null);
    const items: IxClip[] = [];
    let pos: IxFrac = IX_ZERO;
    let pending: Pending | null = null;
    const dropPending = () => { if (pending) bag.add('ix_transition_dropped', atOf(pos), { why: 'no clip after it' }); pending = null; };
    for (const raw of arr(tr, 'children')) {
      const it = obj(raw);
      const s = schemaOf(it);
      if (s === 'Gap.1') {
        const r = readRange(own(it, 'source_range'), 'a Gap source_range');
        const len = r ? r.dur.sec : lengthOf(it);
        if (r) noteRate(r.dur);
        dropPending();
        pos = ixAdd(pos, len);
      } else if (s === 'Transition.1') {
        dropPending();
        const tt = str(it, 'transition_type') ?? '';
        const ours = str(metaPf(it), 'transition');
        const inOff = readTime(own(it, 'in_offset'), 'a Transition in_offset'), outOff = readTime(own(it, 'out_offset'), 'a Transition out_offset');
        pending = {
          type: tt === OTIO_DISSOLVE && !ours ? 'dissolve' : 'other',
          ...(tt !== OTIO_DISSOLVE || ours ? { name: ours && (TRANSITION_IDS as readonly string[]).includes(ours) ? ours : cleanIxName(tt, 64) } : {}),
          inOffset: snapLen(inOff.sec), outOffset: snapLen(outOff.sec),
        };
      } else if (isClip(s)) {
        const len = readClip(it!, kind, pos, pending, items);
        pending = null;
        pos = ixAdd(pos, len);
      } else {
        if (s === 'Stack.1') bag.add('ix_nested_stack', atOf(pos));
        else bag.add('ix_unknown_schema', atOf(pos), { schema: cleanIxName(s ?? 'none', 40) });
        dropPending();
        pos = ixAdd(pos, lengthOf(it));
      }
    }
    dropPending();
    return { kind, name: clean(str(tr, 'name'), IX_LIMITS.maxTrackName), enabled, items };
  };

  const readClip = (it: J, kind: 'video' | 'audio', pos: IxFrac, pending: Pending | null, items: IxClip[]): IxFrac => {
    const s = schemaOf(it);
    const name = clean(str(it, 'name'), IX_LIMITS.maxName);
    let ref: J | null;
    if (s === 'Clip.2') {
      const refs = obj(own(it, 'media_references'));
      const key = str(it, 'active_media_reference_key') ?? 'DEFAULT_MEDIA';
      ref = refs && Object.hasOwn(refs, key) ? obj(refs[key]) : null;
    } else ref = obj(own(it, 'media_reference'));
    const refSchema = schemaOf(ref);
    const avail = ref ? readRange(own(ref, 'available_range'), 'a media available_range') : null;
    const range = readRange(own(it, 'source_range'), 'a Clip source_range');
    const r = range ?? avail;
    if (!r) { bag.add('ix_clip_zero', atOf(pos), { why: 'no source_range and no available_range' }); return IX_ZERO; }
    noteRate(r.dur);
    const S = pos, E = ixAdd(pos, r.dur.sec);
    if (refSchema === 'GeneratorReference.1') { bag.add('ix_generator_ref', atOf(S)); return r.dur.sec; }
    if (ref && refSchema !== null && !KNOWN.has(refSchema)) bag.add('ix_unknown_schema', atOf(S), { schema: cleanIxName(refSchema, 40) });
    const si = snapEdge(S), ei = snapEdge(E);
    if (ei <= si) { bag.add('ix_clip_zero', atOf(S)); return r.dur.sec; }
    const at = ixGridTime(si, grid), duration = ixGridTime(ei - si, grid);
    // effects: speed (C1)
    let scalar: IxFrac = ONE, freeze = false;
    for (const e of arr(it, 'effects')) {
      const eo = obj(e), es = schemaOf(eo);
      if (es === 'FreezeFrame.1') freeze = true;
      else if (es === 'LinearTimeWarp.1') {
        const v = own(eo, 'time_scalar');
        const d = isIxNumber(v) ? parseIxDecimal(v.ixNumber) : null;
        if (!d) { bag.add('ix_unknown_effect', at, { effect: 'LinearTimeWarp' }); continue; }
        if (d.num === 0n) freeze = true; else scalar = ixFrac(scalar.n * d.num, scalar.d * d.den);
      } else bag.add('ix_unknown_effect', at, { effect: cleanIxName(str(eo, 'effect_name') ?? es ?? 'unknown', 60) });
    }
    const reverse = !freeze && scalar.n < 0n;
    const mag = ixAbs(scalar);
    let speed: IxClip['speed'];
    if (!freeze && ixCmp(mag, ONE) !== 0) {
      const sp = ixSpeedRatio(mag);
      if (!sp.exact) bag.add('ix_speed_approx', at, { speed: `${sp.num}/${sp.den}`, error: ixDecimalText(sp.error, 9) });
      if (sp.num !== sp.den) speed = { num: sp.num, den: sp.den };
    }
    // sourceIn: from the file's own start (C4a)
    const srcSec = ixSub(r.start.sec, avail ? avail.start.sec : IX_ZERO);
    const own_ = r.start.rate ?? avail?.start.rate ?? null;
    let sourceIn: T.RationalTime | null = null;
    if (own_) {
      const { index, shift } = ixSnapSeconds(srcSec, own_);
      if (ixCmp(ixAbs(shift), ixFrac(1n, 1000n)) <= 0) {
        sourceIn = ixGridTime(index, own_);
        if (shift.n !== 0n) bag.add('ix_source_rounded', at, { maxShiftNs: Number(ixRoundUpNs(ixDiv(ixAbs(shift), ixFromRate(own_)))) }, ['maxShiftNs']);
      }
    }
    if (!sourceIn) {
      const exact = ixToTime(srcSec);
      if (exact && FINE.num % exact.timescale === 0) sourceIn = exact;
      else {
        const { index, shift } = ixSnapSeconds(srcSec, FINE);
        sourceIn = ixGridTime(index, FINE);
        if (shift.n !== 0n) bag.add('ix_source_rounded', at, { maxShiftNs: Number(ixRoundUpNs(ixDiv(ixAbs(shift), ixFromRate(FINE)))) }, ['maxShiftNs']);
      }
    }
    const md = metaPf(it);
    const mediaRef = mediaFor(ref, name, md);
    const linkRaw = str(md, 'linkKey');
    const gainV = own(md, 'gain');
    const gainD = isIxNumber(gainV) ? parseIxDecimal(gainV.ixNumber) : null;
    const gain = gainD && gainD.num >= 0n && gainD.num <= 8n * gainD.den ? Number((gainV as { ixNumber: string }).ixNumber) : undefined;
    // C5: our own metadata's times never win; say so when they differ
    const mt = (k: string): T.RationalTime | null => {
      const o = obj(own(md, k));
      const v = own(o, 'value'), ts = own(o, 'timescale');
      const tsText = isIxNumber(ts) ? ts.ixNumber : null;
      if (typeof v !== 'string' || !/^-?\d{1,40}$/.test(v) || !tsText || !/^[1-9]\d{0,15}$/.test(tsText) || !Number.isSafeInteger(Number(tsText))) return null;
      return T.rt(v, Number(tsText));
    };
    const differs = ([['at', at], ['duration', duration], ['sourceIn', sourceIn]] as const).some(([k, v]) => { const m = mt(k); return m !== null && !T.eq(m, v); });
    if (differs) bag.add('ix_metadata_times_differ', at);
    const clip: IxClip = {
      kind: 'clip', name, media: mediaRef, at, duration, sourceIn,
      ...(speed ? { speed } : {}), ...(reverse ? { reverse: true as const } : {}), ...(freeze ? { freeze: true as const } : {}),
      enabled: own(it, 'enabled') !== false,
      ...(gain !== undefined && gain !== 1 ? { gain } : {}),
      ...(pending ? { transitionIn: pending } : {}),
      ...(linkRaw ? { linkKey: cleanIxName(linkRaw, 40) } : {}),
    };
    if (reverse) bag.add('ix_reverse_convention', at);
    items.push(clip);
    // C4d: clip markers are in the clip's source_range space
    for (const mraw of arr(it, 'markers')) {
      const m = obj(mraw);
      if (!isMarker(schemaOf(m))) { bag.add('ix_unknown_schema', at, { schema: cleanIxName(schemaOf(m) ?? 'none', 40) }); continue; }
      const ms = markerStart(m!, 'a clip marker');
      if (!ms) continue;
      const off = ixSub(ms, r.start.sec);
      if (off.n < 0n || ixCmp(off, r.dur.sec) >= 0) { bag.add('ix_marker_outside', at); continue; }
      pushMarker(ixAdd(S, off), m!);
    }
    return r.dur.sec;
  };

  const video: IxTrack[] = [], audio: IxTrack[] = [];
  for (const c of children) {
    const co = obj(c), s = schemaOf(co);
    if (s === 'Track.1') {
      const k = str(co, 'kind');
      if (k === 'Video' || k === 'Audio') {
        if (video.length + audio.length >= IX_LIMITS.maxTracks) throw unreadable(`it has more than ${IX_LIMITS.maxTracks} tracks`);
        (k === 'Video' ? video : audio).push(readTrack(co!, k === 'Video' ? 'video' : 'audio'));
      } else bag.add('ix_unknown_schema', null, { schema: `Track kind ${cleanIxName(k ?? 'none', 30)}` });
    } else if (s === 'Stack.1') bag.add('ix_nested_stack', null);
    else bag.add('ix_unknown_schema', null, { schema: cleanIxName(s ?? 'none', 40) });
  }
  for (const mraw of arr(stack, 'markers')) {
    const m = obj(mraw);
    if (!isMarker(schemaOf(m))) { bag.add('ix_unknown_schema', null, { schema: cleanIxName(schemaOf(m) ?? 'none', 40) }); continue; }
    const ms = markerStart(m!, 'a marker');
    if (ms) pushMarker(ms, m!);
  }
  const gst = own(root, 'global_start_time');
  if (gst != null) noteRate(readTime(gst, 'global_start_time'));
  const tracks = [...video, ...audio];
  inferLinks(tracks, bag);
  if (anyRateShort) bag.add('ix_rate_short', null);
  const rate: Rate = fileRate ?? grid;
  const maxShiftFrames = Number(maxShift.n === 0n ? 0n : (maxShift.n + maxShift.d - 1n) / maxShift.d);
  if (maxShift.n !== 0n) bag.add('ix_rate_snapped', null, { maxShiftFrames, maxShift: ixDecimalText(maxShift, 3), fileRate: `${rate.num}/${rate.den}` });
  const timeline: IxTimeline = { name: clean(str(root, 'name'), IX_LIMITS.maxTimelineName), rate, gridRate: grid, tracks, markers, media };
  if (JSON.stringify(timeline).length > IX_LIMITS.maxTimelineBytes) throw unreadable('the timeline read from it is larger than 1 MiB');
  const ok = IxTimelineSchema.safeParse(timeline);
  if (!ok.success) throw unreadable(`a value is out of range (${ok.error.issues[0]?.path.join('.') ?? ''}: ${ok.error.issues[0]?.message ?? ''})`.slice(0, 200));
  return { timeline: ok.data, notes: bag.list(), maxShiftFrames };
}

/** Nanoseconds of a non-negative fraction of seconds, rounded up (for stating a shift; data). */
function ixRoundUpNs(sec: IxFrac): bigint { const x = sec.n * 1_000_000_000n; return (x + sec.d - 1n) / sec.d; }

/**
 * C5 / plan §7.5 heuristic: a picture clip and sound clips with no link key, the same media, record start, length, speed and
 * direction (no freeze) get one inferred key (note ix_link_inferred). Each sound clip joins at most one picture clip.
 */
function inferLinks(tracks: IxTrack[], bag: IxNoteBag): void {
  if (tracks.some((t) => t.items.some((c) => c.linkKey))) return; // the file carries our keys: no guessing beside them
  const sounds = tracks.filter((t) => t.kind === 'audio').flatMap((t) => t.items);
  const used = new Set<IxClip>();
  let n = 0;
  for (const v of tracks.filter((t) => t.kind === 'video').flatMap((t) => t.items)) {
    if (!v.media || v.freeze) continue;
    const same = (a: IxClip) => !used.has(a) && !a.freeze && a.media === v.media && T.eq(a.at, v.at) && T.eq(a.duration, v.duration) && !!a.reverse === !!v.reverse
      && (a.speed?.num ?? 1) * (v.speed?.den ?? 1) === (v.speed?.num ?? 1) * (a.speed?.den ?? 1);
    const partners = sounds.filter(same).slice(0, 7);
    if (!partners.length) continue;
    const key = `i${++n}`;
    v.linkKey = key;
    for (const p of partners) { p.linkKey = key; used.add(p); }
    bag.add('ix_link_inferred', v.at);
  }
}
