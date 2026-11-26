/**
 * The template planner (ADR-0016): pure, (document, template, input) -> TemplatePlan of public ops with bindings.
 * Rule-based; no model. Nothing here reads the clock, the disk or a random source: equal inputs give equal plans.
 *
 * How a plan is made:
 * - Anchor: input.at (frame-aligned), else 0 on an empty main sequence, else the end of the last picture or title clip.
 * - Grid: with music, its analysed beats (and bar starts) as they will fall on the timeline once the music is placed at the
 *   anchor with sourceIn = its first bar start (else its first beat, or 0 for startAt 'zero'): timeline beat = at + (b − sourceIn),
 *   exact. Without music, beats every 60/fallbackBpm seconds from the anchor, exact rationals, and a bar every four beats.
 * - Slots: each span (beats, bars or seconds, scaled by the tempo option) ends at an exact grid time; every boundary is snapped
 *   ONCE to the nearest frame, and a slot's length is the difference of two snapped boundaries (ADR-0003). Slots past the
 *   music's last usable beat are dropped. A cut that would come less than flashGapFrames after the one before is left out by
 *   merging that slot into the one before it (ADR-0009), so no second holds more than three cuts.
 * - Media: in order or shuffled by seed, each slot taking the first of the next three media its `accept` allows, cycling; a
 *   video used again starts further in. Each source window keeps the next slot's transition frames free after it when the
 *   file is long enough. A video shorter than its slot blocks the plan (slot_too_short); nothing is padded or slowed down.
 * - Ops, in this order: picture clips, camera moves, transitions, graphic elements, adjustment looks, titles, sound effects,
 *   music. Every op that makes an item is bound to the item's key, so later steps and the run's slot records refer to it.
 *
 * Content packs (ADR-0022):
 * - Built-in music (input.builtinMusic): the grid is the steady grid of the style's tempo from the anchor, which is exactly
 *   the track's own grid once the track is placed at the anchor from its start, and it has no end. The track is made to
 *   measure: N = max(minBars, ceil((E − at)·bpm/240)) bars, where E is the EXACT grid time the last used slot ends at (before
 *   it is snapped to a frame). The server makes the track (assetsNeeded kind 'music') and it arrives with its known grid.
 *   The clip is placed with an explicit length: min(the track floored to whole frames, the pictures). So the music never
 *   ends after the pictures and at most one frame before them. When the slots end on the bar line the track ends on, the
 *   composed ending lands with the last picture and nothing is faded. When the track is longer (slots that do not end on a
 *   bar line, or the style's shortest track), the clip is cut at the last picture and faded out (set_clip_fades, one
 *   second, at most half the clip; notice builtin_music_faded). fit_music is not used: it would end the music on an earlier
 *   bar and leave the last pictures silent.
 * - Fields: a template's own title text may hold pack fields ({name} {name2} {age} {night} {place} {when}), written in from
 *   input.fields, and live fields of the life line ({hebrewDate} and the others), which stay in the text: the title is made
 *   with its live fields on (set_text_fields). When a pack field has no value, or a picture under the title has no capture
 *   date for its live fields to read, the title's fallback words are used instead and a notice says so. Text the caller
 *   typed (input.texts) is literal: nothing in it is read as a field. {n} stays the per-slot counter; in the template's own
 *   words it is written in BEFORE the field values, so a value that holds "{n}" stays as typed. {night} is worked out
 *   from input.fields.date and atLighting when it is not given (the date is an input; nothing reads a clock).
 * - Two graphic elements of one plan that would lie on the same track range: the earlier one is left out (notice
 *   element_dropped), so apply never fails with an overlap the plan did not show.
 */
import * as T from '@pulseframe/time';
import { z } from 'zod';
import type { Asset, Clip, ProjectDocument, Track } from './schema.ts';
import {
  ELEMENT_ID_TOKEN, fillFields, TICKS_PER_BEAT, PACK_FIELD_KEYS, TemplateDefSchema, TemplateError, TemplateInputSchema, TEMPLATE_METHOD,
  type PackFieldKey, type PackFieldsInput, type PackFieldValues, type PlannedSlot, type PredictedSlot, type TemplateDef, type TemplateInput, type TemplateNotice, type TemplatePlan, type TemplatePlanContext, type TemplateStep, type TemplateSummary, type TemplateWarning,
} from './templateContract.ts';
import { barsForDuration, exactLayoutFor, findMusicStyle, listMusicStyles, MUSIC_MAX_SECONDS, sampleFramesFor, type MusicStyle } from './musicStyles.ts';
import { musicEndingFor } from './musicSwap.ts';
import { resolveTitleText, titleFieldUse, titleTextProblems } from './titleFields.ts';
import { candleNight } from './packs/suggest.ts';
import { captureOf } from './capture.ts';
import { defaultMotionFrames, MOTION_PRESETS, shortestSafeLoopFrames } from './motionPresets.ts';
import { findEffect, GPU_EFFECT_IDS, GPU_TRANSITION_IDS, isTimeEffect, transitionDef, TRANSITION_IDS } from './effects.ts';
import { findTextPreset } from './textPresets.ts';
import { ELEMENT_IDS } from './elements.ts';
import { flashGapFrames } from './flashSafety.ts';
import { clipEnd } from './validate.ts';
import { isRamped, spareAfter } from './speed.ts';
import { beatsFor, ownBeats } from './lineage.ts';
import { foldBpm, ownTitleStyleStep, ownTransitionOptionsStep, placeOwnSlots, type OwnGridSource, type OwnSlotPlacement, type OwnTemplateDef } from './ownTemplatePlan.ts';
import { ownSchematic } from './ownTemplate.ts';
import { velocityNeeds } from './transitionTiming.ts';
import { OP_ONLY_EFFECTS } from './livingContract.ts';

type RT = T.RationalTime;
type SlotDef = TemplateDef['slots'][number];
type Timing = TemplateDef['texts'][number]['at'];

/** Bind names the planner gives to what is not an item of the template (an item key equal to one of these is refused). */
export const TEMPLATE_RESERVED_BINDS = { pictures: 'pictures-track', elements: 'elements-track', music: 'music' } as const;
/** The asset key of the built-in music track a plan asks the server to make (assetsNeeded kind 'music'). */
export const BUILTIN_MUSIC_ASSET_KEY = 'music-1';
/** The most operations one plan may hold (ApplyTemplateArgsSchema.ops). */
export const MAX_TEMPLATE_OPS = 2000;
const MAX_STEPS = 50;
const MOTION_IDS = new Set(MOTION_PRESETS.map((m) => m.id));
const TRANSITIONS = new Set<string>(TRANSITION_IDS);
const ELEMENTS = new Set<string>(ELEMENT_IDS);
const secs = (t: RT) => `${T.toSeconds(t).toFixed(3)} s`;

// ---------- reading direction ----------
/**
 * The transition or motion id that reads the same way in `lang`: for Hebrew (read right to left) the tokens "left" and
 * "right" of an id are swapped (push-left -> push-right, motion.move.pan-left -> motion.move.pan-right), when the swapped id
 * exists in this build. Every other id, and every id in English, is returned unchanged, so the result always exists when
 * the input does.
 */
export function mirrorForReading(id: string, lang: 'he' | 'en'): string {
  if (lang !== 'he') return id;
  const swapped = id.split(/([.-])/).map((part) => (part === 'left' ? 'right' : part === 'right' ? 'left' : part)).join('');
  if (swapped === id) return id;
  return TRANSITIONS.has(swapped) || MOTION_IDS.has(swapped) ? swapped : id;
}

// ---------- exact rationals ----------
const big = (t: RT) => ({ n: BigInt(t.value), d: BigInt(t.timescale) });
const floorDiv = (a: bigint, b: bigint) => { const q = a / b; return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q; };
/** 'n' or 'n/d' seconds as an exact time. */
const parseSeconds = (s: string): RT => { const m = /^(\d+)(?:\/(\d+))?$/.exec(s)!; return T.rt(BigInt(m[1]!), Number(m[2] ?? 1)); };
const halve = (t: RT): RT => T.rt(BigInt(t.value), t.timescale * 2);
const twice = (t: RT): RT => T.add(t, t);

