/**
 * Capture (wave 8 owntemplate; plan 3.6 with verifier C2, C5, C9, C13): the main sequence as it is now -> a TemplateDef by
 * WHITELIST (ownTemplateKeys.ts; never by copying and scrubbing) and a report of what was kept and what not, with times.
 * Pure, deterministic, exact (positions as integer ticks or frames, times only through @pulseframe/time; C12).
 *
 * How a film becomes a definition:
 * - Shots: the media clips of the lowest shown video track that holds a picture (not a graphic element), in time order. A gap after
 *   a shot is added to that shot (gap_closed). Cuts are the shots' starts and the last shot's end.
 * - Axis: exactly one followable music clip (a forward sound clip with at least two measured beats, its own or its source's) on an
 *   unmuted sound track over the shots, at speed 1 -> beats; otherwise frames, with the reason (music_none / music_many /
 *   music_speed). On the beats axis a time t has the exact position P(t) = k + (t − tb_k)/(tb_{k+1} − tb_k) between the timeline
 *   beats around it (the nearest measured interval is extended outside the measured beats: outside_beats). The origin is the bar
 *   start at or before the first cut (measured bar starts, extended every `meter` beats; every beat without bar starts).
 * - Quantisation (exact frame, no tolerance): each position is tried at the denominators of TICK_DENOMS, smallest first, and the first
 *   whose time lands on the same frame is kept. The first cut is checked against the music (where the music falls under the first
 *   picture); every later edge relative to the first cut, as the planner places it (first picture at the anchor, C3). If none
 *   lands (beats too long for 1/192 at this frame rate), 1/192 is kept and the edge is reported cut_rounded.
 * - Titles, looks and effects are read key by key from the tables of ownTemplateKeys.ts; nothing is spread.
 */
import * as T from '@pulseframe/time';
import { DEFAULT_TEXT_STYLE, TEXT_LOOK_FIELDS, type AdjustmentClip, type Asset, type Clip, type MediaClip, type ProjectDocument, type TextClip, type TextStyle, type Track } from './schema.ts';
import { OWN_TEMPLATE_ID_PREFIX, OWN_TEXT_STYLE_KEYS, TEMPLATE_LIMITS, TemplateDefSchema, TICK_DENOMS, TICKS_PER_BEAT, type TEMPLATE_GENRES, type TemplateDef } from './templateContract.ts';
import {
  OWN_KEPT_KINDS, OWN_NOT_KEPT_CODES, OWN_TEMPLATE_STORE, ownTemplateRefusal, type OwnClipVerdict, type OwnNotKeptCode, type OwnSchematic, type OwnTemplateReport, OWN_AXIS_REASONS,
} from './ownTemplateContract.ts';
import { OWN_KEY, OWN_TEMPLATE_WORDS, OWN_TITLE_MAX_CHARS } from './ownTemplate.strings.ts';
import { foldBpm, ownTemplateOpCount, type OwnTemplateDef } from './ownTemplatePlan.ts';
import { MAX_TEMPLATE_OPS, scaleTime } from './templatePlan.ts';
import { ownBeats } from './lineage.ts';
import { flashGapFrames } from './flashSafety.ts';
import { findFont } from './fonts.ts';
import { findEffect, transitionDef, type EffectInstance } from './effects.ts';
import { OP_ONLY_EFFECTS } from './livingContract.ts';
import { escapeFieldText, FIELD_NAMES, isPersonToken, parseFields, serialiseToken } from './fields.ts';
import { titleTextProblems } from './titleFields.ts';
import { packFieldsIn } from './templateContract.ts';
import { findMusicStyle, MUSIC_GENERATOR, MUSIC_STYLE_ID } from './musicStyles.ts';
import { MUSIC_RECORDED_GENERATOR } from './musicKits.ts';
import { findTextPreset, TEXT_PRESETS } from './textPresets.ts';
import { canonical } from './entities.ts';
import { sha256Hex } from './sha256.ts';

type RT = T.RationalTime;
type SlotDef = TemplateDef['slots'][number];
type TextDef = TemplateDef['texts'][number];
type LookDef = TemplateDef['adjust'][number];
type EffectSpec = NonNullable<SlotDef['effects']>[number];

export interface CaptureOptions {
  /** The name the owner typed (kept as typed; the deny check on it is a warning, ownTemplateScan.ts). */
  name: string;
  genre: (typeof TEMPLATE_GENRES)[number];
  lang: 'he' | 'en';
  /** «להשאיר את הטקסט»: the titles' own words, person tokens removed, live tokens of FIELD_NAMES only (C2a). */
  keepWords: boolean;
}

