import { describe, expect, it } from 'vitest';
import { baselineMode, jsonDiffPaths } from './baseline-mode.ts';

describe('baselineMode', () => {
  it('checks by default: a routine run never rewrites the committed reference', () => {
    expect(baselineMode([])).toBe('check');
    expect(baselineMode(['node', 'script.ts'])).toBe('check');
    expect(baselineMode(['node', 'script.ts', '--check'])).toBe('check');
  });
  it('records only with an explicit --record', () => {
    expect(baselineMode(['node', 'script.ts', '--record'])).toBe('record');
  });
  it('refuses both flags at once', () => {
    expect(() => baselineMode(['--record', '--check'])).toThrow(/either --record or --check/);
  });
});

describe('jsonDiffPaths', () => {
  it('names each differing leaf by its dotted path', () => {
    expect(jsonDiffPaths({ a: 1, b: { c: 2, d: [1, 2] } }, { a: 1, b: { c: 3, d: [1, 2, 3] } })).toEqual(['b.c: 2 -> 3', 'b.d.2: undefined -> 3']);
  });
  it('is empty for equal values whatever the key order', () => {
    expect(jsonDiffPaths({ x: 1, y: { z: true } }, { y: { z: true }, x: 1 })).toEqual([]);
  });
});
