/**
 * The FCP7 XML (`xmeml` version 4) writer (wave 8 interchange). BUILDER W2 owns this file. Signature lead-frozen.
 *
 * What it writes (plan §3.3 "xmeml" cut to v1 by decisions 2026-12-02 and verify C13): cuts, track order, times, `<link>` pairs,
 * Cross Dissolve and markers ONLY; speed, reverse, freeze, clip gain and audio crossfades are dropped with notes (ix_xml_speed_dropped,
 * ix_xml_freeze_dropped, ix_xml_audio_dropped). Whether Premiere or Resolve read the file as intended is NOT checked yet («לא נבדק עדיין»).
 * - Rate: `<rate><timebase>30</timebase><ntsc>TRUE</ntsc></rate>` for 30000/1001, `<ntsc>FALSE</ntsc>` for integers. Any other rate
 *   (12.5, 25/3, …) → InterchangeError('rateUnsupported').
 * - Every time (start, end, in, out, durations, markers) is a frame count at the SEQUENCE timebase — one rate in the whole file. Record
 *   times are on the project grid, so start/end are exact. A source time that is not on that grid (another rate's frames, a sample
 *   position) is rounded half up to the nearest frame: ix_source_rounded with the count and the largest shift in frames.
 * - A dissolve INTO a clip (ours plays over the incoming clip's first frames) is a `<transitionitem>` from the cut for `frames`, with
 *   `<alignment>start</alignment>`; the outgoing clip on the same track that ends at the cut is written extended over the transition
 *   (its end and out grow by the length: the handle our document already guarantees). Clip `start`/`end` are always explicit numbers
 *   (never -1). This layout is a guess at what FCP7-family readers expect, not checked.
 * - `<link>`: every clip of one link key lists every member (itself included) with media type, track index and clip index (1-based).
 * - `<pathurl>` = the bare percent-encoded name (we do not know where the original file is: C13); media offline in the other editor
 *   (ix_media_offline is toInterchange's note, for both formats). One `<file>` per media reference, later uses refer to it by id.
 * - Markers: sequence `<marker>` with name and in; FCP7 markers carry no colour, so the colour is not written (ix_xml_marker_color).
 * - No `<timecode>`. Every text through cleanIxName (XML 1.0 forbids C0 controls even escaped) and escaped. Pure: no fs, no net.
 */
import { cleanIxName, InterchangeError, type IxClip, type IxMediaRef, type IxNote, type IxNoteCode, type IxTimeline } from './contract.ts';

/** True once W2 has built writeXmeml. */
export const XMEML_BUILT: boolean = true;

type Time = { value: string; timescale: number };
type Rate = { num: number; den: number };
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** The timebase/ntsc pair of a rate, or null when xmeml cannot state it (integers and n·1000/1001 only). */
export function xmemlRate(rate: Rate): { timebase: number; ntsc: boolean } | null {
  const g = gcd(rate.num, rate.den);
  const num = rate.num / g, den = rate.den / g;
  if (den === 1) return { timebase: num, ntsc: false };
  if (den === 1001 && num % 1000 === 0) return { timebase: num / 1000, ntsc: true };
  return null;
}
function gcd(a: number, b: number): number { while (b) [a, b] = [b, a % b]; return a; }
const rateText = (r: Rate): string => {
  // a short decimal (12.5) when it ends within 6 places, else num/den
  for (let p = 0; p <= 6; p++) { const s = 10 ** p; if ((r.num * s) % r.den === 0) return String((r.num * s) / r.den / s); }
  return `${r.num}/${r.den}`;
};

/** Exact frames of `t` at `rate` as num/den (BigInt). */
const framesExact = (t: Time, rate: Rate): { n: bigint; d: bigint } => ({ n: BigInt(t.value) * BigInt(rate.num), d: BigInt(t.timescale) * BigInt(rate.den) });
/** Round half up (times here are never negative; a negative one is floored towards −∞ by the same rule). */
const roundHalfUp = (n: bigint, d: bigint): bigint => { const q = (2n * n + d); const dd = 2n * d; const f = q / dd; return q % dd !== 0n && q < 0n ? f - 1n : f; };

interface Shift { count: number; maxNum: bigint; maxDen: bigint; at: Time | null }