// ---------- exact fractions ----------
type Q = { n: bigint; d: bigint };
const gcd = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; while (b) { [a, b] = [b, a % b]; } return a || 1n; };
const q = (n: bigint, d: bigint): Q => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d); return { n: n / g, d: d / g }; };
const qAdd = (a: Q, b: Q): Q => q(a.n * b.d + b.n * a.d, a.d * b.d);
const qSub = (a: Q, b: Q): Q => q(a.n * b.d - b.n * a.d, a.d * b.d);
const floorQ = (a: Q): bigint => { const x = a.n / a.d; return a.n % a.d !== 0n && a.n < 0n ? x - 1n : x; };
/** round half up of a·k (k an integer) */
const roundTimes = (a: Q, k: bigint): bigint => floorQ(q(2n * a.n * k + a.d, 2n * a.d));
const qOfTime = (t: RT): Q => q(BigInt(t.value), BigInt(t.timescale));

/** Timeline beats of the one music clip (exact), and the position / time maps between them (the interval is extended outside). */
function beatAxis(tb: readonly RT[]) {
  const L = tb.length;
  const seg = (j: number) => Math.max(0, Math.min(L - 2, j));
  const posOf = (t: RT): Q => {
    let lo = 0, hi = L; // first beat after t
    while (lo < hi) { const m = (lo + hi) >> 1; if (T.lt(t, tb[m]!)) hi = m; else lo = m + 1; }
    const j = seg(lo - 1);
    const num = qOfTime(T.sub(t, tb[j]!)), den = qOfTime(T.sub(tb[j + 1]!, tb[j]!));
    return qAdd(q(BigInt(j), 1n), q(num.n * den.d, num.d * den.n));
  };
  const timeOf = (p: Q): RT => {
    const j = seg(Number(floorQ(p)));
    const f = qSub(p, q(BigInt(j), 1n));
    return T.add(tb[j]!, scaleTime(T.sub(tb[j + 1]!, tb[j]!), f.n, f.d));
  };
  const outside = (t: RT) => T.lt(t, tb[0]!) || T.lt(tb[L - 1]!, t);
  return { posOf, timeOf, outside };
}

const isElement = (a: Asset | undefined) => (a?.provenance.procedural?.id ?? '').startsWith('element.');
const isSfx = (a: Asset | undefined) => (a?.provenance.procedural?.id ?? '').startsWith('sfx.');
const isPicture = (a: Asset | undefined): a is Asset => !!a && (!!a.video || (a.kind === 'image' && !!a.image)) && !isElement(a);
const end = (c: Clip) => T.add(c.start, c.duration);
const has = (o: object, k: string) => Object.hasOwn(o, k) && (o as Record<string, unknown>)[k] !== undefined;
const HEX6 = /^#[0-9A-Fa-f]{6}$/;
const secondsOf = (frames: number, rate: { num: number; den: number }) => Math.round(((frames * rate.den) / rate.num) * 1e6) / 1e6;

/** A shape the effect's own param schema gives a key: the enum members, a #hex colour string, or a plain value. */
function paramKind(type: string, key: string): { enum: readonly string[] } | 'string' | 'other' | null {
  const fx = findEffect(type);
  const shape = fx?.params.shape as Record<string, unknown> | undefined;
  let s = shape && Object.hasOwn(shape, key) ? (shape[key] as { def: { type: string; innerType?: unknown }; options?: readonly string[] }) : null;
  if (!s) return null;
  while (['default', 'optional', 'nullable', 'prefault'].includes(s.def.type) && s.def.innerType) s = s.def.innerType as typeof s;
  if (s.def.type === 'enum') return { enum: s.options ?? [] };
  return s.def.type === 'string' ? 'string' : 'other';
}

/**
 * An effect list read key by key (OWN_EFFECT_INSTANCE_KEYS): kept effects with static params of number, boolean, an enum member or
 * a #RRGGBB colour; the reasons for everything left out.
 */
function readEffects(list: readonly EffectInstance[] | undefined): { specs: EffectSpec[]; codes: OwnNotKeptCode[] } {
  const specs: EffectSpec[] = [], codes: OwnNotKeptCode[] = [];
  for (const e of list ?? []) {
    const type = e.type;
    if (!findEffect(type)) continue; // not in this build's registry: a valid document holds none
    if (Object.hasOwn(OP_ONLY_EFFECTS, type)) { codes.push('depth'); continue; } // «תמונה חיה» needs the picture's own depth
    if (e.enabled !== true) { codes.push('effect_disabled'); continue; }
    if (type === 'color.lut') { codes.push('lut'); continue; } // a table without its library entry would be a no-op that looks carried (C2c)
    if (e.keyframes && Object.keys(e.keyframes).length) codes.push('effect_keyframes');
    if (e.modulate && Object.keys(e.modulate).length) codes.push('effect_modulate');
    if (has(e, 'curves')) codes.push('curves');
    const params: Record<string, number | string | boolean> = {};
    const fx = findEffect(type)!;
    for (const k of Object.keys(fx.params.shape)) {
      if (!Object.hasOwn(e.params, k)) continue;
      const v = e.params[k];
      const kind = paramKind(type, k);
      if (typeof v === 'number' || typeof v === 'boolean') { if (kind === 'other') params[k] = v; continue; }
      if (typeof v !== 'string') continue;
      if (kind && typeof kind === 'object' && kind.enum.includes(v)) params[k] = v;
      else if (kind === 'string' && HEX6.test(v)) params[k] = v;
      else codes.push('effect_text_param'); // a free string (the date stamp's text): dropped, the default applies
    }
    specs.push({ type, ...(Object.keys(params).length ? { params } : {}) });
  }
  return { specs: specs.slice(0, 16), codes };
}