// ---------- the grid (exported for the family film planner, familyFilm.ts; no behaviour change) ----------
export interface Grid {
  /** The n-th beat (n >= 1) strictly after c, or null when the grid ends first. */
  beatAfter(c: RT, n: number): RT | null;
  /** The n-th bar start (n >= 1) strictly after c, or null. */
  barAfter(c: RT, n: number): RT | null;
  /** Index of the first beat (bar start) at or after t, counted from the template start. */
  beatIndex(t: RT): number;
  barIndex(t: RT): number;
  /** The last usable grid time (music), or null for a grid without end. */
  last: RT | null;
  meter: number;
  /**
   * Wave 8 owntemplate (verifier C12): the exact time of the position n/d beats from grid beat 0 (d > 0).
   * - listGrid: beats[k] + (n/d − k)·(beats[k+1] − beats[k]) with k = floor(n/d): a fraction of the way between the two measured
   *   beats around the position. That is a DEFINITION, not a measurement of where the music is. null before beat 0 and past the
   *   last beat (a grid of measured beats is not extended here).
   * - steadyGrid: at + (n/d)·60/bpm with the exact bpm of the grid (6 decimals), for any n (the steady grid has no ends).
   * Built only with T.add / T.rt, with the fraction reduced first; a product too large for the fast path takes the BigInt path.
   */
  timeAt(n: bigint, d: bigint): RT | null;
}
export function listGrid(beats: readonly RT[], bars: readonly RT[] | null, meter: number): Grid {
  const firstAfter = (list: readonly RT[], c: RT) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (T.lt(c, list[m]!)) hi = m; else lo = m + 1; } return lo; };
  const firstAtOrAfter = (list: readonly RT[], c: RT) => { let lo = 0, hi = list.length; while (lo < hi) { const m = (lo + hi) >> 1; if (T.lte(c, list[m]!)) hi = m; else lo = m + 1; } return lo; };
  return {
    beatAfter: (c, n) => beats[firstAfter(beats, c) + n - 1] ?? null,
    barAfter: (c, n) => (bars ? bars[firstAfter(bars, c) + n - 1] ?? null : null),
    beatIndex: (t) => firstAtOrAfter(beats, t),
    barIndex: (t) => (bars ? firstAtOrAfter(bars, t) : 0),
    last: beats[beats.length - 1] ?? null,
    meter,
    timeAt: (n, d) => {
      if (d <= 0n) throw new RangeError('timeAt: the denominator must be positive');
      const k = floorDiv(n, d);
      if (k < 0n || k >= BigInt(beats.length)) return null;
      const i = Number(k), r = n - k * d;
      if (r === 0n) return beats[i]!;
      const next = beats[i + 1];
      if (!next) return null;
      return T.add(beats[i]!, scaleTime(T.sub(next, beats[i]!), r, d));
    },
  };
}
/** t·num/den as an exact time, the fraction reduced before T.rt (wave 8 owntemplate, verifier C12). */
export function scaleTime(t: RT, num: bigint, den: bigint): RT {
  let n = BigInt(t.value) * num, d = BigInt(t.timescale) * den;
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n < 0n ? -n : n, d);
  return T.rt(n / g, Number(d / g));
}
const gcd = (a: bigint, b: bigint): bigint => { while (b) { [a, b] = [b, a % b]; } return a || 1n; };
/** Beats every 60/bpm seconds from `at` (exact), a bar every 4 beats; endless. */
export function steadyGrid(at: RT, bpm: number): Grid {
  const b = big(T.fromSeconds(bpm.toFixed(6)));
  // one beat lasts 60/bpm = 60·b.d/b.n seconds
  const beatAt = (k: bigint): RT => T.add(at, T.rt(k * 60n * b.d, Number(b.n)));
  /** floor((t − at) / (beats·period)), the number of whole groups of `beats` beats from `at` to t */
  const groups = (t: RT, beats: bigint) => { const x = big(T.sub(t, at)); return floorDiv(x.n * b.n, x.d * 60n * b.d * beats); };
  const meter = 4;
  return {
    beatAfter: (c, n) => beatAt((T.lt(c, at) ? 0n : groups(c, 1n) + 1n) + BigInt(n - 1)),
    barAfter: (c, n) => beatAt(((T.lt(c, at) ? 0n : groups(c, BigInt(meter)) + 1n) + BigInt(n - 1)) * BigInt(meter)),
    beatIndex: (t) => { const k = groups(t, 1n); return Number(T.eq(beatAt(k), t) ? k : k + 1n); },
    barIndex: (t) => { const k = groups(t, BigInt(meter)); return Number(T.eq(beatAt(k * BigInt(meter)), t) ? k : k + 1n); },
    last: null,
    meter,
    // n/d beats of 60·b.d/b.n seconds each
    timeAt: (n, d) => {
      if (d <= 0n) throw new RangeError('timeAt: the denominator must be positive');
      return T.add(at, scaleTime(T.rt(60n * b.d, Number(b.n)), n, d));
    },
  };
}

/**
 * add_effect for each of an own template's shot effects, in order (wave 8 owntemplate; ownTemplateOpCount counts with it, C8). A shot
 * effect of a template is a spec {type, params} with static params only, like a template look: colour curves are never in a template
 * (reported curves at save), so there is nothing else to carry here.
 */
export function ownSlotEffectSteps(s: SlotDef, clipId: string | { $ref: string; out?: string }): TemplateStep[] {
  return (s.effects ?? []).map((e) => ({ op: 'add_effect', args: { clipId, type: e.type, ...(e.params ? { params: { ...e.params } } : {}) } }));
}

// ---------- where the graphic elements' track goes (ADR-0022) ----------
/**
 * The list index move_track needs to put the plan's new graphic-element track right above the topmost adjustment track, or null
 * when it is already above them all. It replays, on the track kinds alone, what the plan's ops do to the list before the move:
 * add_track video for the pictures (when `newPictureTrack`) and for the elements (ops.ts newTrack: a picture track goes above the
 * picture tracks, below the rest), then each add_adjustment of `lookRanges` (ops.ts placeTrack: the first unlocked adjustment
 * track free over the range, else a new one below the first title, caption or sound track). Pure; templatePlan.test.ts holds it
 * to the real ops.
 */
export function graphicsTrackIndex(tracks: readonly Track[], o: { newPictureTrack: boolean; lookRanges: readonly (readonly [RT, RT])[] }): number | null {
  type Sim = { kind: Track['kind']; locked: boolean; ranges: [RT, RT][]; graphics?: true };
  const list: Sim[] = tracks.map((t) => ({ kind: t.kind, locked: t.locked, ranges: t.clips.map((c) => [c.start, clipEnd(c)] as [RT, RT]) }));
  const insertAt = (kind: Track['kind']) => {
    const i = kind === 'video' ? list.findIndex((t) => t.kind !== 'video') : list.findIndex((t) => t.kind === 'text' || t.kind === 'caption' || t.kind === 'audio');
    return i < 0 ? list.length : i;
  };
  if (o.newPictureTrack) list.splice(insertAt('video'), 0, { kind: 'video', locked: false, ranges: [] });
  list.splice(insertAt('video'), 0, { kind: 'video', locked: false, ranges: [], graphics: true });
  for (const [s, e] of o.lookRanges) {
    const free = list.find((t) => t.kind === 'adjustment' && !t.locked && !t.ranges.some(([a, b]) => T.lt(a, e) && T.lt(s, b)));
    if (free) free.ranges.push([s, e]);
    else list.splice(insertAt('adjustment'), 0, { kind: 'adjustment', locked: false, ranges: [[s, e]] });
  }
  const from = list.findIndex((t) => t.graphics);
  let top = -1;
  list.forEach((t, i) => { if (t.kind === 'adjustment') top = i; });
  return top > from ? top : null;
}

// ---------- the template definition ----------
/** Parse the definition and check what the schema cannot: unique keys, no reserved names, catalogue ids that exist. */
function checkDef(raw: TemplateDef): TemplateDef {
  const r = TemplateDefSchema.safeParse(raw);
  if (!r.success) throw new TemplateError('invalid_args', `template definition ${String((raw as { id?: unknown })?.id)} is invalid: ${z.prettifyError(r.error)}`);
  const def = r.data;
  const bad = (what: string) => new TemplateError('invalid_args', `template ${def.id}: ${what}`);
  const keys = [...def.slots, ...def.texts, ...def.elements, ...def.sfx, ...def.adjust].map((x) => x.key);
  const seen = new Set<string>();
  for (const k of keys) {
    if (seen.has(k)) throw bad(`the key "${k}" is used twice`);
    if ((Object.values(TEMPLATE_RESERVED_BINDS) as string[]).includes(k) || k.includes('--')) throw bad(`the key "${k}" is reserved`);
    seen.add(k);
  }
  // items that make several clips bind them as key--1, key--2…: those names must stay within BIND_NAME's 32 characters
  const multi = [...def.texts.filter((x) => x.perSlot && x.perSlot !== 'none'), ...def.elements.filter((x) => x.perSlot && x.perSlot !== 'none'), ...def.sfx.filter((x) => x.at === 'boundaries'), ...def.adjust.filter((x) => typeof x.span === 'object' && 'tag' in x.span)];
  for (const x of multi) if (x.key.length > 28) throw bad(`the key "${x.key}" makes one clip per slot and must be at most 28 characters`);
  const slotKeys = new Set(def.slots.map((s) => s.key));
  const textKeys = new Set(def.texts.map((s) => s.key));
  for (const s of def.slots) {
    if (s.motion && !MOTION_IDS.has(s.motion.presetId)) throw bad(`slot ${s.key}: motion "${s.motion.presetId}" does not exist`);
    if (s.transitionIn && !TRANSITIONS.has(s.transitionIn.type)) throw bad(`slot ${s.key}: transition "${s.transitionIn.type}" does not exist`);
    // own templates only (the schema refuses these fields elsewhere): the shot's effects exist and can be added with add_effect, and a
    // transition colour is given only to a type that has that option
    for (const fx of s.effects ?? []) {
      if (!findEffect(fx.type)) throw bad(`slot ${s.key}: effect "${fx.type}" does not exist`);
      if (Object.hasOwn(OP_ONLY_EFFECTS, fx.type)) throw bad(`slot ${s.key}: effect "${fx.type}" is added only with its own operation`);
    }
    if (s.transitionIn?.color !== undefined && !(transitionDef(s.transitionIn.type)?.options ?? []).includes('color')) throw bad(`slot ${s.key}: the ${s.transitionIn.type} transition has no color option`);
  }
  for (const x of def.texts) {
    // fields in a title's own words (ADR-0022): pack fields and live fields only, with fallback words for when one has no value
    const counter = !!x.perSlot && x.perSlot !== 'none';
    for (const lang of ['he', 'en'] as const) for (const problem of titleTextProblems(x.default[lang], x.fallback?.[lang], { counter })) throw bad(`text ${x.key} (${lang}): ${problem}`);
    if (!findTextPreset(x.presetId)) throw bad(`text ${x.key}: text style "${x.presetId}" does not exist`);
    if (!slotKeys.has(x.at.slot)) throw bad(`text ${x.key} starts at slot "${x.at.slot}", which the template does not have`);
  }
  for (const x of def.elements) {
    const tokens = [...x.elementId.matchAll(ELEMENT_ID_TOKEN)].map((m) => m[1]!);
    if (tokens.length) {
      for (const k of tokens) {
        if (k === 'n' ? !x.perSlot || x.perSlot === 'none' : !(PACK_FIELD_KEYS as readonly string[]).includes(k)) throw bad(`element ${x.key}: "{${k}}" in its id is ${k === 'n' ? 'the per-slot counter, and the element is not per slot' : 'not a pack field'}`);
      }
      if (x.fallbackElementId === undefined || !ELEMENTS.has(x.fallbackElementId)) throw bad(`element ${x.key}: an id with a field needs a fallbackElementId that exists`);
    } else {
      if (!ELEMENTS.has(x.elementId)) throw bad(`element ${x.key}: "${x.elementId}" does not exist`);
      if (x.fallbackElementId !== undefined) throw bad(`element ${x.key}: fallbackElementId is only for an id with a field`);
    }
    if (x.motion && !MOTION_IDS.has(x.motion.presetId)) throw bad(`element ${x.key}: motion "${x.motion.presetId}" does not exist`);
    if (!slotKeys.has(x.at.slot)) throw bad(`element ${x.key} starts at slot "${x.at.slot}", which the template does not have`);
  }
  for (const x of def.sfx) {
    if (typeof x.at === 'object' && 'slot' in x.at && !slotKeys.has(x.at.slot)) throw bad(`sound ${x.key} names slot "${x.at.slot}", which the template does not have`);
    if (typeof x.at === 'object' && 'text' in x.at && !textKeys.has(x.at.text)) throw bad(`sound ${x.key} names text "${x.at.text}", which the template does not have`);
  }
  for (const x of def.adjust) {
    for (const fx of x.effects) if (!findEffect(fx.type)) throw bad(`look ${x.key}: effect "${fx.type}" does not exist`);
    if (typeof x.span === 'object' && 'slots' in x.span) for (const k of x.span.slots) if (!slotKeys.has(k)) throw bad(`look ${x.key} names slot "${k}", which the template does not have`);
  }
  return def;
}

