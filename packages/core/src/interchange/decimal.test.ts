/** Exact decimals, rates, snapping and the JSON pre-pass of «ייבוא ציר זמן» (wave 8 interchange, verify C4, C12). */
import { describe, expect, it } from 'vitest';
import { IX_LIMITS, InterchangeError } from './contract.ts';
import { ixDepthOk, ixRate, jsonWithSource, parseIxDecimal, snapToGrid } from './decimal.ts';
import { ixSpeedRatio } from './otioRead.ts';

const dec = (s: string) => { const d = parseIxDecimal(s); return d ? `${d.num}/${d.den}` : null; };

describe('parseIxDecimal (C4a, C4b)', () => {
  it('reads float-noise text exactly, beyond any safe timescale, without a double', () => {
    expect(dec('23.976023976023978')).toBe('23976023976023978/1000000000000000');
    expect(dec('86400.00000000001')).toBe('8640000000000001/100000000000');
    expect(dec('3.0030030030030033')).toBe('30030030030030033/10000000000000000');
    expect(dec('1e-7')).toBe('1/10000000');
    expect(dec('-2.5E+2')).toBe('-250/1');
  });
  it('"24.0" and "100.0" are integers', () => {
    expect(dec('24.0')).toBe('24/1');
    expect(dec('100.0')).toBe('100/1');
    expect(dec('0.0')).toBe('0/1');
  });
  it('refuses what is not a JSON number in range: 1e400, Infinity, NaN, hex, spaces, too many digits', () => {
    for (const s of ['1e400', 'Infinity', '-Infinity', 'NaN', '0x10', ' 1', '1 ', '01', '1.', '.5', '+1', '1e31', '1e-31']) expect(dec(s), s).toBeNull();
    expect(dec('1e30')).toBe(`${10n ** 30n}/1`);
    expect(dec('1'.repeat(IX_LIMITS.maxDecimalDigits))).not.toBeNull();
    expect(dec('1'.repeat(IX_LIMITS.maxDecimalDigits + 1))).toBeNull();
  });
});

describe('ixRate (plan §4)', () => {
  it('integers, NTSC doubles exactly, short forms with rateShort, plain decimals reduced', () => {
    expect(ixRate('24')).toEqual({ rate: { num: 24, den: 1 }, rateShort: false });
    expect(ixRate('24.0')).toEqual({ rate: { num: 24, den: 1 }, rateShort: false });
    expect(ixRate('23.976023976023978')).toEqual({ rate: { num: 24000, den: 1001 }, rateShort: false });
    expect(ixRate('29.97002997002997')).toEqual({ rate: { num: 30000, den: 1001 }, rateShort: false });
    expect(ixRate('59.94005994005994')).toEqual({ rate: { num: 60000, den: 1001 }, rateShort: false });
    expect(ixRate('119.88011988011988')).toEqual({ rate: { num: 120000, den: 1001 }, rateShort: false });
    expect(ixRate('23.976')).toEqual({ rate: { num: 24000, den: 1001 }, rateShort: true });
    expect(ixRate('29.97')).toEqual({ rate: { num: 30000, den: 1001 }, rateShort: true });
    expect(ixRate('47.952')).toEqual({ rate: { num: 48000, den: 1001 }, rateShort: true });
    expect(ixRate('12.5')).toEqual({ rate: { num: 25, den: 2 }, rateShort: false });
  });
  it('a value just outside 1e-6 of NTSC is not taken as NTSC', () => {
    expect(ixRate('23.976025')?.rate).toEqual({ num: 959041, den: 40000 });
    expect(ixRate('23.9760245')?.rate).toEqual({ num: 24000, den: 1001 }); // within 1e-6
  });
  it('no rate for zero, negatives or junk', () => {
    for (const s of ['0', '-24', 'x', 'Infinity']) expect(ixRate(s), s).toBeNull();
  });
});

describe('snapToGrid (BigInt, half up)', () => {
  it('rounds half up and states the shift exactly', () => {
    const r = snapToGrid({ num: 1n, den: 1n }, { num: 48n, den: 1n }, { num: 24, den: 1 }); // 1/48 s = half a frame at 24
    expect(r.index).toBe(1n);
    expect(r.shift).toEqual({ num: 1n, den: 2n });
    const q = snapToGrid({ num: 8640000000000001n, den: 100000000000n }, { num: 24n, den: 1n }, { num: 24, den: 1 });
    expect(q.index).toBe(86400n);
    expect(q.shift.num).toBe(-1n);
  });
});

describe('ixDepthOk and jsonWithSource (C4, C12)', () => {
  const nest = (n: number) => '['.repeat(n) + ']'.repeat(n);
  it('depth 64 is read, 65 refused before JSON.parse', () => {
    expect(ixDepthOk(nest(64), 64)).toBe(true);
    expect(ixDepthOk(nest(65), 64)).toBe(false);
    expect(() => jsonWithSource(nest(64))).not.toThrow();
    expect(() => jsonWithSource(nest(65))).toThrow(InterchangeError);
  });
  it('the scanner skips brackets inside strings and escaped quotes', () => {
    expect(ixDepthOk(JSON.stringify({ a: '['.repeat(200), b: '\\"[[[' }), 2)).toBe(true);
    expect(ixDepthOk(`{"a":"\\\\"}`, 1)).toBe(true);
  });
  it('keeps each number\'s source text; Infinity and NaN are unreadable', () => {
    const v = jsonWithSource('{"rate": 23.976023976023978, "v": 1e400, "x": 24.0}') as Record<string, { ixNumber: string }>;
    expect(v.rate!.ixNumber).toBe('23.976023976023978');
    expect(v.v!.ixNumber).toBe('1e400');
    expect(v.x!.ixNumber).toBe('24.0');
    for (const bad of ['{"v": Infinity}', '{"v": NaN}', '{', '']) {
      try { jsonWithSource(bad); expect.unreachable(bad); } catch (e) { expect(e).toBeInstanceOf(InterchangeError); expect((e as InterchangeError).key).toBe('unreadable'); }
    }
  });
  it('a __proto__ key stays an own property and changes no prototype', () => {
    const v = jsonWithSource('{"__proto__": {"polluted": 1}}') as Record<string, unknown>;
    expect(Object.hasOwn(v, '__proto__')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('speed ratios (plan §4 "Speed")', () => {
  const f = (n: bigint, d: bigint) => ({ n, d });
  it('a short decimal is exact; the double text of a small ratio is that ratio, with no note', () => {
    expect(ixSpeedRatio(f(1n, 2n))).toMatchObject({ num: 1, den: 2, exact: true });
    const third = parseIxDecimal(String(1 / 3))!;
    expect(ixSpeedRatio(f(third.num, third.den))).toMatchObject({ num: 1, den: 3, exact: true });
    const r = parseIxDecimal(String(1001 / 1000 * 7 / 3))!;
    expect(ixSpeedRatio(f(r.num, r.den))).toMatchObject({ num: 7007, den: 3000, exact: true });
  });
  it('a value no ratio with terms ≤ 8000 reaches is approximated and says so', () => {
    const pi = parseIxDecimal('3.14159265358979')!;
    const s = ixSpeedRatio(f(pi.num, pi.den));
    expect(s.exact).toBe(false);
    expect(s.num <= 8000 && s.den <= 8000).toBe(true);
    expect(Math.abs(s.num / s.den - Math.PI)).toBeLessThan(1e-6);
    expect(ixSpeedRatio(f(9000n, 1n))).toMatchObject({ num: 8000, den: 1, exact: false });
  });
});