/** A title's style read by name (OWN_TEXT_STYLE_KEYS); fontFamily only from FONT_CATALOG (C2b). */
const STYLE_READERS: { [K in (typeof OWN_TEXT_STYLE_KEYS)[number]]: (s: TextStyle) => unknown } = {
  fontFamily: (s) => (findFont(s.fontFamily) ? s.fontFamily : DEFAULT_TEXT_STYLE.fontFamily),
  fontWeight: (s) => s.fontWeight, sizeFrac: (s) => s.sizeFrac, color: (s) => s.color, align: (s) => s.align, direction: (s) => s.direction,
  lineHeight: (s) => s.lineHeight, background: (s) => s.background, stroke: (s) => s.stroke, strokeFrac: (s) => s.strokeFrac,
  gradient: (s) => (s.gradient ? { colors: s.gradient.colors.map((c) => c), angle: s.gradient.angle } : undefined),
  tracking: (s) => (s.tracking != null && s.tracking !== 0 ? s.tracking : undefined),
  stroke2: (s) => (s.stroke2 ? { color: s.stroke2.color, widthFrac: s.stroke2.widthFrac } : undefined),
  glow: (s) => (s.glow ? { color: s.glow.color, radiusFrac: s.glow.radiusFrac, intensity: s.glow.intensity } : undefined),
  extrude: (s) => (s.extrude ? { color: s.extrude.color, depthFrac: s.extrude.depthFrac, angle: s.extrude.angle, shade: s.extrude.shade } : undefined),
  longShadow: (s) => (s.longShadow ? { color: s.longShadow.color, lengthFrac: s.longShadow.lengthFrac, angle: s.longShadow.angle } : undefined),
};
function readStyle(s: TextStyle): { style: NonNullable<TextDef['style']>; fontChanged: boolean } {
  const out: Record<string, unknown> = {};
  for (const k of OWN_TEXT_STYLE_KEYS) { const v = STYLE_READERS[k](s); if (v !== undefined) out[k] = v; }
  return { style: out as NonNullable<TextDef['style']>, fontChanged: out.fontFamily !== s.fontFamily };
}
/** The preset applied before the style (C7): one without a shadow (title effects are not carried) whose look equals the title's, else clean-white. */
function presetFor(s: TextStyle): string {
  const same = TEXT_PRESETS.find((p) => !p.shadow && !TEXT_LOOK_FIELDS.some((k) => p.style[k] != null) && p.style.fontFamily === s.fontFamily && p.style.fontWeight === s.fontWeight && p.style.sizeFrac === s.sizeFrac && p.style.color === s.color && p.style.background === s.background && p.style.stroke === s.stroke && p.style.strokeFrac === s.strokeFrac);
  return same?.id ?? (findTextPreset('clean-white') ? 'clean-white' : TEXT_PRESETS.find((p) => !p.shadow)!.id);
}

/**
 * A title's words (C2a). Without «להשאיר את הטקסט»: the placeholder, or only the live tokens of FIELD_NAMES when the title has live
 * fields. With it: the words as written, person tokens removed, live tokens of FIELD_NAMES kept. Words that would read as a pack
 * field or a broken field in a template, or that are longer than a template's 200 characters, become the placeholder.
 */
function titleWords(c: TextClip, keepWords: boolean, n: number): { default: TextDef['default']; fallback?: TextDef['fallback']; maxChars: number; person: boolean; kept: boolean } {
  const ph = { he: OWN_TEMPLATE_WORDS.titlePlaceholder.he(n), en: OWN_TEMPLATE_WORDS.titlePlaceholder.en(n) };
  const placeholder = (person: boolean) => ({ default: ph, maxChars: OWN_TITLE_MAX_CHARS, person, kept: false });
  let text: string, person = false, live = false;
  if (c.fields === true) {
    const parts = parseFields(c.text);
    person = parts.some((p) => 'token' in p && isPersonToken(p.token));
    const liveTokens = parts.flatMap((p) => ('token' in p && !isPersonToken(p.token) && (FIELD_NAMES as readonly string[]).includes(p.token.name) ? [serialiseToken(p.token)] : []));
    live = liveTokens.length > 0;
    text = keepWords
      ? parts.map((p) => ('literal' in p ? escapeFieldText(p.literal) : 'token' in p && !isPersonToken(p.token) && (FIELD_NAMES as readonly string[]).includes(p.token.name) ? serialiseToken(p.token) : '')).join('')
      : liveTokens.join(' ');
  } else text = keepWords ? c.text.replace(/[{}]/g, '') : '';
  text = text.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
  if (!text || text.length > 200 || packFieldsIn(text).length) return placeholder(person);
  const def = { he: text, en: text };
  const fallback = live ? ph : undefined;
  for (const lang of ['he', 'en'] as const) if (titleTextProblems(def[lang], fallback?.[lang]).length) return placeholder(person);
  return { default: def, ...(fallback ? { fallback } : {}), maxChars: Math.min(500, Math.max(OWN_TITLE_MAX_CHARS, text.length)), person, kept: keepWords };
}

