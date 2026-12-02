/** safeFileName.ts: the one Windows-safe name rule (whole-system audit 2026-12-02, round 2). */
import { describe, expect, it } from 'vitest';
import { safeFileName, safeNameStem, skillFileName } from './index.ts';

describe('Windows-safe names', () => {
  it.each(['CON', 'con', 'PRN', 'AUX', 'NUL', 'COM1', 'com9', 'COM0', 'LPT1', 'lpt9', 'LPT0', 'COM¹', 'LPT³', 'CONIN$', 'conout$'])('the device name %s is prefixed, also with an extension or a trailing space', (n) => {
    expect(safeNameStem(n)).toBe(`_${n}`);
    expect(safeFileName(n, '.png')).toBe(`_${n}.png`);
    expect(safeFileName(`${n}.backup`, '.tar')).toBe(`_${n}.backup.tar`);
    expect(safeNameStem(`${n} `)).toBe(`_${n}`);
  });
  it('names that only look like device names are kept', () => {
    for (const n of ['CONSOLE', 'nullify', 'COM10', 'LPT', 'auxiliary', 'קון']) expect(safeNameStem(n)).toBe(n);
  });
  it('refused characters, controls and bidi characters, trailing dots and spaces, dot names', () => {
    expect(safeNameStem('a<b>c:d"e/f\\g|h?i*j')).toBe('a_b_c_d_e_f_g_h_i_j');
    expect(safeNameStem('end...  ')).toBe('end');
    expect(safeNameStem('a‮b\u0007c‏d')).toBe('abcd');
    for (const n of ['', '.', '..', '...', ' . ', '\u0001']) expect(safeNameStem(n, { fallback: 'x' })).toBe('x');
    expect(safeNameStem('Trip / to: "Eilat"?', { replaceWith: ' ' })).toBe('Trip to Eilat');
  });
  it('Hebrew and emoji are kept readable, never stripped to nothing; the cut never splits a character', () => {
    expect(safeFileName('טיול משפחתי 🎉 לים', '.mp4')).toBe('טיול משפחתי 🎉 לים.mp4');
    expect(safeNameStem('👨‍👩‍👧‍👦')).toBe('👨‍👩‍👧‍👦'); // the family emoji: one character of 7 code points (ZWJ kept)
    const cut = safeNameStem('א'.repeat(5) + '👨‍👩‍👧‍👦', { maxChars: 8 });
    expect(cut).toBe('אאאאא'); // the 7-code-point emoji does not fit in 3: left out whole, not split
    expect([...safeNameStem('ש'.repeat(300))].length).toBe(120);
    expect(safeNameStem('\ud800x')).toBe('�x'); // a lone surrogate becomes the replacement character
  });
  it('skill exports use the rule', () => {
    expect(skillFileName('NUL')).toBe('_NUL.pfskill.json');
    expect(skillFileName('חיתוך מהיר: גרסה 2?')).toBe('חיתוך מהיר_ גרסה 2_.pfskill.json');
    expect(skillFileName('')).toBe('skill.pfskill.json');
  });
});
