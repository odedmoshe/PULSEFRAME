/**
 * Exact decimal text and BigInt rounding of «ייבוא ציר זמן» (wave 8 interchange, verify C4). BUILDER W1 owns this file. The five
 * lead-frozen signatures (parseIxDecimal, ixRate, snapToGrid, ixDepthOk, jsonWithSource) keep their shape; the helpers after them
 * (exact fractions, the note bag, exact RationalTime conversion) are shared by the reader, the writer and the planner.
 *
 * - parseIxDecimal: sign, digits, optional fraction, optional exponent (|e| ≤ IX_LIMITS.maxExponent), at most IX_LIMITS.maxDecimalDigits
 *   digits, JSON number grammar only; `"24.0"` and `"100.0"` come back as integers (den 1, C4b: trailing zeros of the fraction are
 *   removed); anything else (Infinity, NaN, hex, spaces, "1e400") → null. num/den in BigInt, den a power of ten.
 * - ixRate: plan §4 (integer; |s − k·1000/1001| < 1e-6 for k ∈ {24,30,48,60,120} → NTSC exactly; the short forms 23.976 / 29.97 / 47.952 /
 *   59.94 / 119.88 → NTSC with `rateShort`; else the decimal as a reduced rational with safe terms, else null). BigInt comparisons only.
 * - snapToGrid: BigInt round half up (floor(x + 1/2), as T.nearestFrameIndex for times ≥ 0).
 * - ixDepthOk: a string-aware scanner (C12); jsonWithSource keeps each number's source text through the reviver's optional third
 *   parameter (C4f). No double is used in arithmetic anywhere in this folder's reading path.
 */
import * as T from '@pulseframe/time';
import type { Rate } from '@pulseframe/time';
import { IX_LIMITS, IX_NOTE_LEVELS, InterchangeError, type IxNote, type IxNoteCode } from './contract.ts';

/** An exact decimal: num / den, den = 10^k (k ≥ 0), never reduced through RationalTime. */
export interface IxDecimal { num: bigint; den: bigint }
/** A number of an OTIO file as read: its source text kept (C4). */
export interface IxNumber { readonly ixNumber: string }

const JSON_NUMBER = /^(-?)(0|[1-9]\d*)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/;
const pow10 = (k: number): bigint => 10n ** BigInt(k);

export function parseIxDecimal(text: string): IxDecimal | null {
  if (typeof text !== 'string') return null;
  const m = JSON_NUMBER.exec(text);
  if (!m) return null;
  const [, sign, int, frac = '', expText] = m;
  if (int!.length + frac.length > IX_LIMITS.maxDecimalDigits) return null;
  const e = expText === undefined ? 0 : Number(expText);
  if (!Number.isSafeInteger(e) || Math.abs(e) > IX_LIMITS.maxExponent) return null;
  let num = BigInt(int! + frac);
  const k = frac.length - e; // value = num / 10^k
  let den = 1n;
  if (k <= 0) num *= pow10(-k);
  else den = pow10(k);
  while (den > 1n && num % 10n === 0n) { num /= 10n; den /= 10n; }
  return { num: sign === '-' ? -num : num, den };
}