/** The ops a look's opacity keys make when they are exactly the planner's fade (0→1 in f frames, 1→0 in the last f): f, else null. */
function fadeFrames(c: AdjustmentClip, rate: { num: number; den: number }): number | null {
  const kf = c.keyframes;
  if (!kf) return 0;
  const props = Object.keys(kf).filter((k) => (kf as Record<string, unknown[] | undefined>)[k]?.length);
  if (!props.length) return 0;
  if (props.length !== 1 || props[0] !== 'opacity') return null;
  const keys = kf.opacity!;
  const len = T.frameIndexAt(c.duration, rate);
  const at: [number, number][] = [];
  for (const k of keys) {
    if (k.easing !== 'linear' || !T.isFrameAligned(k.time, rate)) return null;
    at.push([T.frameIndexAt(k.time, rate), k.value]);
  }
  const f = at[1]?.[0] ?? 0;
  if (f < 1 || f > Math.floor(len / 2)) return null;
  const want: [number, number][] = [[0, 0], [f, 1], ...(len - f > f ? [[len - f, 1] as [number, number]] : []), [len, 0]];
  return at.length === want.length && want.every(([t, v], i) => at[i]![0] === t && at[i]![1] === v) ? f : null;
}

const designedFor = (w: number, h: number) => (h > w * 1.1 ? 'tall' : w > h * 1.1 ? 'wide' : 'square');

/**
 * Throws OwnTemplateRefusal: nothing_to_save, too_many_slots, too_many_operations (C8, counted with ownTemplateOpCount),
 * own_template_too_large; too_many_items (more titles or looks than a template holds).
 * The id is tpl.own- + the first 12 hex of sha256 of the canonical def without id and name.
 * report.clips holds every clip of the main sequence exactly once (partitionProblems, C6).
 */