/** A span with the tempo option applied: half = twice as long, double = half as long (a one-beat slot stays one beat). */
type Span = { beats: number } | { bars: number } | { seconds: RT };
function scaleSpan(span: SlotDef['span'], tempo: TemplateInput['tempo'], meter: number): Span {
  // an own template's span never reaches here: its branch splits before the spans are scaled (verifier C4; ownTemplatePlan.ts)
  if ('ticks' in span || 'frames' in span) throw new TemplateError('invalid_args', 'an own template\'s ticks or frames span reached scaleSpan (a bug: the own branch splits before it)');
  if ('seconds' in span) { const s = parseSeconds(span.seconds); return { seconds: tempo === 'half' ? twice(s) : tempo === 'double' ? halve(s) : s }; }
  if ('beats' in span) return { beats: tempo === 'half' ? span.beats * 2 : tempo === 'double' ? Math.max(1, Math.floor(span.beats / 2)) : span.beats };
  if (tempo === 'half') return { bars: span.bars * 2 };
  if (tempo === 'double') return span.bars >= 2 ? { bars: Math.floor(span.bars / 2) } : { beats: Math.max(1, Math.floor(meter / 2)) };
  return { bars: span.bars };
}
/** Length of a span in seconds on the template's own steady grid (for the gallery). */
const spanSeconds = (span: SlotDef['span'], bpm: number, rate?: { num: number; den: number }) => (
  'seconds' in span ? T.toSeconds(parseSeconds(span.seconds))
    : 'ticks' in span ? (span.ticks / TICKS_PER_BEAT) * (60 / bpm)
      : 'frames' in span ? (rate ? (span.frames * rate.den) / rate.num : 0)
        : ('beats' in span ? span.beats : span.bars * 4) * (60 / bpm));

/** The gallery entry of a built-in template (TemplateSummary). `seconds` is its full length on its own steady grid. */
export function summarizeTemplate(def: TemplateDef, env: { elementsAvailable: boolean }): TemplateSummary {
  const elements = def.elements.length > 0;
  // a shot's own effects (own templates, C4) count too: a GPU effect on a shot needs a graphics adapter like one on a look
  const gpu = def.adjust.some((a) => a.effects.some((e) => GPU_EFFECT_IDS.includes(e.type))) || def.slots.some((s) => !!s.transitionIn && GPU_TRANSITION_IDS.includes(s.transitionIn.type)) || def.slots.some((s) => (s.effects ?? []).some((e) => GPU_EFFECT_IDS.includes(e.type)));
  const available = !(elements && !env.elementsAvailable);
  const uses = def.texts.flatMap((t) => [t.default.he, t.default.en].map((text) => titleFieldUse(text, { counter: !!t.perSlot && t.perSlot !== 'none' })));
  return {
    id: def.id, version: def.version, name: def.name, hint: def.hint, genre: def.genre, designedFor: def.designedFor,
    slots: def.slots.map((s) => ({ key: s.key, role: s.role, accept: s.accept })),
    texts: def.texts.map((t) => ({ key: t.key, role: t.role, default: t.default, maxChars: t.maxChars })),
    seconds: Math.round(def.slots.reduce((n, s) => n + spanSeconds(s.span, def.own?.origin.bpm ?? def.tempo.fallbackBpm, def.own?.rate), 0) * 100) / 100,
    needs: { music: def.music.need, elements, gpu, model: null },
    available,
    unavailableReason: available ? null : 'this template places graphic elements, which this machine cannot draw: its ffmpeg has no SVG decoder (librsvg)',
    method: TEMPLATE_METHOD,
    pack: def.pack ?? null, fields: PACK_FIELD_KEYS.filter((k) => uses.some((u) => u.pack.includes(k)) || def.elements.some((e) => e.elementId.includes(`{${k}}`))), liveFields: uses.some((u) => u.live),
    builtinMusic: def.music.builtin !== undefined && findMusicStyle(def.music.builtin) ? def.music.builtin : null,
    // an own template (wave 8): what the gallery and the dialog draw the strip from (integers only; OwnSummaryInfo)
    ...(def.own ? { own: { madeFrom: def.own.madeFrom, axis: def.own.axis, bpm: def.own.origin.bpm, schematic: ownSchematic(def), keptWords: def.own.keptWords } } : {}),
  };
}

// ---------- planning ----------
interface Kept {
  key: string; def: SlotDef; index: number;
  /** exact grid times of the slot's start and end, and their snapped frames */
  start: RT; end: RT; startFrame: number; endFrame: number;
  beats?: { from: number; count: number; unit: 'beat' | 'bar' };
  assetId: string; sourceInFrame: number | null; handle: number; cropShare: number;
}
/** A music file placed at `at` on the timeline: its grid in TIMELINE time, exact (timeline beat = at + (b − sourceIn)). */
export interface PlacedMusic { asset: Asset; sourceIn: RT; grid: Grid; beatCount: number; bpm: number | null; bars: boolean; confidence: number | null; method: string; edited: boolean }
type Music = PlacedMusic;

const isPicture = (a: Asset) => !!a.video || (a.kind === 'image' && !!a.image);
const accepts = (accept: SlotDef['accept'], a: Asset) => accept === 'any' || (accept === 'video' ? !!a.video && a.kind !== 'image' : a.kind === 'image');
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** Default start: 0 on an empty main sequence, else the end of the last picture or title clip. Throws TemplateError (invalid_args). */
export function anchorOf(doc: ProjectDocument, at: RT | undefined): RT {
  const rate = doc.settings.frameRate;
  if (at) {
    if (T.isNegative(at)) throw new TemplateError('invalid_args', 'at must be 0 or later');
    if (!T.isFrameAligned(at, rate)) throw new TemplateError('invalid_args', `at must fall on a ${rate.num}/${rate.den} fps frame boundary`, `The nearest frame starts at ${JSON.stringify(T.snapToFrame(at, rate))}.`);
    return T.normalize(at);
  }
  let end: RT = T.ZERO;
  for (const t of doc.sequences[doc.mainSequenceId]?.tracks ?? []) if (t.kind === 'video' || t.kind === 'text') for (const c of t.clips) end = T.max(end, clipEnd(c));
  return end;
}

function musicOf(doc: ProjectDocument, def: TemplateDef, p: TemplateInput, at: RT, usesBars: boolean, builtin: boolean): Music | null {
  if (def.music.need === 'none' || p.musicAssetId === null) {
    // built-in music has its beats by construction, so it satisfies a template that cuts on beats. (The hint is unchanged: the
    // editor recognises it by its exact words, apps/web/src/editor/templateRefusals.ts.)
    if (def.music.need === 'beats' && !builtin) throw new TemplateError('invalid_args', `template ${def.id} cuts on the beats of music: choose a music file`, 'Pass musicAssetId: a sound file whose beats were measured.');
    return null;
  }
  return placedMusicGrid(doc, p.musicAssetId, at, def.music.startAt, usesBars);
}
/**
 * The grid of a music file placed at `at` (the body of musicOf without the template definition; the family film uses it too).
 * startAt 'first-downbeat': the music clip starts at its first bar start, else its first beat; 'zero': at the file's start.
 * Throws TemplateError: not_found (not in the project), invalid_args (not a sound-only file), needs_analysis (no beats, fewer
 * than two after the start, or no bar starts while `needBars`).
 * The beats are the file's own, or those of the nearest time-preserving source it is a copy of, on the file's own clock (lineage.ts
 * ownBeats: a cleaned-up copy of measured music carries a template like the music does). A copy made without a recorded time
 * mapping (reversed, stretched, generated) has none: needs_analysis, and measuring that copy itself is the next step, as for any
 * file whose beat was not measured.
 */
export function placedMusicGrid(doc: ProjectDocument, musicAssetId: string, at: RT, startAt: 'first-downbeat' | 'zero', needBars: boolean): PlacedMusic {
  const usesBars = needBars;
  const asset = Object.hasOwn(doc.assets, musicAssetId) ? doc.assets[musicAssetId] : undefined;
  if (!asset) throw new TemplateError('not_found', `music asset ${musicAssetId} is not in this project`);
  if (!asset.audio || asset.video || asset.kind === 'image') throw new TemplateError('invalid_args', `asset ${asset.id} is not a sound file`, 'Choose a sound-only file as the music.');
  const own = ownBeats(doc, asset.id), an = own?.analysis;
  const hint = 'Measure the beat of the music first (מדידת קצב, ללא בינה מלאכותית): POST /api/v1/projects/{id}/assets/{assetId}/analyze with {"kind":"beats"}, or analyze_asset kind=beats.';
  if (!own || !an || own.beats.length < 2) throw new TemplateError('needs_analysis', 'the music has no beat analysis yet', hint);
  if (usesBars && !own.downbeats.length) throw new TemplateError('needs_analysis', 'the beat analysis of this music has no bar starts, and this template counts in bars', 'Mark the bar starts with edit_analysis (downbeats), or measure the beat again.');
  const inFile = (b: RT) => !T.isNegative(b) && T.lt(b, asset.duration);
  const beats = [...own.beats].filter(inFile).sort(T.cmp);
  const downs = [...own.downbeats].filter(inFile).sort(T.cmp);
  const sourceIn = startAt === 'zero' ? T.ZERO : downs[0] ?? beats[0]!;
  const toTimeline = (list: RT[]) => list.filter((b) => !T.lt(b, sourceIn)).map((b) => T.add(at, T.sub(b, sourceIn))).filter((t, i, a) => i === 0 || !T.eq(a[i - 1]!, t));
  const tb = toTimeline(beats);
  if (tb.length < 2) throw new TemplateError('needs_analysis', 'fewer than two measured beats lie after the music\'s start', hint);
  return { asset, sourceIn, grid: listGrid(tb, downs.length ? toTimeline(downs) : null, an.meter ?? 4), beatCount: tb.length, bpm: an.bpm, bars: downs.length > 0, confidence: an.confidence, method: an.origin.method, edited: !!an.origin.edited };
}

