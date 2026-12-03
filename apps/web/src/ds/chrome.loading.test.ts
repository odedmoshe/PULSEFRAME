/**
 * The media drawer's «ייבוא» while the project loads (visual audit 2026-12-02, round 2 V2): it was drawn at half opacity though it is a
 * label, not a disabled control (contrast 3.05:1 in audit:a11y). Loading is its own state: the words «טוען…» at full contrast, busy.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./chrome.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const lib = readFileSync(new URL('../editor/Library.tsx', import.meta.url), 'utf8');

describe('the import button while the project loads', () => {
  it('says it is loading, busy, at full contrast', () => {
    expect(lib).toMatch(/!doc \? ' is-loading'/);
    expect(lib).toMatch(/!doc \? t\('app\.loading'\)/);
    expect(lib).toMatch(/aria-busy=\{uploading \|\| !doc/);
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (/\.pf-bw-import\.is-loading\s*$/.test(m[1]!.trim())) expect(m[2]).not.toMatch(/opacity/);
    expect(css).not.toMatch(/\.pf-bw-import\.is-disabled/);
  });
});