export function captureOwnTemplate(doc: ProjectDocument, opts: CaptureOptions): { def: TemplateDef; report: OwnTemplateReport } {
  const rate = doc.settings.frameRate, fps = rate.num / rate.den, gap = flashGapFrames(fps);
  const frame = (t: RT) => T.nearestFrameIndex(t, rate);
  const seq = doc.sequences[doc.mainSequenceId];
  const tracks: readonly Track[] = seq?.tracks ?? [];
  const asset = (id: string) => (Object.hasOwn(doc.assets, id) ? doc.assets[id] : undefined);
  const verdicts = new Map<string, OwnClipVerdict>();
  const rows = new Map<OwnNotKeptCode, number[]>();
  const note = (code: OwnNotKeptCode, at: RT | number) => { const list = rows.get(code) ?? []; list.push(typeof at === 'number' ? at : frame(at)); rows.set(code, list); };
  const notKept = (c: Clip, code: OwnNotKeptCode) => { verdicts.set(c.id, { clipId: c.id, kept: false, code }); note(code, c.start); };

  // ----- shots: the lowest shown video track holding a picture -----
  const pictureTrack = tracks.find((t) => t.kind === 'video' && !t.hidden && t.clips.some((c) => c.type === 'media' && isPicture(asset(c.assetId))));
  const shots = (pictureTrack?.clips ?? []).filter((c): c is MediaClip => c.type === 'media' && isPicture(asset(c.assetId))).sort((x, y) => T.cmp(x.start, y.start));
  if (!shots.length) throw ownTemplateRefusal('nothingToSave');
  if (shots.length > 120) throw ownTemplateRefusal('tooManySlots', shots.length, 120);
  const cuts: RT[] = [...shots.map((c) => c.start), end(shots[shots.length - 1]!)];
  const a = cuts[0]!, filmEnd = cuts[cuts.length - 1]!;
  shots.forEach((c, i) => { const next = shots[i + 1]; if (next && T.lt(end(c), next.start)) note('gap_closed', end(c)); });

  // ----- the axis -----
  const musicClips: MediaClip[] = [];
  for (const t of tracks) {
    if (t.kind !== 'audio' || t.muted) continue;
    for (const c of t.clips) {
      if (c.type !== 'media' || c.freeze || c.reverse) continue;
      const as = asset(c.assetId);
      if (!as || as.video || as.kind === 'image' || !as.audio) continue;
      if (!T.lt(c.start, filmEnd) || !T.lt(a, end(c))) continue;
      const own = ownBeats(doc, c.assetId);
      if (own && own.beats.length >= 2) musicClips.push(c);
    }
  }
  const one = musicClips.length === 1 ? musicClips[0]! : null;
  const unitSpeed = !!one && (!one.speed || one.speed.num === one.speed.den) && !one.speedEnd;
  const axis: 'beats' | 'frames' = one && unitSpeed ? 'beats' : 'frames';
  const axisReason: (typeof OWN_AXIS_REASONS)[number] | null = axis === 'beats' ? null : musicClips.length === 0 ? 'music_none' : musicClips.length > 1 ? 'music_many' : 'music_speed';

  // ----- positions -----
  let lead = 0, meter = 4, bpm: number | null = null, beatsUnder = 0, fallbackBpm = 120;
  /** An edge of the film on the axis (ticks or frames from the origin); `first` = the first cut (checked against the music). */
  let positionOf: (t: RT, first?: boolean) => number;
  if (axis === 'beats') {
    const c = one!, own = ownBeats(doc, c.assetId)!;
    const fileBeats = [...own.beats].sort(T.cmp).filter((b, i, l) => i === 0 || !T.eq(l[i - 1]!, b));
    const tb = fileBeats.map((b) => T.add(c.start, T.sub(b, c.sourceIn)));
    const ax = beatAxis(tb);
    meter = Math.max(1, Math.min(12, own.analysis.meter ?? 4));
    bpm = own.analysis.bpm !== null && own.analysis.bpm >= 20 && own.analysis.bpm <= 400 ? own.analysis.bpm : null;
    const intervals = tb.slice(1).map((t, i) => T.toSeconds(T.sub(t, tb[i]!))).sort((x, y) => x - y);
    const median = intervals[Math.floor(intervals.length / 2)]!;
    fallbackBpm = Math.round(Math.min(180, Math.max(60, foldBpm(own.analysis.bpm ?? 60 / median))) * 1e6) / 1e6;
    beatsUnder = tb.filter((t) => !T.lt(t, a) && T.lt(t, filmEnd)).length;
    // the origin: the bar start at or before the first cut (measured bar starts, extended every `meter` beats both ways)
    const down = [...new Set(own.downbeats.map((db) => { let i = fileBeats.findIndex((b) => !T.lt(b, db)); if (i < 0) i = fileBeats.length - 1; return i; }))].sort((x, y) => x - y);
    const pa = ax.posOf(a), paFloor = Number(floorQ(pa));
    let B: number;
    if (!down.length) B = paFloor;
    else if (paFloor < down[0]!) B = down[0]! - meter * Math.ceil((down[0]! - paFloor) / meter);
    else { const d0 = down.filter((x) => x <= paFloor).pop()!; B = d0 + meter * Math.floor((paFloor - d0) / meter); }
    const tpb = BigInt(TICKS_PER_BEAT);
    let leadQ: Q | null = null;
    const quantise = (t: RT, first: boolean): number => {
      const x = qSub(ax.posOf(t), q(BigInt(B), 1n)), want = frame(t);
      if (ax.outside(t)) note('outside_beats', want);
      for (const d of TICK_DENOMS) {
        const m = roundTimes(x, BigInt(d)), cand = qAdd(q(BigInt(B), 1n), q(m, BigInt(d)));
        const at = first || !leadQ ? ax.timeOf(cand) : T.add(a, T.sub(ax.timeOf(cand), ax.timeOf(leadQ)));
        if (frame(at) === want) return Number(m * (tpb / BigInt(d)));
      }
      note('cut_rounded', want);
      return Number(roundTimes(x, tpb));
    };
    lead = quantise(a, true);
    if (lead >= meter * TICKS_PER_BEAT) { B += meter; lead -= meter * TICKS_PER_BEAT; }
    if (lead < 0) { B -= meter; lead += meter * TICKS_PER_BEAT; }
    leadQ = qAdd(q(BigInt(B), 1n), q(BigInt(lead), tpb));
    positionOf = (t, first) => (first ? lead : quantise(t, false));
  } else {
    const fa = frame(a);
    positionOf = (t) => frame(t) - fa;
  }

  // ----- slots -----
  const pos: number[] = [lead];
  for (let i = 1; i < cuts.length; i++) {
    let p = positionOf(cuts[i]!);
    if (p <= pos[i - 1]!) { note('cut_rounded', cuts[i]!); p = pos[i - 1]! + 1; }
    pos.push(p);
  }
  // cuts closer than the flash gap (C5): the planner merges them; the dialog never promises "the same cuts" for them
  const cutFrames = cuts.map(frame), close: number[] = [];
  cutFrames.forEach((f, i) => { if (i > 0 && f - cutFrames[i - 1]! < gap) close.push(f); });
  for (const f of close) note('cuts_close', f);

  const linkedSound = (c: MediaClip) => !!c.linkGroupId && tracks.some((t) => t.kind === 'audio' && !t.muted && t.clips.some((x) => x.type === 'media' && x.id !== c.id && x.linkGroupId === c.linkGroupId && x.gain > 0));
  const slots: SlotDef[] = shots.map((c, i) => {
    const key = OWN_KEY.shot(i + 1), as = asset(c.assetId)!;
    verdicts.set(c.id, { clipId: c.id, kept: true, as: 'slot', key });
    // what is not kept of the shot, key by key (OWN_MEDIA_CLIP_KEYS)
    const tf = c.transform;
    if (tf.x !== 0 || tf.y !== 0 || tf.scale !== 1 || tf.rotation !== 0 || tf.opacity !== 1) note('transform', c.start);
    if (c.keyframes && Object.values(c.keyframes).some((l) => l?.length)) note('camera_move', c.start);
    if (c.blend !== undefined && c.blend !== 'normal') note('blend', c.start);
    if (c.follow !== undefined) note('follow', c.start);
    if (as.kind !== 'image' && !T.isZero(c.sourceIn)) note('source_window', c.start);
    if ((c.speed && c.speed.num !== c.speed.den) || c.speedEnd || c.rampWindow || c.speedCurve || c.keepPitch) note('speed', c.start);
    if (c.freeze) note('freeze', c.start);
    if (c.reverse) note('reverse', c.start);
    if (c.mask) note('mask', c.start);
    if (c.redact) note('redact', c.start);
    if (c.multicam) note('multicam', c.start);
    if (c.stabilise) note('stabilise', c.start);
    if (c.impact) note('impact', c.start);
    if (has(c, 'subject')) note('subject', c.start);
    const fx = readEffects(c.effects);
    // each reason once per shot: a living picture's depth and its depth.living effect are one «תמונה חיה», not two
    for (const code of new Set<OwnNotKeptCode>([...(has(c, 'depth') ? ['depth' as const] : []), ...fx.codes])) note(code, c.start);
    const tr = c.transition;
    let transitionIn: SlotDef['transitionIn'];
    if (tr) {
      if (tr.seed !== undefined) note('transition_seed', c.start);
      const options = transitionDef(tr.type)?.options ?? [];
      const seconds = secondsOf(tr.frames, rate);
      if (seconds > 2) note('transition_long', c.start); // a template holds at most 2 s (TemplateDef transitionIn.seconds): kept at 2 s
      transitionIn = {
        type: tr.type, seconds: Math.min(2, Math.max(0.04, seconds)), dir: 'fixed',
        ...(tr.sync !== undefined ? { sync: tr.sync } : {}), ...(tr.velocity !== undefined ? { velocity: tr.velocity } : {}),
        ...(tr.color !== undefined && options.includes('color') && HEX6.test(tr.color) ? { color: tr.color } : {}),
      };
    }
    const span = axis === 'beats' ? { ticks: pos[i + 1]! - pos[i]! } : { frames: pos[i + 1]! - pos[i]! };
    return {
      key, role: { he: OWN_TEMPLATE_WORDS.shotRole.he(i + 1), en: OWN_TEMPLATE_WORDS.shotRole.en(i + 1) },
      accept: as.kind === 'image' ? 'image' : 'video', span,
      ...(transitionIn ? { transitionIn } : {}),
      ...(linkedSound(c) ? { keepAudio: true } : {}),
      ...(fx.specs.length ? { effects: fx.specs } : {}),
    } satisfies SlotDef;
  });
  /** The slot covering an axis position (the last one at or before it). */
  const slotAt = (p: number) => { let i = 0; while (i + 1 < slots.length && pos[i + 1]! <= p) i++; return slots[i]!.key; };
  /** [from, to) of an item on the axis, clamped to the shots; null when nothing of it lies over them. */
  const onAxis = (c: Clip): { slot: string; from: number; to: number } | null => {
    const s = T.max(c.start, a), e = T.min(end(c), filmEnd);
    if (!T.lt(s, e)) return null;
    if (T.lt(c.start, a) || T.lt(filmEnd, end(c))) note('title_place', c.start);
    const from = T.eq(s, a) ? pos[0]! : positionOf(s), to = T.eq(e, filmEnd) ? pos[pos.length - 1]! : positionOf(e);
    return to > from ? { slot: slotAt(from), from, to } : null;
  };

  // ----- titles and looks; everything else is classified by type -----
  const texts: TextDef[] = [], looks: LookDef[] = [];
  let keptWordsCount = 0;
  const byStart = (list: Clip[]) => [...list].sort((x, y) => T.cmp(x.start, y.start) || (x.id < y.id ? -1 : 1));
  const titleClips = byStart(tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips));
  for (const c of titleClips) {
    switch (c.type) {
      case 'text': {
        if (c.role === 'credits') { notKept(c, 'credits_card'); break; }
        const on = onAxis(c);
        if (!on) { notKept(c, 'title_place'); break; }
        const n = texts.length + 1, key = OWN_KEY.title(n);
        const words = titleWords(c, opts.keepWords, n);
        if (words.person) note('person_field', c.start);
        if (words.kept) keptWordsCount++;
        const { style, fontChanged } = readStyle(c.style);
        if (fontChanged) note('font_family', c.start);
        const tf = c.transform;
        const x = Math.max(-0.5, Math.min(0.5, tf.x)), y = Math.max(-0.5, Math.min(0.5, tf.y));
        if (x !== tf.x || y !== tf.y) note('title_place', c.start);
        if (tf.scale !== 1 || tf.rotation !== 0 || tf.opacity !== 1) note('title_transform', c.start);
        if (c.keyframes && Object.values(c.keyframes).some((l) => l?.length)) note('title_motion', c.start);
        if (c.effects?.length) note('title_effects', c.start);
        if (c.blend !== undefined && c.blend !== 'normal') note('blend', c.start);
        if (c.follow !== undefined) note('follow', c.start);
        if (has(c, 'behind')) note('behind', c.start);
        const an = c.animation;
        const anim = an ? { by: an.by, in: an.in, out: an.out, loop: an.loop, inSeconds: Math.min(10, Math.max(0.04, secondsOf(an.inFrames, rate))), outSeconds: Math.min(10, Math.max(0.04, secondsOf(an.outFrames, rate))) } : undefined;
        texts.push({
          key, role: { he: OWN_TEMPLATE_WORDS.titleRole.he(n), en: OWN_TEMPLATE_WORDS.titleRole.en(n) },
          default: words.default, ...(words.fallback ? { fallback: words.fallback } : {}), maxChars: words.maxChars,
          presetId: presetFor(c.style), ...(anim ? { anim } : {}), at: { slot: on.slot }, place: { x, y }, style, on,
        });
        verdicts.set(c.id, { clipId: c.id, kept: true, as: 'title', key });
        break;
      }
      case 'drawn': notKept(c, 'drawn'); break;
      case 'caption': notKept(c, 'captions'); break;
      default: notKept(c, 'other_pictures');
    }
  }
  for (const c of byStart(tracks.filter((t) => t.kind === 'adjustment').flatMap((t) => t.clips))) {
    if (c.type !== 'adjustment') { notKept(c, c.type === 'drawn' ? 'drawn' : 'other_pictures'); continue; }
    const fx = readEffects(c.effects);
    const fade = fadeFrames(c, rate);
    const fadeSeconds = fade ? secondsOf(fade, rate) : 0;
    const on = onAxis(c);
    if (!fx.specs.length || !on) { for (const code of fx.codes) note(code, c.start); notKept(c, fx.codes[0] ?? (on ? 'effect_disabled' : 'title_place')); continue; }
    for (const code of fx.codes) note(code, c.start);
    if (fade === null || fadeSeconds > 2 || c.transform.opacity !== 1) note('opacity_keys', c.start);
    if (c.mask) note('look_mask', c.start);
    if (c.target) note('look_target', c.start); // the lane or clip it names belongs to this film: the template's look covers everything below
    if (c.blend !== undefined && c.blend !== 'normal') note('blend', c.start);
    if (c.follow !== undefined) note('follow', c.start);
    const key = OWN_KEY.look(looks.length + 1);
    looks.push({ key, span: { slots: [on.slot] }, effects: fx.specs, ...(fade && fadeSeconds <= 2 ? { fadeSeconds } : {}), on });
    verdicts.set(c.id, { clipId: c.id, kept: true, as: 'look', key });
  }
  if (texts.length > TEMPLATE_LIMITS.own.texts || looks.length > TEMPLATE_LIMITS.own.adjust) throw ownTemplateRefusal('tooManyItems', texts.length, looks.length, TEMPLATE_LIMITS.own.texts, TEMPLATE_LIMITS.own.adjust);

  // ----- the rest: other pictures, sound, captions -----
  const slotOfLink = new Map(shots.flatMap((c, i) => (c.linkGroupId ? [[c.linkGroupId, slots[i]!.key] as const] : [])));
  let builtin: string | undefined;
  for (const t of tracks) for (const c of t.clips) {
    if (verdicts.has(c.id)) continue;
    if (c.type === 'drawn') { notKept(c, 'drawn'); continue; }
    if (c.type === 'caption') { notKept(c, 'captions'); continue; }
    if (c.type !== 'media') { notKept(c, 'other_pictures'); continue; }
    const as = asset(c.assetId);
    if (t.kind !== 'audio') { notKept(c, isElement(as) ? 'element' : 'other_pictures'); continue; }
    const linked = c.linkGroupId ? slotOfLink.get(c.linkGroupId) : undefined;
    if (linked && slots.find((s) => s.key === linked)?.keepAudio && !t.muted && c.gain > 0) { verdicts.set(c.id, { clipId: c.id, kept: true, as: 'slot', key: linked }); continue; }
    const proc = as?.provenance.procedural;
    if (isSfx(as)) notKept(c, 'sfx');
    else if (proc && MUSIC_STYLE_ID.test(proc.id) && proc.generator === MUSIC_RECORDED_GENERATOR) notKept(c, 'recorded_music');
    else if (proc && MUSIC_STYLE_ID.test(proc.id) && proc.generator === MUSIC_GENERATOR) {
      // built-in music made by the synth only (C2e): its style is a suggestion of the template; the seed is never stored
      if (builtin === undefined && !t.muted && findMusicStyle(proc.id) && (axis === 'frames' || c === one)) builtin = proc.id;
      // the clip is not carried; its style is (music_style), so «מה לא נשמר» has no row for it
      if (builtin === proc.id) verdicts.set(c.id, { clipId: c.id, kept: false, code: 'music_file' });
      else notKept(c, 'music_file');
    } else if (musicClips.includes(c) || (ownBeats(doc, c.assetId)?.beats.length ?? 0) >= 2) notKept(c, 'music_file');
    else notKept(c, 'own_sound');
  }
  if (tracks.some((t) => t.kind === 'caption' && t.caption)) note('caption_style', T.ZERO);
  const others = Object.values(doc.sequences).filter((s) => s.id !== doc.mainSequenceId && s.tracks.some((t) => t.clips.length));
  for (let i = 0; i < others.length; i++) note('other_sequences', 0);

  // ----- the definition -----
  const counts = { shots: slots.length, titles: texts.length, looks: looks.length, beats: axis === 'beats' };
  const body = {
    version: 1,
    hint: { he: OWN_TEMPLATE_WORDS.hint.he(counts), en: OWN_TEMPLATE_WORDS.hint.en(counts) },
    genre: opts.genre, designedFor: designedFor(doc.settings.width, doc.settings.height),
    tempo: { fallbackBpm },
    music: { need: 'optional' as const, startAt: axis === 'beats' ? 'first-downbeat' as const : 'zero' as const, ...(builtin ? { builtin } : {}) },
    slots, slotUse: { mode: 'all' as const, min: 1 }, texts, elements: [], sfx: [], adjust: looks,
    own: {
      madeFrom: 'own-film' as const, axis, rate: { num: rate.num, den: rate.den }, lead, meter,
      origin: { bpm, beats: beatsUnder, seconds: Math.round(T.toSeconds(T.sub(filmEnd, a)) * 1000) / 1000, slots: slots.length },
      keptWords: opts.keepWords,
    },
  };
  const id = `${OWN_TEMPLATE_ID_PREFIX}${sha256Hex(canonical(body)).slice(0, 12)}`;
  const def = TemplateDefSchema.parse({ id, name: { he: opts.name, en: opts.name }, ...body });
  const ops = ownTemplateOpCount(def as OwnTemplateDef);
  if (ops > MAX_TEMPLATE_OPS) throw ownTemplateRefusal('tooManyOperations', ops, MAX_TEMPLATE_OPS);
  const bytes = new TextEncoder().encode(canonical(def)).length;
  if (bytes > OWN_TEMPLATE_STORE.entryBytes) throw ownTemplateRefusal('entryTooLarge', bytes, OWN_TEMPLATE_STORE.entryBytes);

  // ----- the report (kept counts from the saved definition itself, C6) -----
  const keptCount: Record<(typeof OWN_KEPT_KINDS)[number], number> = {
    shots: def.slots.length, titles: def.texts.length, looks: def.adjust.length,
    transitions: def.slots.filter((s) => s.transitionIn).length,
    shot_effects: def.slots.reduce((n, s) => n + (s.effects?.length ?? 0), 0),
    music_style: def.music.builtin ? 1 : 0,
    title_words: def.own!.keptWords ? keptWordsCount : 0,
  };
  const report: OwnTemplateReport = {
    kept: OWN_KEPT_KINDS.map((kind) => ({ kind, count: keptCount[kind] })),
    notKept: OWN_NOT_KEPT_CODES.filter((code) => rows.has(code)).map((code) => {
      const at = rows.get(code)!;
      return { code, count: at.length, atFrames: [...new Set(at)].sort((x, y) => x - y).slice(0, 20) };
    }),
    clips: tracks.flatMap((t) => t.clips.map((c) => verdicts.get(c.id)!)),
    axis, axisReason,
    cutsClose: close.length ? { atFrames: close.slice(0, 20), gapFrames: gap } : null,
    operations: { count: ops, max: MAX_TEMPLATE_OPS },
  };
  return { def, report };
}

/** The drawn strip of an own definition (integers only; never a picture). */
export function ownSchematic(def: TemplateDef): OwnSchematic {
  const own = def.own;
  const span = (s: SlotDef['span']) => ('ticks' in s ? s.ticks : 'frames' in s ? s.frames : 0);
  return {
    unit: own?.axis === 'frames' ? 'frames' : 'ticks', meter: own?.meter ?? 4, lead: own?.lead ?? 0,
    slots: def.slots.map((s) => ({ len: span(s.span), accept: s.accept })),
    texts: def.texts.map((t) => ({ from: t.on?.from ?? 0, to: t.on?.to ?? 0 })),
    looks: def.adjust.map((l) => ({ from: l.on?.from ?? 0, to: l.on?.to ?? 0 })),
  };
}