class Notes {
  private by = new Map<IxNoteCode, IxNote>();
  add(code: IxNoteCode, level: IxNote['level'], at: Time | null, detail?: Record<string, string | number>): void {
    const had = this.by.get(code);
    if (had) { had.count++; return; }
    this.by.set(code, { code, level, count: 1, at: at ? { value: at.value, timescale: at.timescale } : null, ...(detail ? { detail } : {}) });
  }
  list(): IxNote[] { return [...this.by.values()]; }
}

const XML_FORBIDDEN = /[￾￿]/g;
/** Clean (C12/C13) and escape one text for XML 1.0 element content. */
export function xmlText(raw: string, max?: number): string {
  return cleanIxName(raw, max).replace(XML_FORBIDDEN, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function writeXmeml(timeline: IxTimeline): { text: string; notes: IxNote[] } {
  const xr = xmemlRate(timeline.rate);
  if (!xr) throw new InterchangeError('rateUnsupported', rateText(timeline.rate), { num: timeline.rate.num, den: timeline.rate.den });
  const rate = timeline.rate;
  const notes = new Notes();
  const shift: Shift = { count: 0, maxNum: 0n, maxDen: 1n, at: null };
  const frames = (t: Time, kind: 'record' | 'source', at: Time | null): number => {
    const { n, d } = framesExact(t, rate);
    const r = roundHalfUp(n, d);
    if (r * d !== n) {
      // |n/d − r| as a fraction of one frame
      const diffN = n - r * d < 0n ? r * d - n : n - r * d;
      void kind;
      shift.count++;
      if (diffN * shift.maxDen > shift.maxNum * d) { shift.maxNum = diffN; shift.maxDen = d; }
      if (!shift.at) shift.at = at;
    }
    if (r > MAX_SAFE || r < -MAX_SAFE) throw new InterchangeError('timeTooLarge', '', {});
    return Number(r);
  };
  const rateXml = (ind: string) => `${ind}<rate>\n${ind}  <timebase>${xr.timebase}</timebase>\n${ind}  <ntsc>${xr.ntsc ? 'TRUE' : 'FALSE'}</ntsc>\n${ind}</rate>`;

  // ---- media: which kinds use each ref (a file's <media> lists video and/or audio from where it is used)
  const mediaByRef = new Map<string, IxMediaRef>();
  for (const m of timeline.media) mediaByRef.set(m.ref, m);
  const usedAs = new Map<string, Set<'video' | 'audio'>>();
  for (const tr of timeline.tracks) for (const c of tr.items) if (c.media !== null && mediaByRef.has(c.media)) {
    const s = usedAs.get(c.media) ?? new Set(); s.add(tr.kind); usedAs.set(c.media, s);
  }

  // ---- ids and link tables (1-based track index per media type, clip index per track counting clipitems only)
  const videoTracks = timeline.tracks.filter((t) => t.kind === 'video');
  const audioTracks = timeline.tracks.filter((t) => t.kind === 'audio');
  type Placed = { id: string; clip: IxClip; kind: 'video' | 'audio'; trackIndex: number; clipIndex: number };
  const placed: Placed[] = [];
  let nextClip = 1;
  const placedOf = new Map<IxClip, Placed>();
  for (const [kind, tracks] of [['video', videoTracks], ['audio', audioTracks]] as const) {
    tracks.forEach((tr, ti) => {
      // written in record order
      const sorted = [...tr.items].sort((a, b) => cmpTime(a.at, b.at));
      sorted.forEach((c, ci) => { const p = { id: `clipitem-${nextClip++}`, clip: c, kind, trackIndex: ti + 1, clipIndex: ci + 1 }; placed.push(p); placedOf.set(c, p); });
    });
  }
  const byLink = new Map<string, Placed[]>();
  for (const p of placed) if (p.clip.linkKey) { const l = byLink.get(p.clip.linkKey) ?? []; l.push(p); byLink.set(p.clip.linkKey, l); }

  const fileIds = new Map<string, string>();
  let seqEnd = 0;

  const clipXml = (p: Placed, extendFrames: number, ind: string): string => {
    const c = p.clip;
    const start = frames(c.at, 'record', c.at);
    const dur = frames(c.duration, 'record', c.at);
    const end = start + dur + extendFrames;
    if (end > seqEnd) seqEnd = end;
    const inF = frames(c.sourceIn, 'source', c.at);
    // speed / reverse / freeze dropped: the source shown is read at speed 1 for the record length (approximation, noted)
    const outF = inF + dur + extendFrames;
    if (c.speed && c.speed.num !== c.speed.den) notes.add('ix_xml_speed_dropped', 'dropped', c.at, { what: 'speed' });
    if (c.reverse) notes.add('ix_xml_speed_dropped', 'dropped', c.at, { what: 'reverse' });
    if (c.freeze) notes.add('ix_xml_freeze_dropped', 'dropped', c.at);
    if (c.gain !== undefined && c.gain !== 1) notes.add('ix_xml_audio_dropped', 'dropped', c.at, { what: 'gain' });
    const m = c.media !== null ? mediaByRef.get(c.media) : undefined;
    const lines: string[] = [];
    lines.push(`${ind}<clipitem id="${p.id}">`);
    lines.push(`${ind}  <name>${xmlText(c.name)}</name>`);
    lines.push(`${ind}  <enabled>${c.enabled ? 'TRUE' : 'FALSE'}</enabled>`);
    const fileDur = m?.availableDuration ? frames(m.availableDuration, 'source', null) : null;
    lines.push(`${ind}  <duration>${fileDur ?? outF - inF}</duration>`);
    lines.push(rateXml(`${ind}  `));
    lines.push(`${ind}  <start>${start}</start>`, `${ind}  <end>${end}</end>`, `${ind}  <in>${inF}</in>`, `${ind}  <out>${outF}</out>`);
    if (m) {
      const had = fileIds.get(m.ref);
      if (had) lines.push(`${ind}  <file id="${had}"/>`);
      else {
        const id = `file-${fileIds.size + 1}`;
        fileIds.set(m.ref, id);
        const name = cleanIxName(m.name);
        const kinds = usedAs.get(m.ref) ?? new Set([p.kind]);
        lines.push(`${ind}  <file id="${id}">`, `${ind}    <name>${xmlText(name)}</name>`, `${ind}    <pathurl>${xmlText(encodeURIComponent(name))}</pathurl>`, rateXml(`${ind}    `));
        if (fileDur !== null) lines.push(`${ind}    <duration>${fileDur}</duration>`);
        lines.push(`${ind}    <media>`);
        if (kinds.has('video')) lines.push(`${ind}      <video/>`);
        if (kinds.has('audio')) lines.push(`${ind}      <audio/>`);
        lines.push(`${ind}    </media>`, `${ind}  </file>`);
      }
    }
    if (p.kind === 'audio') lines.push(`${ind}  <sourcetrack>`, `${ind}    <mediatype>audio</mediatype>`, `${ind}    <trackindex>1</trackindex>`, `${ind}  </sourcetrack>`);
    const group = c.linkKey ? byLink.get(c.linkKey) : undefined;
    if (group && group.length > 1) for (const g of group) {
      lines.push(`${ind}  <link>`, `${ind}    <linkclipref>${g.id}</linkclipref>`, `${ind}    <mediatype>${g.kind}</mediatype>`, `${ind}    <trackindex>${g.trackIndex}</trackindex>`, `${ind}    <clipindex>${g.clipIndex}</clipindex>`, `${ind}  </link>`);
    }
    lines.push(`${ind}</clipitem>`);
    return lines.join('\n');
  };
  const transitionXml = (at: Time, len: number, ind: string): string => {
    const s = frames(at, 'record', at);
    return [
      `${ind}<transitionitem>`, `${ind}  <start>${s}</start>`, `${ind}  <end>${s + len}</end>`, `${ind}  <alignment>start</alignment>`, rateXml(`${ind}  `),
      `${ind}  <effect>`, `${ind}    <name>Cross Dissolve</name>`, `${ind}    <effectid>Cross Dissolve</effectid>`, `${ind}    <effectcategory>Dissolve</effectcategory>`,
      `${ind}    <effecttype>transition</effecttype>`, `${ind}    <mediatype>video</mediatype>`, `${ind}  </effect>`, `${ind}</transitionitem>`,
    ].join('\n');
  };

  const trackXml = (tr: IxTimeline['tracks'][number], ind: string): string => {
    const items = [...tr.items].sort((a, b) => cmpTime(a.at, b.at));
    // transition lengths in frames, by incoming clip (video only; an audio crossfade is dropped with a note)
    const tlen = new Map<IxClip, number>();
    for (const c of items) if (c.transitionIn) {
      if (tr.kind === 'audio') { notes.add('ix_xml_audio_dropped', 'dropped', c.at, { what: 'crossfade' }); continue; }
      const len = frames(addTime(c.transitionIn.inOffset, c.transitionIn.outOffset), 'record', c.at);
      if (len > 0) tlen.set(c, len);
    }
    const out: string[] = [`${ind}<track>`];
    for (const c of items) {
      const p = placedOf.get(c)!;
      const t = tlen.get(c);
      if (t !== undefined) out.push(transitionXml(c.at, t, `${ind}  `));
      // the outgoing clip ending at the next clip's cut is extended over that clip's transition
      const next = items.find((o) => o !== c && tlen.has(o) && eqTime(addTime(c.at, c.duration), o.at));
      out.push(clipXml(p, next ? tlen.get(next)! : 0, `${ind}  `));
    }
    out.push(`${ind}  <enabled>${tr.enabled ? 'TRUE' : 'FALSE'}</enabled>`, `${ind}  <locked>FALSE</locked>`, `${ind}</track>`);
    return out.join('\n');
  };

  // Transitions are written before the clip they lead into; an extended clip needs the transition table of its track, so tracks are
  // built in full before the sequence duration (seqEnd) is read.
  const videoXml = videoTracks.map((t) => trackXml(t, '        '));
  const audioXml = audioTracks.map((t) => trackXml(t, '        '));
  const markersXml = timeline.markers.map((mk) => {
    const at = frames(mk.at, 'record', mk.at);
    return `    <marker>\n      <name>${xmlText(mk.label, 200)}</name>\n      <comment></comment>\n      <in>${at}</in>\n      <out>-1</out>\n    </marker>`;
  });
  // FCP7 markers carry no colour: every marker loses its colour (one note, the count, the earliest marker)
  if (timeline.markers.length) {
    const first = timeline.markers.reduce((a, b) => (cmpTime(b.at, a.at) < 0 ? b : a)).at;
    notes.add('ix_xml_marker_color', 'dropped', first, { markers: timeline.markers.length });
  }
  if (shift.count > 0) notes.add('ix_source_rounded', 'approximated', shift.at, { clips: shift.count, maxShiftFrames: Number((shift.maxNum * 1000n) / shift.maxDen) / 1000 });
  // ix_source_rounded counted once per rounded time above; keep the count as the number of rounded times
  const list = notes.list().map((n) => (n.code === 'ix_source_rounded' ? { ...n, count: shift.count } : n.code === 'ix_xml_marker_color' ? { ...n, count: timeline.markers.length } : n));

  const text = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE xmeml>',
    '<xmeml version="4">',
    '  <sequence id="sequence-1">',
    `    <name>${xmlText(timeline.name, 200)}</name>`,
    `    <duration>${seqEnd}</duration>`,
    rateXml('    '),
    '    <media>',
    '      <video>',
    '        <format>',
    '          <samplecharacteristics>',
    rateXml('            '),
    '          </samplecharacteristics>',
    '        </format>',
    ...videoXml,
    '      </video>',
    '      <audio>',
    ...audioXml,
    '      </audio>',
    '    </media>',
    ...markersXml,
    '  </sequence>',
    '</xmeml>',
    '',
  ].join('\n');
  return { text, notes: list };
}

function cmpTime(a: Time, b: Time): number {
  const l = BigInt(a.value) * BigInt(b.timescale), r = BigInt(b.value) * BigInt(a.timescale);
  return l < r ? -1 : l > r ? 1 : 0;
}
const eqTime = (a: Time, b: Time) => cmpTime(a, b) === 0;
function addTime(a: Time, b: Time): Time {
  const ts = BigInt(a.timescale) * BigInt(b.timescale);
  const v = BigInt(a.value) * BigInt(b.timescale) + BigInt(b.value) * BigInt(a.timescale);
  // reduce so the timescale stays a safe integer
  let g = v < 0n ? -v : v, h = ts;
  while (h) [g, h] = [h, g % h];
  g = g === 0n ? ts : g;
  return { value: String(v / g), timescale: Number(ts / g) };
}
