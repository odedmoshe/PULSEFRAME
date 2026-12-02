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
  it('wraps, may shrink, and puts the chip on a row of its own', () => {
    const group = rule('.pf-bw-import-group:has(.pf-pd-chip-wrap)');
    expect(group).toMatch(/flex-wrap:\s*wrap/);
    expect(group).toMatch(/min-inline-size:\s*0/);
    expect(rule('.pf-bw-import-group > .pf-pd-chip-wrap')).toMatch(/flex-basis:\s*100%/);
  });
});
