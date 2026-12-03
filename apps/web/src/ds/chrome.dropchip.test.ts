/**
 * The media drawer's head with the phone code's chip (visual audit 2026-12-02, phone-drop-chip at 1536×864): beside «ייבוא» the chip
 * made the head wider than the 300 px drawer, and the title, the tabs and the first card slid out of view. The import group wraps
 * and the chip takes its own row. Reads ds/chrome.css as text.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./chrome.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (sel: string) => { for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (m[1]!.trim() === sel) return m[2]!; return null; };

describe('the import group with the phone code chip', () => {
  it('the head wraps and the chip takes a row of its own, the head\'s whole width (not over the title)', () => {
    expect(rule('.pf-bw-head:has(.pf-pd-chip-wrap)')).toMatch(/flex-wrap:\s*wrap/);
    expect(rule('.pf-bw-import-group:has(.pf-pd-chip-wrap)')).toMatch(/display:\s*contents/);
    expect(rule('.pf-bw-import-group > .pf-pd-chip-wrap')).toMatch(/flex-basis:\s*100%/);
  });
});
