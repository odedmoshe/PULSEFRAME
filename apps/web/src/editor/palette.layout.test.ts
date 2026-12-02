/**
 * The palette is a column (command-palette.css .pf-pal-dialog): only the list may shrink. A row that scrolls sideways is a scroll
 * container, whose minimum height is 0, so without flex: none a full list squeezed it (visual audit 2026-12-02: the scope chips at
 * half height under a full list at 1536×864). Reads the sheet as text.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./command-palette.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('palette rows keep their height', () => {
  it('every sideways-scrolling row of the palette is flex: none', () => {
    const bad: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const sel = m[1]!.trim(), body = m[2]!;
      if (/overflow-x:\s*(auto|scroll)/.test(body) && !/\.pf-pal-(list|scroll)\b/.test(sel) && !/flex:\s*none|flex-shrink:\s*0/.test(body)) bad.push(sel);
    }
    expect(bad).toEqual([]);
  });
});