// ---------------------------------------------------------------------------------------------------------- exact fractions
/** An exact fraction in BigInt, den > 0, always in lowest terms (any denominator, unlike IxDecimal). */
export interface IxFrac { n: bigint; d: bigint }
const babs = (x: bigint) => (x < 0n ? -x : x);
export function ixGcd(a: bigint, b: bigint): bigint { a = babs(a); b = babs(b); while (b) { [a, b] = [b, a % b]; } return a || 1n; }
export function ixFrac(n: bigint, d: bigint = 1n): IxFrac {
  if (d === 0n) throw new RangeError('ixFrac: zero denominator');
  if (d < 0n) { n = -n; d = -d; }
  const g = ixGcd(n, d);
  return { n: n / g, d: d / g };
}
export const ixAdd = (a: IxFrac, b: IxFrac): IxFrac => ixFrac(a.n * b.d + b.n * a.d, a.d * b.d);
export const ixSub = (a: IxFrac, b: IxFrac): IxFrac => ixFrac(a.n * b.d - b.n * a.d, a.d * b.d);
export const ixMul = (a: IxFrac, b: IxFrac): IxFrac => ixFrac(a.n * b.n, a.d * b.d);
export const ixDiv = (a: IxFrac, b: IxFrac): IxFrac => ixFrac(a.n * b.d, a.d * b.n);
export const ixCmp = (a: IxFrac, b: IxFrac): -1 | 0 | 1 => { const x = a.n * b.d, y = b.n * a.d; return x < y ? -1 : x > y ? 1 : 0; };
export const ixAbs = (a: IxFrac): IxFrac => ({ n: babs(a.n), d: a.d });
export const IX_ZERO: IxFrac = { n: 0n, d: 1n };
/** floor(n/d) for d > 0. */
export const ixFloorDiv = (n: bigint, d: bigint): bigint => { const q = n / d; return n % d !== 0n && (n < 0n) !== (d < 0n) ? q - 1n : q; };
/** Round half up: floor(x + 1/2). */
export const ixRoundHalfUp = (x: IxFrac): bigint => ixFloorDiv(2n * x.n + x.d, 2n * x.d);
export const ixFromDecimal = (x: IxDecimal): IxFrac => ixFrac(x.num, x.den);
export const ixFromRate = (r: Rate): IxFrac => ixFrac(BigInt(r.num), BigInt(r.den));
export const ixFromTime = (t: T.RationalTime): IxFrac => ixFrac(BigInt(t.value), BigInt(t.timescale));
/** The exact RationalTime of a fraction of seconds, or null when its lowest-terms denominator is not a safe integer. */
export function ixToTime(x: IxFrac): T.RationalTime | null {
  if (x.d > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return T.rt(x.n, Number(x.d));
}
/** The decimal text of a fraction with at most `places` decimals, rounded half up (for showing a shift; data, never arithmetic). */
export function ixDecimalText(x: IxFrac, places: number): string {
  const s = pow10(places);
  const q = ixRoundHalfUp(ixFrac(x.n * s, x.d));
  const neg = q < 0n, a = babs(q).toString().padStart(places + 1, '0');
  const int = a.slice(0, a.length - places), fr = a.slice(a.length - places).replace(/0+$/, '');
  return `${neg ? '-' : ''}${int}${fr ? `.${fr}` : ''}`;
}

// ---------------------------------------------------------------------------------------------------------- rates
const NTSC_K = [24n, 30n, 48n, 60n, 120n] as const;
const SHORT_FORMS: Readonly<Record<string, bigint>> = { '23.976': 24n, '29.97': 30n, '47.952': 48n, '59.94': 60n, '119.88': 120n };
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

export function ixRate(text: string): { rate: Rate; rateShort: boolean } | null {
  const d = parseIxDecimal(text);
  if (!d || d.num <= 0n) return null;
  if (d.den === 1n) return d.num <= MAX_SAFE ? { rate: { num: Number(d.num), den: 1 }, rateShort: false } : null;
  // |num/den − k·1000/1001| < 1e-6  ⇔  |num·1001 − k·1000·den| · 10^6 < 1001·den
  for (const k of NTSC_K) if (babs(d.num * 1001n - k * 1000n * d.den) * 1_000_000n < 1001n * d.den) return { rate: { num: Number(k * 1000n), den: 1001 }, rateShort: false };
  for (const [form, k] of Object.entries(SHORT_FORMS)) {
    const f = parseIxDecimal(form)!;
    if (f.num * d.den === d.num * f.den) return { rate: { num: Number(k * 1000n), den: 1001 }, rateShort: true };
  }
  const r = ixFrac(d.num, d.den);
  if (r.n > MAX_SAFE || r.d > MAX_SAFE) return null;
  return { rate: { num: Number(r.n), den: Number(r.d) }, rateShort: false };
}

/**
 * Round (value / rate) seconds to the nearest index of the grid `grid` (frames per second as a rate), half up. `shift` is
 * (index − exact) in grid steps as an exact fraction (|shift| ≤ 1/2); its `den` is any positive integer (lowest terms), not a power of ten.
 */
export function snapToGrid(value: IxDecimal, rate: IxDecimal, grid: Rate): { index: bigint; shift: IxDecimal } {
  if (rate.num === 0n) throw new RangeError('snapToGrid: zero rate');
  const steps = ixMul(ixDiv(ixFromDecimal(value), ixFromDecimal(rate)), ixFromRate(grid));
  const index = ixRoundHalfUp(steps);
  const shift = ixSub(ixFrac(index), steps);
  return { index, shift: { num: shift.n, den: shift.d } };
}
/** The same rounding for exact seconds: the grid index nearest `seconds` (half up) and the shift in grid steps. */
export function ixSnapSeconds(seconds: IxFrac, grid: Rate): { index: bigint; shift: IxFrac } {
  const steps = ixMul(seconds, ixFromRate(grid));
  const index = ixRoundHalfUp(steps);
  return { index, shift: ixSub(ixFrac(index), steps) };
}
/** The exact start time of grid index `index` (T.frameTime for a BigInt index). */
export function ixGridTime(index: bigint, grid: Rate): T.RationalTime {
  return T.normalize(T.rt(index * BigInt(grid.den), grid.num));
}

// ---------------------------------------------------------------------------------------------------------- JSON
/** The string-aware nesting scan before JSON.parse (C12): false when any array/object nests deeper than `max`. */
export function ixDepthOk(text: string, max: number): boolean {
  let depth = 0, inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (inString) {
      if (c === 0x5c) i++; // backslash: skip the escaped character
      else if (c === 0x22) inString = false;
      continue;
    }
    if (c === 0x22) inString = true;
    else if (c === 0x5b || c === 0x7b) { if (++depth > max) return false; }
    else if (c === 0x5d || c === 0x7d) depth--;
  }
  return true;
}
/** JSON.parse keeping each number's source text as { ixNumber } (C4); throws InterchangeError('unreadable') on bad JSON. */
export function jsonWithSource(text: string): unknown {
  if (typeof text !== 'string') throw new InterchangeError('unreadable', 'the content is not text');
  if (!ixDepthOk(text, IX_LIMITS.maxDepth)) throw new InterchangeError('unreadable', `it nests deeper than ${IX_LIMITS.maxDepth} levels`);
  const reviver = (_key: string, value: unknown, ctx?: { source?: string }): unknown =>
    typeof value === 'number' ? ({ ixNumber: ctx?.source ?? String(value) } satisfies IxNumber) : value;
  try {
    return JSON.parse(text, reviver as (this: unknown, key: string, value: unknown) => unknown);
  } catch (e) {
    throw new InterchangeError('unreadable', `it is not valid JSON (${e instanceof Error ? e.message.slice(0, 120) : 'parse error'})`);
  }
}
export const isIxNumber = (x: unknown): x is IxNumber => typeof x === 'object' && x !== null && Object.hasOwn(x, 'ixNumber') && typeof (x as IxNumber).ixNumber === 'string';