/** Free over [start, end) at frames, on an unlocked, shown track. */
const freeOver = (t: Track, ranges: readonly (readonly [RT, RT])[]) => !t.locked && !t.hidden && ranges.every(([s, e]) => !t.clips.some((c) => T.lt(c.start, e) && T.lt(s, clipEnd(c))));

/**
 * What a transition at `start` on existing track `t` would play over: the clip there that ends exactly at `start`.
 * Returns the free source frames after it (Infinity for a still picture or a freeze frame), 0 when none can be used, or null when nothing ends there.
 */
function handleBefore(doc: ProjectDocument, t: Track | undefined, start: RT): number | null {
  const rate = doc.settings.frameRate;
  const prev: Clip | undefined = t?.clips.find((c) => T.eq(clipEnd(c), start));
  if (!prev) return null;
  if (prev.type !== 'media') return 0;
  if (isRamped(prev)) return 0; // set_transition refuses to follow a gradual speed change
  const asset = doc.assets[prev.assetId];
  if (!asset) return 0;
  const spare = spareAfter(prev, asset, rate); // null: a still image or a freeze frame never runs out (speed.ts, the one rule)
  return spare === null ? Infinity : Math.max(0, spare);
}

/**
 * The words of the pack fields from the plan's input: the six literal fields as given, and {night} (the Hanukkah candle)
 * worked out from `date` and `atLighting` (default true: filmed at that evening's lighting) when it is not given itself.
 */
function packFieldValues(input: PackFieldsInput | undefined): PackFieldValues {
  const out: Partial<Record<PackFieldKey, string>> = {};
  if (!input) return out;
  for (const k of PACK_FIELD_KEYS) { const v = Object.hasOwn(input, k) ? input[k] : undefined; if (v !== undefined) out[k] = v; }
  // a night that is no Hanukkah candle (9, «מחר») is no value: the title says its fallback words and the drawing shows no count
  if (out.night !== undefined && nightNumber(out.night) === null) delete out.night;
  if (out.night === undefined && input.date !== undefined) {
    const [y, m, day] = input.date.split('-').map(Number) as [number, number, number];
    const candle = candleNight({ y, m, d: day }, input.atLighting ?? true);
    if (candle !== null) out.night = String(candle);
  }
  return out;
}

