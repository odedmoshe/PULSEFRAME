/**
 * Exact decimal text and BigInt rounding of «ייבוא ציר זמן» (wave 8 interchange, verify C4). BUILDER W1 owns this file. Signatures are
 * lead-frozen; until W1 builds them each throws InterchangeNotBuilt (INTERCHANGE_PURE_BUILT in otioRead.ts says so).
 *
 * What W1 builds:
 * - parseIxDecimal: sign, digits, optional fraction, optional exponent (|e| ≤ IX_LIMITS.maxExponent), at most IX_LIMITS.maxDecimalDigits
 *   digits; `"24.0"` and `"100.0"` are integers (C4b); anything else (Infinity, NaN, hex, spaces, "1e400") → null. Result: num/den in
 *   BigInt, den a power of ten, NOT reduced to a RationalTime (it may exceed a safe timescale).
 * - ixRate: plan §4 "Reading an OTIO rate exactly" (integer; |s − k·1000/1001| < 1e-6 for k ∈ {24,30,48,60,120} → NTSC exactly; the
 *   short forms 23.976 / 29.97 / 47.952 / 59.94 / 119.88 → NTSC with `rateShort`; else the decimal as a reduced rational with safe
 *   terms, else null). No double is used in arithmetic.
 * - snapToGrid: value/rate seconds (both exact decimals) rounded half up to the grid 1/gridTimescale·gridDen… in BigInt; returns the
 *   index and the shift (exact, as a BigInt fraction of a grid step) so the planner can state the largest shift.
 * - jsonWithSource: JSON.parse with the reviver's optional third parameter (`ctx?: { source?: string }`, C4f) keeping every number's
 *   source text; preceded by ixDepthOk (a string-aware scanner, depth ≤ IX_LIMITS.maxDepth, C12) — both pure, no fs/net.
 */
import type { Rate } from '@pulseframe/time';
import { InterchangeNotBuilt } from './contract.ts';

/** An exact decimal: num / den, den = 10^k (k ≥ 0), never reduced through RationalTime. */
export interface IxDecimal { num: bigint; den: bigint }
/** A number of an OTIO file as read: its source text kept (C4). */
export interface IxNumber { readonly ixNumber: string }

export function parseIxDecimal(text: string): IxDecimal | null { void text; throw new InterchangeNotBuilt('parseIxDecimal'); }
export function ixRate(text: string): { rate: Rate; rateShort: boolean } | null { void text; throw new InterchangeNotBuilt('ixRate'); }
/**
 * Round (value / rate) seconds to the nearest index of the grid `grid` (frames per second as a rate), half up. `shift` is
 * (index − exact) in grid steps as an exact fraction (|shift| ≤ 1/2).
 */
export function snapToGrid(value: IxDecimal, rate: IxDecimal, grid: Rate): { index: bigint; shift: IxDecimal } { void value; void rate; void grid; throw new InterchangeNotBuilt('snapToGrid'); }
/** The string-aware nesting scan before JSON.parse (C12): false when any array/object nests deeper than `max`. */
export function ixDepthOk(text: string, max: number): boolean { void text; void max; throw new InterchangeNotBuilt('ixDepthOk'); }
/** JSON.parse keeping each number's source text as { ixNumber } (C4); throws InterchangeError('unreadable') on bad JSON. */
export function jsonWithSource(text: string): unknown { void text; throw new InterchangeNotBuilt('jsonWithSource'); }