// ---------------------------------------------------------------------------------------------------------- notes
/** The level of each note code («מה עובר ומה לא»): kept-with-a-change, not carried, or a remark. */
export const IX_NOTE_LEVEL: Readonly<Record<IxNoteCode, (typeof IX_NOTE_LEVELS)[number]>> = {
  ix_track_dropped: 'dropped', ix_title_dropped: 'dropped', ix_drawn_dropped: 'dropped', ix_caption_track: 'dropped', ix_adjustment_dropped: 'dropped',
  ix_effects_dropped: 'dropped', ix_keyframes_dropped: 'dropped', ix_transform_dropped: 'dropped', ix_ramp_dropped: 'dropped', ix_keep_pitch_dropped: 'dropped',
  ix_clip_extra_dropped: 'dropped', ix_multicam_flattened: 'info', ix_transition_approx: 'approximated', ix_crossfade: 'approximated', ix_gain_metadata: 'approximated',
  ix_audio_dropped: 'dropped', ix_generated_media: 'info', ix_variant: 'info', ix_reverse_convention: 'approximated', ix_xml_speed_dropped: 'dropped',
  ix_xml_freeze_dropped: 'dropped', ix_xml_audio_dropped: 'dropped', ix_media_offline: 'info', ix_conformed: 'info', ix_source_from_zero: 'info',
  ix_rate_short: 'info', ix_rate_snapped: 'approximated', ix_source_rounded: 'approximated', ix_speed_approx: 'approximated', ix_transition_shifted: 'approximated',
  ix_transition_dropped: 'dropped', ix_transition_type: 'approximated', ix_marker_color: 'approximated', ix_marker_outside: 'dropped', ix_clip_skipped: 'dropped',
  ix_clip_disabled: 'dropped', ix_clip_zero: 'dropped', ix_media_missing: 'dropped', ix_unknown_schema: 'dropped', ix_nested_stack: 'dropped',
  ix_generator_ref: 'dropped', ix_track_range: 'approximated', ix_unknown_effect: 'dropped', ix_metadata_times_differ: 'info', ix_link_inferred: 'approximated',
  ix_name_match: 'info', ix_duration_differs: 'info', ix_source_outside: 'dropped', ix_track_disabled: 'info', ix_name_cleaned: 'info',
  ix_sound_lanes: 'info', ix_xml_marker_color: 'dropped', ix_link_dropped: 'dropped',
};
/**
 * One note per code with its count and its earliest time (IX_NOTE_CODES). `detail` is the first detail given for the code; numbers
 * given under `max` keys are kept as the largest seen.
 */
export class IxNoteBag {
  private readonly map = new Map<IxNoteCode, IxNote>();
  add(code: IxNoteCode, at: T.RationalTime | null = null, detail?: Record<string, string | number>, max?: readonly string[]): void {
    const n = this.map.get(code);
    if (!n) {
      this.map.set(code, { code, level: IX_NOTE_LEVEL[code], count: 1, at: at ? T.normalize(at) : null, ...(detail ? { detail: clipDetail(detail) } : {}) });
      return;
    }
    n.count++;
    if (at && (n.at === null || T.lt(at, n.at))) n.at = T.normalize(at);
    if (detail && max) for (const k of max) {
      const v = detail[k];
      if (typeof v === 'number' && (n.detail === undefined || typeof n.detail[k] !== 'number' || v > (n.detail[k] as number))) n.detail = { ...n.detail, [k]: v };
    }
  }
  has(code: IxNoteCode): boolean { return this.map.has(code); }
  list(): IxNote[] { return [...this.map.values()]; }
}
const clipDetail = (d: Record<string, string | number>): Record<string, string | number> =>
  Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 300) : v]));
