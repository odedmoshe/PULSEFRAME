/** The export sheet's format cards (visual audit 2026-12-02): the text of a card never runs under its check box. Reads exportSheet.css as text. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./exportSheet.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const px = (v: string) => { const sp: Record<string, number> = { '--pf-sp-3': 6, '--pf-sp-4': 8, '--pf-sp-5': 12 }; return v.replace(/var\((--pf-sp-\d)\)/g, (_, k) => `${sp[k]}px`).match(/\d+(?=px)/g)!.reduce((a, b) => a + Number(b), 0); };
const decl = (sel: string, prop: string) => { let last: string | null = null; for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (m[1]!.trim() === sel) { const d = new RegExp(`(?:^|;)\\s*${prop}:\\s*([^;]+)`).exec(m[2]!); if (d) last = d[1]!.trim(); } return last; };

describe('export format cards', () => {
  it('reserve the check box column at the inline end', () => {
    const end = px(decl('.pf-xs-fmt input', 'inset-inline-end')!), size = px(decl('.pf-xs-fmt input', 'inline-size')!);
    const pad = decl('.pf-xs-fmt', 'padding-inline-end');
    expect(pad, 'the card has no end padding of its own').not.toBeNull();
    expect(px(pad!)).toBeGreaterThan(end + size);
  });
});