/** Hanukkah candle words a caller may type for {night}: 1–8, the ordinals «ראשון»…«שמיני» and the letters א–ח (with or without geresh). */
const NIGHT_WORDS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'שמיני'], NIGHT_LETTERS = 'אבגדהוזח';
/** The candle (1–8) a {night} value names, or null. «נר שלישי» and «נר ג׳» name the third, as «נר 3» does. */
export function nightNumber(value: string): number | null {
  const v = value.trim().replace(/[׳']$/, '');
  if (/^[1-8]$/.test(v)) return Number(v);
  const w = NIGHT_WORDS.indexOf(v);
  if (w >= 0) return w + 1;
  return v.length === 1 && NIGHT_LETTERS.includes(v) ? NIGHT_LETTERS.indexOf(v) + 1 : null;
}

/**
 * Build the plan for a template from the current document. Pure; throws TemplateError when the template cannot apply. A plan
 * whose `blocking` list is not empty must not be applied (the server answers 409 template_blocked).
 */
export function planTemplate(doc: ProjectDocument, def: TemplateDef, input: unknown, ctx: TemplatePlanContext = {}): TemplatePlan {
  const d = checkDef(def);
  const parsed = TemplateInputSchema.safeParse(input ?? {});
  if (!parsed.success) throw new TemplateError('invalid_args', z.prettifyError(parsed.error));
  const p0 = parsed.data;
  if (d.elements.length && ctx.elementsAvailable === false) throw new TemplateError('needs_capability', `template ${d.id} places graphic elements, which this machine cannot draw: its ffmpeg has no SVG decoder (librsvg)`, 'Install an ffmpeg build with librsvg and restart the server, or choose a template without elements.');
  const rate = doc.settings.frameRate, fps = rate.num / rate.den, gap = flashGapFrames(fps);
  const seq = doc.sequences[doc.mainSequenceId];
  if (!seq) throw new TemplateError('not_found', 'the project has no main sequence');
  const at = anchorOf(doc, p0.at);
  const p: TemplateInput = { ...p0, at };
  const lang = p.lang;
  // items not made again: those edited by hand (kept as they are) and those deleted by hand (left out); see TemplatePlanContext
  const keptByHand = new Set(ctx.keepKeys ?? []), removedByHand = new Set((ctx.removedKeys ?? []).filter((k) => !keptByHand.has(k)));
  const keep = new Set([...keptByHand, ...removedByHand]);
  const warnings: TemplateWarning[] = [], blocking: TemplateWarning[] = [], steps: string[] = [], basis: string[] = [];
  const warn = (code: TemplateWarning['code'], message: string, details: Record<string, unknown> = {}) => warnings.push({ code, message, details });
  const notices: TemplateNotice[] = [];
  const notice = (code: TemplateNotice['code'], message: string, details: Record<string, unknown> = {}) => notices.push({ code, message, details });
  const nf = (t: RT) => T.nearestFrameIndex(t, rate);
  const ft = (f: number) => T.frameTime(f, rate);

  // ----- inputs -----
  for (const k of Object.keys(p.texts)) if (!d.texts.some((t) => t.key === k)) throw new TemplateError('invalid_args', `template ${d.id} has no text "${k}"`, `Its texts are: ${d.texts.map((t) => t.key).join(', ') || 'none'}.`);
  if (!p.media.length) throw new TemplateError('invalid_args', 'choose at least one picture or video', 'Pass media: asset ids of pictures or videos, in order.');
  const media = p.media.map((id) => {
    const a = Object.hasOwn(doc.assets, id) ? doc.assets[id] : undefined;
    if (!a) throw new TemplateError('not_found', `asset ${id} is not in this project`);
    if (!isPicture(a)) throw new TemplateError('invalid_args', `asset ${id} has no picture`, 'Choose pictures or videos for the slots.');
    return a;
  });
  const useCount = d.slotUse.mode === 'all' ? d.slots.length : Math.min(d.slots.length, Math.max(d.slotUse.min, media.length));
  // built-in music (ADR-0022): one source of music at a time; an unknown or rejected style is refused
  const wanted = p.builtinMusic ?? null;
  if (wanted && p.musicAssetId !== null) throw new TemplateError('invalid_args', 'choose a music file or built-in music, not both', 'Send musicAssetId: null together with builtinMusic, and builtinMusic: null together with musicAssetId (a regeneration merges new parameters into the run\'s own).');
  const style: MusicStyle | null = wanted ? findMusicStyle(wanted.styleId) ?? null : null;
  if (wanted && !style) throw new TemplateError('invalid_args', `there is no built-in music style "${wanted.styleId}"`, `The styles are: ${listMusicStyles().map((x) => x.id).join(', ') || 'none in this build'} (GET /api/v1/music).`);
  const builtin = style && d.music.need !== 'none' ? { style, seed: wanted!.seed } : null;
  const meterHint = d.music.need === 'none' || p.musicAssetId === null ? 4 : beatsFor(doc, p.musicAssetId)?.beats.meter ?? 4; // by the same lineage as the grid (placedMusicGrid)
  // own templates (wave 8): their slots are placed by ownTemplatePlan.ts BEFORE any span is scaled (verifier C4): a ticks or frames
  // span never reaches scaleSpan, and a built-in never reaches placeOwnSlots
  const spans = d.own ? [] : d.slots.slice(0, useCount).map((s) => scaleSpan(s.span, p.tempo, meterHint));
  const placed = musicOf(doc, d, p, at, spans.some((s) => 'bars' in s), !!builtin);
  if (p.musicAssetId !== null && d.music.need === 'none') basis.push('this template does not use music; the chosen music was not placed');
  if (style && !builtin) basis.push('this template does not use music; no built-in music was made');
  // without music an own beats-axis template keeps the original film's tempo (verifier C11): its measured bpm, else fallbackBpm
  // (capture stores there the median measured interval folded by octaves into 60–180 when the music had no bpm)
  const ownBpm = d.own ? d.own.origin.bpm ?? d.tempo.fallbackBpm : null;
  // with built-in music the grid is the style's own tempo from the anchor: the track's grid once it is placed there, without end
  const grid = placed?.grid ?? steadyGrid(at, builtin ? builtin.style.bpm : ownBpm ?? d.tempo.fallbackBpm);
  let ownPlace: OwnSlotPlacement | null = null;
  if (d.own) {
    const source: OwnGridSource = placed ? { kind: 'file', sourceIn: placed.sourceIn } : builtin ? { kind: 'builtin' } : { kind: 'none' };
    ownPlace = placeOwnSlots(d as OwnTemplateDef, { grid, at, tempo: p.tempo, rate, useCount, source });
    basis.push(...ownPlace.basis);
    if (d.own.axis === 'beats' && source.kind === 'none') {
      const folded = foldBpm(ownBpm!);
      basis.push(`no music: a steady grid at the tempo of the film it was saved from, ${ownBpm} beats a minute${d.own.origin.bpm === null ? ' (its music had no measured tempo: the median measured beat interval, folded by octaves into 60–180)' : folded !== ownBpm ? ` (counted as ${folded} beats a minute when folded by octaves into 60–180; the cuts keep their seconds)` : ''}`);
    }
  }
  // the music clip of an own template is entered later by the lead (C3); a built-in's music is placed as it always was
  const music = placed && ownPlace?.musicSourceIn ? { ...placed, sourceIn: ownPlace.musicSourceIn } : placed;

  // ----- slots on the grid -----
  const raw: { def: SlotDef; index: number; start: RT; end: RT; beats?: Kept['beats'] }[] = ownPlace ? [...ownPlace.raw] : [];
  let cursor = at;
  const dropped: string[] = ownPlace ? [...ownPlace.dropped] : [];
  if (!ownPlace) for (let i = 0; i < useCount; i++) {
    const s = d.slots[i]!, span = spans[i]!;
    let end: RT | null = 'beats' in span ? grid.beatAfter(cursor, span.beats) : 'bars' in span ? grid.barAfter(cursor, span.bars) : T.add(cursor, span.seconds);
    if (end && grid.last && T.lt(grid.last, end)) end = null;
    if (!end) { dropped.push(...d.slots.slice(i, useCount).map((x) => x.key)); break; }
    const beats = 'beats' in span ? { from: grid.beatIndex(cursor), count: span.beats, unit: 'beat' as const } : 'bars' in span ? { from: grid.barIndex(cursor), count: span.bars, unit: 'bar' as const } : undefined;
    raw.push({ def: s, index: i, start: cursor, end, ...(beats ? { beats } : {}) });
    cursor = end;
  }
  if (!raw.length) throw new TemplateError('nothing_to_do', 'the music ends before the first slot of this template does', 'Choose longer music, or start it earlier (at).');
  if (dropped.length) warn('slots_dropped', `${dropped.length} slot(s) would end after the music's last measured beat and were left out`, { slots: dropped, lastBeat: grid.last });
  // snapped once, then thinned: a cut less than `gap` frames after the previous cut is merged into the slot before it
  type Pre = Omit<Kept, 'assetId' | 'sourceInFrame' | 'handle' | 'cropShare'>;
  const pre: Pre[] = [];
  const alias = new Map<string, string>();
  const merged: string[] = [];
  const mergeInto = (into: Pre, r: { def: SlotDef; end: RT; beats?: Kept['beats'] }) => {
    into.end = r.end; into.endFrame = nf(r.end);
    into.beats = into.beats && r.beats && into.beats.unit === r.beats.unit && into.beats.count + r.beats.count <= 64 ? { ...into.beats, count: into.beats.count + r.beats.count } : undefined;
    if (!into.beats) delete into.beats;
    alias.set(r.def.key, into.key);
    for (const [k, v] of alias) if (v === r.def.key) alias.set(k, into.key);
    merged.push(r.def.key);
  };
  for (const r of raw) {
    const last = pre[pre.length - 1];
    const s = nf(r.start);
    if (last && s - last.startFrame < gap) { mergeInto(last, r); continue; }
    pre.push({ key: r.def.key, def: r.def, index: r.index, start: r.start, end: r.end, startFrame: s, endFrame: nf(r.end), ...(r.beats ? { beats: r.beats } : {}) });
  }
  if (pre.length > 1 && pre[pre.length - 1]!.endFrame - pre[pre.length - 1]!.startFrame < gap) { const lastOne = pre.pop()!; mergeInto(pre[pre.length - 1]!, lastOne); }
  if (merged.length) warn('cuts_merged', `${merged.length} cut(s) would come less than ${gap} frames after the one before; those slots were merged into the slot before them so there are at most three cuts a second (cuts between bright and dark pictures can trigger seizures)`, { slots: merged, gapFrames: gap });
  const slotIndex = new Map(pre.map((s, i) => [s.key, i]));
  for (const [k, v] of alias) slotIndex.set(k, slotIndex.get(v)!);
  const startFrame = pre[0]!.startFrame, endFrame = pre[pre.length - 1]!.endFrame;
  if (endFrame <= startFrame) throw new TemplateError('nothing_to_do', 'the slots of this template would be shorter than one frame here', 'Choose another tempo or other music.');
  // built-in music made to measure: whole bars that cover the pictures, counted from the EXACT end of the last slot (not its frame)
  const madePhase = builtin && !placed && ownPlace?.musicSourceIn ? ownPlace.musicSourceIn : null;
  let made: { style: MusicStyle; seed: number; bars: number; trackFrames: number; clipFrames: number; endFrames?: number } | null = null;
  if (builtin && wanted?.ending === 'exact') {
    // wave 7 musicfit (decisions §2.2): the track is made for exactly the pictures, its own ending included; nothing is cut or faded
    const frames = endFrame - startFrame;
    const lengthFrames = sampleFramesFor(T.add(T.sub(ft(endFrame), ft(startFrame)), madePhase ?? T.ZERO));
    let exact: { bars: number; endFrames: number };
    try { exact = exactLayoutFor(builtin.style.id, lengthFrames); } catch (e) {
      if (!(e instanceof RangeError)) throw e;
      const minSeconds = Math.ceil(((builtin.style.minBars - 1) * 240 + 120) / builtin.style.bpm * 10) / 10;
      throw lengthFrames > MUSIC_MAX_SECONDS * 48000
        ? new TemplateError('invalid_args', `built-in music with its own ending at the last picture would be ${Math.ceil(lengthFrames / 48000)} s long; a built-in track is at most ${MUSIC_MAX_SECONDS} s`, 'Use fewer or shorter slots (tempo: double), or choose a music file instead (musicAssetId).')
        : new TemplateError('invalid_args', `the pictures are too short for "${builtin.style.name.en}" with its own ending: it needs at least ${minSeconds} s`, 'Leave out ending (the track is then cut at the last picture and faded), choose another style, or add pictures.');
    }
    made = { ...builtin, bars: exact.bars, endFrames: exact.endFrames, trackFrames: frames, clipFrames: frames };
  } else if (builtin) {
    // an own template enters the made track at its phase within one beat (C3): the bars cover that much more, and the clip shows the
    // track from there (madePhase is null for every built-in template)
    const bars = barsForDuration(builtin.style.id, T.add(T.sub(pre[pre.length - 1]!.end, at), madePhase ?? T.ZERO));
    const length = T.rt(240 * bars, builtin.style.bpm);
    if (T.lt(T.rt(MUSIC_MAX_SECONDS, 1), length)) throw new TemplateError('invalid_args', `built-in music for this template would be ${Math.ceil(T.toSeconds(length))} s long (${bars} bars); a built-in track is at most ${MUSIC_MAX_SECONDS} s`, 'Use fewer or shorter slots (tempo: double), or choose a music file instead (musicAssetId).');
    const trackFrames = T.frameIndexAt(madePhase ? T.sub(length, madePhase) : length, rate); // the track (from the phase) floored to whole frames
    made = { ...builtin, bars, trackFrames, clipFrames: Math.min(trackFrames, endFrame - startFrame) };
  }

  // ----- media -----
  let order = media.map((a) => a.id);
  if (p.order === 'shuffle') { const r = mulberry(p.seed); for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j]!, order[i]!]; } }
  // transition frames wanted at each slot's start: from seconds, at most the slot itself and the schema's 150
  const wantTr = pre.map((s) => (s.def.transitionIn ? Math.min(150, s.endFrame - s.startFrame, Math.max(1, Math.round(s.def.transitionIn.seconds * fps))) : 0));
  const queue: string[] = [];
  const uses = new Map<string, number>();
  const mismatched: string[] = [];
  const W = doc.settings.width, H = doc.settings.height, cover = doc.settings.fit === 'cover';
  const kept: Kept[] = pre.map((s, i) => {
    while (queue.length < 3) queue.push(...order);
    let pick = queue.slice(0, 3).findIndex((id) => accepts(s.def.accept, doc.assets[id]!));
    if (pick < 0) { pick = 0; mismatched.push(s.key); }
    const assetId = queue.splice(pick, 1)[0]!;
    const a = doc.assets[assetId]!;
    const n = uses.get(assetId) ?? 0;
    uses.set(assetId, n + 1);
    const frames = s.endFrame - s.startFrame;
    let sourceInFrame: number | null = null, handle = Infinity;
    if (a.kind !== 'image') {
      const total = T.frameIndexAt(a.duration, rate);
      if (total < frames) {
        blocking.push({ code: 'slot_too_short', message: `"${a.name}" is ${(total / fps).toFixed(2)} s long; slot ${s.key} needs ${(frames / fps).toFixed(2)} s`, details: { slot: s.key, assetId, haveFrames: total, needFrames: frames } });
        sourceInFrame = 0; handle = 0;
      } else {
        const want = Math.min(total, frames + (wantTr[i + 1] ?? 0));
        const span = total - want;
        sourceInFrame = span > 0 ? (n * frames) % (span + 1) : 0;
        handle = total - sourceInFrame - frames;
      }
    }
    const pw = a.video?.width ?? a.image?.width ?? W, ph = a.video?.height ?? a.image?.height ?? H;
    const k = (cover ? Math.max : Math.min)(W / pw, H / ph);
    const shown = (pw * k * ph * k) / (W * H);
    const cropShare = Math.round((cover ? 1 - 1 / shown : 1 - shown) * 10000) / 10000;
    return { ...s, assetId, sourceInFrame, handle, cropShare: Math.max(0, cropShare) };
  });
  if (mismatched.length) basis.push(`slot(s) ${mismatched.join(', ')} ask for ${mismatched.map((k) => kept[slotIndex.get(k)!]!.def.accept).join('/')} media; none of the next three chosen fitted, so the next one was used`);
  const unused = order.filter((id) => !uses.has(id));
  if (unused.length) warn('media_unused', `${unused.length} of the chosen media did not fit into the ${kept.length} slot(s)`, { assetIds: unused });
  const reused = [...uses].filter(([, n]) => n > 1).map(([id]) => id);
  if (reused.length) warn('media_reused', `${reused.length} of the chosen media appear more than once (a video starts further in each time)`, { assetIds: reused });

  // ----- where the pictures go -----
  const emitted = kept.filter((s) => !keep.has(s.key));
  const ranges = (list: readonly { startFrame: number; endFrame: number }[]) => list.map((s) => [ft(s.startFrame), ft(s.endFrame)] as const);
  const pictureTrack = seq.tracks.find((t) => t.kind === 'video' && freeOver(t, ranges(emitted)));
  const ops: TemplateStep[] = [];
  const slots: PlannedSlot[] = [];
  const ref = (bind: string, out?: string) => (out ? { $ref: bind, out } : { $ref: bind });
  const pictureTrackArg = pictureTrack ? pictureTrack.id : ref(TEMPLATE_RESERVED_BINDS.pictures, 'trackId');
  if (emitted.length && !pictureTrack) ops.push({ op: 'add_track', args: { kind: 'video' }, bind: TEMPLATE_RESERVED_BINDS.pictures });
  const keepAudio = emitted.filter((s) => s.def.keepAudio).length;
  for (const s of emitted) {
    const a = doc.assets[s.assetId]!;
    ops.push({ op: 'add_clip', args: { assetId: s.assetId, trackId: pictureTrackArg, start: ft(s.startFrame), duration: ft(s.endFrame - s.startFrame), ...(s.sourceInFrame !== null && a.kind !== 'image' ? { sourceIn: ft(s.sourceInFrame) } : {}), withLinkedAudio: !!s.def.keepAudio }, bind: s.key });
    if (s.def.effects) ops.push(...ownSlotEffectSteps(s.def, ref(s.key))); // own templates only (a built-in slot has no effects)
    slots.push({ key: s.key, kind: 'picture', clipId: ref(s.key), accept: s.def.accept, ...(s.beats && s.beats.count <= 64 ? { beats: s.beats } : {}) });
  }
  const bpmText = music ? (music.bpm ? `${music.bpm.toFixed(1)} BPM` : 'unknown tempo') : `${made ? made.style.bpm : d.tempo.fallbackBpm} BPM`;
  if (emitted.length) steps.push(`Place ${emitted.length} picture slot(s) from ${secs(ft(startFrame))} to ${secs(ft(endFrame))} on ${pictureTrack ? `track ${pictureTrack.name}` : 'a new picture track'}, ${music ? `cut on the beats of "${music.asset.name}" (${bpmText})` : made ? `cut on the beats of the built-in music "${made.style.name.en}" (${bpmText}, known from its recipe)` : `cut on a steady ${bpmText} grid (no music)`}${p.tempo !== 'normal' ? `, ${p.tempo} tempo` : ''}, media ${p.order === 'shuffle' ? `shuffled (seed ${p.seed})` : 'in order'}${keepAudio ? `; ${keepAudio} keep their own sound` : '; their own sound is left out (the music carries the sound)'}`);

  // camera moves
  const motionFrames = (presetId: string, frames: number): { frames?: number } | null => {
    const preset = MOTION_PRESETS.find((m) => m.id === presetId)!;
    if (frames < 2) return null;
    if (preset.kind === 'move') return frames <= 600 ? { frames } : {};
    const f = Math.min(defaultMotionFrames(presetId, fps), frames, 600);
    const safe = shortestSafeLoopFrames(presetId, fps);
    if (safe !== null && f < safe) return null;
    return { frames: Math.max(1, f) };
  };
  let moved = 0;
  if (p.motion === 'full') for (const s of emitted) {
    if (!s.def.motion) continue;
    const presetId = mirrorForReading(s.def.motion.presetId, lang);
    const f = motionFrames(presetId, s.endFrame - s.startFrame);
    if (!f) continue;
    ops.push({ op: 'apply_motion_preset', args: { clipId: ref(s.key), presetId, ...f, ...(s.def.motion.amount !== undefined ? { amount: s.def.motion.amount } : {}) } });
    moved++;
  }
  if (moved) steps.push(`Give ${moved} picture(s) a camera move${lang === 'he' ? ' (left and right follow Hebrew reading direction)' : ''}`);
  else if (p.motion === 'none' && d.slots.some((s) => s.motion)) steps.push('No camera moves (reduced motion)');

  // transitions
  /** May a velocity ramp go on the transition into `s` (own templates; set_transition_options' own checks, on the planned clips)? */
  const velocityFits = (prev: Kept | null, s: Kept, frames: number, v: 2 | 3 | 4) => {
    if (!prev) return false; // the first slot's left side is not planned here
    const pa = doc.assets[prev.assetId]!, ca = doc.assets[s.assetId]!;
    if (pa.kind !== 'video' && ca.kind !== 'video') return false; // stills have no motion to speed up
    if ([prev, s].some((k) => (k.def.effects ?? []).some((e) => isTimeEffect(e.type)))) return false; // a time effect goes first: nothing left to remap
    const need = velocityNeeds(frames, v);
    return prev.handle >= need.outFrames && (ca.kind === 'image' || (s.sourceInFrame ?? 0) >= need.headFrames);
  };
  let transitions = 0;
  for (const [i, s] of kept.entries()) {
    if (!s.def.transitionIn || keep.has(s.key)) continue;
    const want = wantTr[i]!;
    const prevPlanned = i > 0 && !keep.has(kept[i - 1]!.key) ? kept[i - 1]! : null;
    const handle = prevPlanned ? prevPlanned.handle : handleBefore(doc, pictureTrack, ft(s.startFrame)) ?? Infinity;
    const frames = Math.min(want, handle);
    const type = s.def.transitionIn.dir === 'reading' ? mirrorForReading(s.def.transitionIn.type, lang) : s.def.transitionIn.type;
    if (frames < Math.max(1, Math.round(s.def.transitionIn.seconds * fps))) warn('transition_shortened', frames < 1 ? `the ${type} into slot ${s.key} was left out: the picture before it has no unused frames after its end` : `the ${type} into slot ${s.key} was shortened to ${frames} frame(s)`, { slot: s.key, type, frames: Math.max(0, frames), wantedFrames: Math.round(s.def.transitionIn.seconds * fps) });
    if (frames < 1) continue;
    ops.push({ op: 'set_transition', args: { clipId: ref(s.key), type, frames } });
    transitions++;
    // own templates only: the transition's options, each kept where set_transition_options would take it (never the seed)
    const tr = s.def.transitionIn;
    if (tr.sync !== undefined || tr.velocity !== undefined || tr.color !== undefined) {
      const left: string[] = [];
      const sync = tr.sync !== undefined && frames >= 3 ? tr.sync : undefined;
      if (tr.sync !== undefined && sync === undefined) left.push('its beat lock (it needs at least 3 frames)');
      const color = tr.color !== undefined && (transitionDef(type)?.options ?? []).includes('color') ? tr.color : undefined;
      const velocity = tr.velocity !== undefined && velocityFits(prevPlanned, s, frames, tr.velocity) ? tr.velocity : undefined;
      if (tr.velocity !== undefined && velocity === undefined) left.push(`its velocity ×${tr.velocity} (the pictures on either side have no motion to remap, or not enough source around the cut)`);
      const step = ownTransitionOptionsStep({ ...(sync ? { sync } : {}), ...(velocity ? { velocity } : {}), ...(color ? { color } : {}) }, ref(s.key));
      if (step) ops.push(step);
      if (left.length) basis.push(`the ${type} into slot ${s.key} was made without ${left.join(' and ')}`);
    }
  }
  if (transitions) steps.push(`Add ${transitions} transition(s) between the pictures${lang === 'he' && d.slots.some((s) => s.transitionIn?.dir === 'reading') ? ' (directions follow Hebrew reading)' : ''}`);

  // ----- timing of the other items -----
  const lastKept = kept.length - 1;
  const clamped: string[] = [];
  const slotAt = (key: string) => { const i = slotIndex.get(key); if (i !== undefined) return i; if (!clamped.includes(key)) clamped.push(key); return lastKept; };
  /** Start of slot i plus n grid beats; the slot's own start when that would leave nothing of the item before `end`. */
  const beatOffset = (i: number, n: number | undefined, end: number) => { if (!n) return kept[i]!.startFrame; const b = grid.beatAfter(kept[i]!.start, n); const f = b ? nf(b) : kept[i]!.startFrame; return f < end ? f : kept[i]!.startFrame; };
  /** One range per copy: the item's own range, or one per used slot from its slot onwards (count-down / count-up). */
  const copiesOf = (at: Timing, perSlot: 'none' | 'count-down' | 'count-up' | undefined) => {
    const i0 = slotAt(at.slot);
    if (!perSlot || perSlot === 'none') {
      const e = kept[Math.min(lastKept, i0 + (at.spanSlots ?? 1) - 1)]!.endFrame, s = beatOffset(i0, at.offsetBeats, e);
      return e > s ? [{ suffix: '', n: 0, start: s, end: e }] : [];
    }
    const count = kept.length - i0;
    return kept.slice(i0).map((k, j) => ({ suffix: `--${j + 1}`, n: perSlot === 'count-down' ? count - j : j + 1, start: beatOffset(i0 + j, at.offsetBeats, k.endFrame), end: k.endFrame })).filter((c) => c.end > c.start);
  };
  /** An own item with `on` (wave 8): its own exact range, each end snapped once and clamped to the used slots; [] = dropped (items_dropped). */
  const itemsDropped: string[] = [];
  const onCopies = (key: string) => {
    const r = ownPlace?.items.get(key);
    const s = r ? Math.max(startFrame, nf(r[0])) : 0, e = r ? Math.min(endFrame, nf(r[1])) : 0;
    if (e > s) return [{ suffix: '', n: 0, start: s, end: e }];
    itemsDropped.push(key);
    return [];
  };

  // elements, on a picture track above the pictures
  const assetsNeeded: TemplatePlan['assetsNeeded'] = [];
  const assetKey = (kind: 'sfx' | 'element', id: string, color?: string, color2?: string) => {
    const found = assetsNeeded.find((x) => x.kind === kind && x.id === id && x.color === color && x.color2 === color2);
    if (found) return found.key;
    const key = `${kind === 'sfx' ? 'sfx' : 'el'}-${assetsNeeded.filter((x) => x.kind === kind).length + 1}`;
    assetsNeeded.push({ key, kind, id, ...(color ? { color } : {}), ...(color2 ? { color2 } : {}) });
    return key;
  };
  const fieldValues = packFieldValues(p.fields);
  /** The element a copy draws: its id with the counter and the pack fields written in, or its fallback (ElementDefSchema). */
  const elementOf = (e: TemplateDef['elements'][number], n: number): { id: string; missing: string[] } => {
    if (!e.elementId.includes('{')) return { id: e.elementId, missing: [] };
    const night = fieldValues.night !== undefined ? nightNumber(fieldValues.night) : null;
    const filled = fillFields(e.elementId.replaceAll('{n}', String(n)), { ...fieldValues, ...(night !== null ? { night: String(night) } : {}) });
    return !filled.missing.length && ELEMENTS.has(filled.text) ? { id: filled.text, missing: [] } : { id: e.fallbackElementId!, missing: filled.missing.length ? filled.missing : [...e.elementId.matchAll(ELEMENT_ID_TOKEN)].map((m) => m[1]!).filter((k) => k !== 'n') };
  };
  const toldElement = new Set<string>();
  const allElementCopies = d.elements.flatMap((e) => copiesOf(e.at, e.perSlot).map((c) => {
    const drawn = elementOf(e, c.n);
    if (drawn.missing.length && !toldElement.has(e.key)) {
      toldElement.add(e.key);
      notice('field_missing', `element ${e.key} shows ${drawn.missing.map((k) => `{${k}}`).join(', ')}, which has no usable value; ${drawn.id} is drawn instead`, { key: e.key, fields: drawn.missing, elementId: drawn.id });
    }
    return { e, ...c, id: drawn.id, bind: `${e.key}${c.suffix}` };
  })).filter((c) => !keep.has(c.bind));
  // all copies go on one track: where two would share a range (an element of an unused slot is moved to the last used one, a
  // merged slot's element to the slot it was merged into), the earlier one is left out, so apply never meets an overlap
  const overlapped = allElementCopies.filter((c, i) => allElementCopies.slice(i + 1).some((o) => o.start < c.end && c.start < o.end));
  const elementCopies = allElementCopies.filter((c) => !overlapped.includes(c));
  if (overlapped.length) {
    notice('element_dropped', `${overlapped.length} graphic element(s) would lie on the same track range as a later one of this template and were left out`, { keys: overlapped.map((c) => c.bind) });
    basis.push(`graphic element(s) ${overlapped.map((c) => c.bind).join(', ')} would share a track range with a later element (fewer slots are used than the template has, or cuts were merged) and were left out`);
  }
  // A look of the template colours the pictures, never its graphics (ADR-0022): when it has looks, its elements go on a track of
  // their own, which is moved above every adjustment track once the looks are placed (below).
  const looksPlanned = d.adjust.length > 0;
  let elTrackArg: string | { $ref: string; out?: string } | null = null;
  let elTrackNew = false;
  if (elementCopies.length) {
    const below = pictureTrack ? seq.tracks.indexOf(pictureTrack) : seq.tracks.length;
    const elTrack = pictureTrack && !looksPlanned ? seq.tracks.find((t, i) => i > below && t.kind === 'video' && freeOver(t, ranges(elementCopies.map((c) => ({ startFrame: c.start, endFrame: c.end }))))) : undefined;
    if (!elTrack) ops.push({ op: 'add_track', args: { kind: 'video' }, bind: TEMPLATE_RESERVED_BINDS.elements });
    const trackArg = elTrack ? elTrack.id : ref(TEMPLATE_RESERVED_BINDS.elements, 'trackId');
    elTrackArg = trackArg; elTrackNew = !elTrack;
    for (const c of elementCopies) {
      ops.push({ op: 'add_clip', args: { assetId: { $asset: assetKey('element', c.id, c.e.color, c.e.color2) }, trackId: trackArg, start: ft(c.start), duration: ft(c.end - c.start), withLinkedAudio: false }, bind: c.bind });
      ops.push({ op: 'set_clip_transform', args: { clipId: ref(c.bind), transform: { x: c.e.place.x, y: c.e.place.y, ...(c.e.place.scale !== undefined ? { scale: c.e.place.scale } : {}) } } });
      if (c.e.motion && p.motion === 'full') {
        const presetId = mirrorForReading(c.e.motion.presetId, lang);
        const f = motionFrames(presetId, c.end - c.start);
        if (f) ops.push({ op: 'apply_motion_preset', args: { clipId: ref(c.bind), presetId, ...f } });
      }
      slots.push({ key: c.bind, kind: 'element', clipId: ref(c.bind) });
    }
    steps.push(`Add ${elementCopies.length} graphic element(s) (${[...new Set(elementCopies.map((c) => c.id))].join(', ')}) on ${elTrack ? `track ${elTrack.name}` : 'a new picture track'} above the pictures`);
  }

  // adjustment looks
  let looks = 0;
  const lookRanges: [number, number][] = [];
  for (const a of d.adjust) {
    const runs: { start: number; end: number }[] = [];
    if (a.on) runs.push(...onCopies(a.key));
    else if (a.span === 'all') runs.push({ start: startFrame, end: endFrame });
    else if ('slots' in a.span) { const idx = a.span.slots.map(slotAt); runs.push({ start: kept[Math.min(...idx)]!.startFrame, end: kept[Math.max(...idx)]!.endFrame }); }
    else {
      const tag = a.span.tag;
      for (const s of kept) {
        if (s.def.tag !== tag) continue;
        const last = runs[runs.length - 1];
        if (last && last.end === s.startFrame) last.end = s.endFrame; else runs.push({ start: s.startFrame, end: s.endFrame });
      }
      if (!runs.length) basis.push(`look ${a.key}: no used slot carries the tag "${tag}", so it was not added`);
    }
    const multi = typeof a.span === 'object' && 'tag' in a.span;
    for (const [j, r] of runs.entries()) {
      const bind = multi ? `${a.key}--${j + 1}` : a.key;
      if (keep.has(bind) || r.end <= r.start) continue;
      ops.push({ op: 'add_adjustment', args: { span: { start: ft(r.start), duration: ft(r.end - r.start) }, effects: a.effects.map((e) => ({ type: e.type, ...(e.params ? { params: e.params } : {}) })) }, bind });
      lookRanges.push([r.start, r.end]);
      const len = r.end - r.start;
      const fade = a.fadeSeconds ? Math.min(Math.round(a.fadeSeconds * fps), Math.floor(len / 2)) : 0;
      if (fade >= 1) {
        const keys: [number, number][] = [[0, 0], [fade, 1], ...(len - fade > fade ? [[len - fade, 1] as [number, number]] : []), [len, 0]];
        for (const [f, v] of keys) ops.push({ op: 'set_keyframe', args: { clipId: ref(bind), property: 'opacity', time: ft(f), value: v } });
      }
      slots.push({ key: bind, kind: 'look', clipId: ref(bind) });
      looks++;
    }
  }
  if (looks) steps.push(`Add ${looks} adjustment look(s) over the pictures (${[...new Set(d.adjust.flatMap((a) => a.effects.map((e) => e.type)))].join(', ')}); titles${elTrackArg ? ' and graphic elements' : ''} stay clean`);
  // the graphic elements' own track goes above every adjustment track: a look colours (or blurs) the pictures, never the graphics
  if (looks && elTrackArg !== null && elTrackNew) {
    const toIndex = graphicsTrackIndex(seq.tracks, { newPictureTrack: emitted.length > 0 && !pictureTrack, lookRanges: lookRanges.map(([a, b]) => [ft(a), ft(b)] as const) });
    if (toIndex !== null) {
      ops.push({ op: 'move_track', args: { trackId: elTrackArg, toIndex } });
      steps.push('Move the graphic elements\' track above the looks, so that a look colours the pictures and never the graphics (titles stay above both)');
    }
  }

  // titles
  const textStart = new Map<string, number>();
  let titles = 0, liveTitles = 0;
  for (const t of d.texts) {
    const given = Object.hasOwn(p.texts, t.key) ? p.texts[t.key] : undefined;
    if (given !== undefined && given.length > t.maxChars) warn('text_too_long', `the text for ${t.key} has ${given.length} characters; this template is designed for at most ${t.maxChars}`, { key: t.key, length: given.length, maxChars: t.maxChars });
    const counter = !!t.perSlot && t.perSlot !== 'none';
    const told = new Set<TemplateNotice['code']>();
    for (const c of t.on ? onCopies(t.key) : copiesOf(t.at, t.perSlot)) {
      const bind = `${t.key}${c.suffix}`;
      if (!textStart.has(t.key)) textStart.set(t.key, c.start);
      if (keep.has(bind)) continue;
      // Words the caller typed are literal. The template's own words may hold fields (ADR-0022): pack fields are written in,
      // live fields stay and the title is made with them on; without a value or a capture date the fallback words are used.
      const dated = kept.filter((k) => k.startFrame < c.end && c.start < k.endFrame).every((k) => captureOf(doc, k.assetId) !== null);
      const own = given === undefined ? resolveTitleText(t.default[lang], t.fallback?.[lang], fieldValues, dated, { counter, ...(c.suffix ? { n: c.n } : {}) }) : null;
      if (own?.usedFallback && own.missing.length && !told.has('field_missing')) { told.add('field_missing'); notice('field_missing', `title ${t.key} has no value for ${own.missing.map((k) => `{${k}}`).join(', ')}; its fallback words were used`, { key: t.key, fields: own.missing }); }
      else if (own?.usedFallback && own.noDate && !told.has('field_no_date')) { told.add('field_no_date'); notice('field_no_date', `title ${t.key} shows the capture date of the picture under it, and a picture under it has no capture date; its fallback words were used`, { key: t.key }); }
      // the counter of the template's own words was written in before the field values (resolveTitleText); the caller's typed words get it here
      const text = given === undefined ? own!.text : c.suffix ? given.replaceAll('{n}', String(c.n)) : given;
      ops.push({ op: 'add_text', args: { text, start: ft(c.start), duration: ft(c.end - c.start), transform: { x: t.place.x, y: t.place.y } }, bind });
      ops.push({ op: 'apply_text_preset', args: { clipId: ref(bind), presetId: t.presetId } });
      const ownStyle = ownTitleStyleStep(t, ref(bind)); // own templates only: the title's whole kept style after the preset (C7)
      if (ownStyle) ops.push(ownStyle);
      if (t.place.sizeFrac !== undefined) ops.push({ op: 'update_text', args: { clipId: ref(bind), style: { sizeFrac: t.place.sizeFrac } } });
      if (t.anim && p.motion === 'full') {
        const total = c.end - c.start;
        let inF = t.anim.in ? Math.min(600, Math.max(1, Math.round(t.anim.inSeconds * fps)), total) : 0;
        let outF = t.anim.out ? Math.min(600, Math.max(1, Math.round(t.anim.outSeconds * fps)), total - inF) : 0;
        const inOn = !!t.anim.in && inF >= 1, outOn = !!t.anim.out && outF >= 1;
        if (!inOn) inF = 0;
        if (!outOn) outF = 0;
        if (inOn || outOn || t.anim.loop) ops.push({ op: 'set_text_animation', args: { clipId: ref(bind), animation: { by: t.anim.by, in: inOn ? t.anim.in : null, out: outOn ? t.anim.out : null, loop: t.anim.loop, inFrames: Math.max(1, inF), outFrames: Math.max(1, outF) } } });
      }
      if (own?.fields) { ops.push({ op: 'set_text_fields', args: { clipId: ref(bind), enabled: true } }); liveTitles++; }
      slots.push({ key: bind, kind: 'text', clipId: ref(bind) });
      titles++;
    }
  }
  if (titles) steps.push(`Add ${titles} title(s) in ${lang === 'he' ? 'Hebrew' : 'English'}${p.motion === 'full' ? ', animated' : ' without animation (reduced motion)'}${liveTitles ? `; ${liveTitles} show the capture date of the picture under them (live fields)` : ''}`);

  // sound effects
  let sounds = 0;
  for (const s of d.sfx) {
    let at2: number[];
    if (s.at === 'boundaries') at2 = kept.slice(1).filter((_, i) => i % (s.everyN ?? 1) === 0).map((k) => k.startFrame);
    else if (s.at === 'first') at2 = [startFrame];
    else if (s.at === 'last') at2 = [kept[lastKept]!.startFrame];
    else if ('slot' in s.at) at2 = [kept[slotAt(s.at.slot)]!.startFrame];
    else { const f = textStart.get(s.at.text); at2 = f === undefined ? [] : [f]; }
    const multi = s.at === 'boundaries';
    for (const [j, f] of at2.entries()) {
      const bind = multi ? `${s.key}--${j + 1}` : s.key;
      if (keep.has(bind)) continue;
      ops.push({ op: 'add_clip', args: { assetId: { $asset: assetKey('sfx', s.sfxId) }, start: ft(f), withLinkedAudio: false }, bind });
      if (s.gain !== undefined && s.gain !== 1) ops.push({ op: 'set_clip_gain', args: { clipId: ref(bind), gain: s.gain } });
      slots.push({ key: bind, kind: 'sound', clipId: ref(bind) });
      sounds++;
    }
  }
  if (sounds) steps.push(`Add ${sounds} sound effect(s) (${[...new Set(d.sfx.map((s) => s.sfxId))].join(', ')})`);

  // music
  if (music && !keep.has(TEMPLATE_RESERVED_BINDS.music)) {
    ops.push({ op: 'add_clip', args: { assetId: music.asset.id, start: at, sourceIn: music.sourceIn, withLinkedAudio: false }, bind: TEMPLATE_RESERVED_BINDS.music });
    // wave 7 musicfit (decisions §2.4): a shortened song ends with its own end or exactly at the last picture, never on an earlier beat
    const exactEnd = music.asset.provenance.fitted ? musicEndingFor(rate, music.asset, at, music.sourceIn, ft(endFrame)) : null;
    if (exactEnd) {
      ops[ops.length - 1] = { op: 'add_clip', args: { assetId: music.asset.id, start: at, sourceIn: music.sourceIn, duration: exactEnd.duration, withLinkedAudio: false }, bind: TEMPLATE_RESERVED_BINDS.music };
      if (exactEnd.cut) ops.push({ op: 'set_clip_fades', args: { clipId: ref(TEMPLATE_RESERVED_BINDS.music), fadeOut: exactEnd.fadeOut } });
    } else ops.push({ op: 'fit_music', args: { clipId: ref(TEMPLATE_RESERVED_BINDS.music), to: ft(endFrame) } });
    slots.push({ key: TEMPLATE_RESERVED_BINDS.music, kind: 'music', clipId: ref(TEMPLATE_RESERVED_BINDS.music) });
    steps.push(`Place the music "${music.asset.name}" from ${secs(at)} (its first ${music.bars && d.music.startAt === 'first-downbeat' ? 'bar start' : d.music.startAt === 'zero' ? 'moment' : 'beat'} at ${secs(music.sourceIn)} in the file) and end it on a beat at the end of the pictures`);
  }

  // built-in music, made to measure (ADR-0022): the server makes the track; it is placed from its start for exactly as long as the pictures
  if (made && !keep.has(TEMPLATE_RESERVED_BINDS.music)) {
    assetsNeeded.push({ key: BUILTIN_MUSIC_ASSET_KEY, kind: 'music', id: made.style.id, bars: made.bars, seed: made.seed, ...(made.endFrames !== undefined ? { endFrames: made.endFrames } : {}) });
    ops.push({ op: 'add_clip', args: { assetId: { $asset: BUILTIN_MUSIC_ASSET_KEY }, start: at, ...(madePhase ? { sourceIn: madePhase } : {}), duration: ft(made.clipFrames), withLinkedAudio: false }, bind: TEMPLATE_RESERVED_BINDS.music });
    const cut = made.trackFrames - made.clipFrames;
    const fade = cut > 0 ? Math.min(Math.round(fps), Math.floor(made.clipFrames / 2)) : 0;
    if (fade >= 1) ops.push({ op: 'set_clip_fades', args: { clipId: ref(TEMPLATE_RESERVED_BINDS.music), fadeOut: ft(fade) } });
    if (cut > 0) notice('builtin_music_faded', `the built-in music is ${made.bars} bars long, ${cut} frame(s) more than the pictures; it is cut at the last picture and fades out there instead of ending on its own last bar`, { bars: made.bars, trackFrames: made.trackFrames, clipFrames: made.clipFrames, fadeFrames: fade });
    slots.push({ key: TEMPLATE_RESERVED_BINDS.music, kind: 'music', clipId: ref(TEMPLATE_RESERVED_BINDS.music) });
    if (made.endFrames !== undefined) {
      const endSec = Math.round((made.endFrames / 48000) * 100) / 100;
      steps.push(`Make built-in music "${made.style.name.en}" (${made.style.id}, seed ${made.seed}) for exactly the length of the pictures: ${made.bars - 1} whole bars at ${made.style.bpm} BPM and its own ending of ${endSec} s, placed from ${secs(at)}; it ends with the last picture and is not faded (composed again for this length: not the same notes as another length)`);
    } else steps.push(`Make built-in music "${made.style.name.en}" (${made.style.id}, seed ${made.seed}): ${made.bars} bars at ${made.style.bpm} BPM, placed from ${secs(at)} for the length of the pictures${cut > 0 ? ', cut at the last picture with a fade-out' : '; its ending lands with the last picture'}`);
  }

  // ----- what the plan rests on -----
  if (itemsDropped.length) warn('items_dropped', `${itemsDropped.length} title(s) or look(s) saved from the film lay on slots that were left out or outside the slots used here, and were left out`, { keys: itemsDropped });
  if (clamped.length) basis.push(`item(s) placed at slot(s) ${clamped.join(', ')}, which are not used with this much media, were placed on the last used slot`);
  if (keptByHand.size) warn('kept_by_hand', `${keptByHand.size} item(s) edited by hand since the last run were kept as they are and not made again`, { keys: [...keptByHand].sort() });
  if (removedByHand.size) notice('removed_by_hand', `${removedByHand.size} item(s) deleted by hand since the last run were left out and not made again; regenerate with restoreRemoved to make them again`, { keys: [...removedByHand].sort() });
  // items that had only been moved in time (ctx.movedKeys): the ones this plan makes again are said, by key
  const movedBack = [...new Set(ctx.movedKeys ?? [])].filter((k) => slots.some((s) => s.key === k)).sort();
  if (movedBack.length) notice('moved_back', `${movedBack.length} item(s) that were only moved in time since the last run (nothing else about them was changed) were made again on the place the template gives them`, { keys: movedBack });
  const shape = H > W * 1.1 ? 'tall' : W > H * 1.1 ? 'wide' : 'square';
  if (shape !== d.designedFor) warn('designed_for_other_shape', `this template is designed for a ${d.designedFor} frame; this project is ${shape} (${W}×${H})`, { designedFor: d.designedFor, project: shape, width: W, height: H });
  basis.unshift(
    music ? `${music.beatCount} measured beats of "${music.asset.name}" (${bpmText}, confidence ${music.confidence ?? 'n/a'}${music.edited ? ', corrected by hand' : ''}${music.bars ? ', with bar starts' : ''}); method: ${music.method}`
      : made ? `built-in music "${made.style.name.en}" (${made.style.id}): ${made.style.bpm} beats a minute, four beats to a bar; its beats and bars are known from its recipe, nothing was measured`
      : `no music: a steady grid of ${d.tempo.fallbackBpm} beats a minute from the template, four beats to a bar`,
    `${media.length} chosen picture(s) or video(s), ${kept.length} slot(s) used of ${d.slots.length}; ${rate.num}/${rate.den} frames a second; cuts at least ${gap} frames apart`,
  );
  if (ops.length === 0 && removedByHand.size) throw new TemplateError('nothing_to_do', 'every item of this template was edited or deleted by hand since the last run; there is nothing to make again', 'Regenerate with restoreRemoved: true to make the deleted items again.');
  if (ops.length === 0) throw new TemplateError('nothing_to_do', 'every item of this template was edited by hand since the last run; there is nothing to make again');
  if (ops.length > MAX_TEMPLATE_OPS) throw new TemplateError('invalid_args', `this plan would need ${ops.length} operations; at most ${MAX_TEMPLATE_OPS} fit in one step`, 'Use fewer media or a shorter template.');
  if (slots.length > 400) throw new TemplateError('invalid_args', `this plan would record ${slots.length} slots; a run holds at most 400`);

  const alternatives: TemplatePlan['alternatives'] = [
    ...(['normal', 'half', 'double'] as const).filter((t) => t !== p.tempo).map((t) => ({ label: t === 'half' ? 'Half tempo: slots twice as long' : t === 'double' ? 'Double tempo: slots half as long' : 'Normal tempo', params: { tempo: t } })),
    p.order === 'shuffle' ? { label: 'Media in the order chosen', params: { order: 'sequence' as const } } : { label: 'Shuffle the media', params: { order: 'shuffle' as const, seed: p.seed + 1 } },
    p.motion === 'full' ? { label: 'No camera moves or animated titles (reduced motion)', params: { motion: 'none' as const } } : { label: 'With camera moves and animated titles', params: { motion: 'full' as const } },
    // the explicit choice to bring back what was deleted by hand (never taken on its own)
    ...(removedByHand.size ? [{ label: `Restore the ${removedByHand.size} item(s) deleted by hand`, params: {}, restoreRemoved: true as const }] : []),
  ];
  const predicted: PredictedSlot[] = kept.map((s) => ({ key: s.key, startFrame: s.startFrame, frames: s.endFrame - s.startFrame, assetId: s.assetId, sourceInFrame: s.sourceInFrame, cropShare: s.cropShare }));
  const clip = (s: string) => (s.length > 400 ? `${s.slice(0, 399)}…` : s);
  return {
    templateId: d.id, version: d.version, params: p,
    steps: steps.slice(0, MAX_STEPS).map(clip), basis: basis.slice(0, MAX_STEPS).map(clip), warnings, notices, blocking, alternatives, assetsNeeded, ops, slots,
    predicted: { startFrame, endFrame, boundaries: [startFrame, ...kept.map((s) => s.endFrame)], gapFrames: gap, slots: predicted },
  };
}
