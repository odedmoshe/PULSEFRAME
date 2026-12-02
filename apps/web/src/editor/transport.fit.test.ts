/**
 * The transport bar fits its stage at the owner's laptop (1536×864: an 826 px stage) and at 1366×768 (688 px). Measured in the
 * built editor (visual audit 2026-12-02, one sample each): with a clip selected and a second format the end group made the row 893
 * and 812 px wide, so full screen sat outside the stage, cut off. The widths below are those measured parts; the test adds up what
 * stage.css leaves visible at each container width and holds the row inside the transport. Reads stage.css as text (no browser).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./stage.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Selectors hidden (display: none) by an unconditional `@container (max-width: N)` rule whose width is at least `w`. */
function hiddenAt(w: number): string[] {
  const out: string[] = [];
  const re = /@container \(max-width: (\d+)px\) \{([^{}]*\{[^{}]*\})+\s*\}/g;
  for (const m of css.matchAll(re)) {
    if (Number(m[1]) < w) continue;
    for (const r of m[0].slice(m[0].indexOf('{') + 1).matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (/display:\s*none/.test(r[2]!)) out.push(...r[1]!.split(',').map((x) => x.trim()));
  }
  return out;
}

// measured widths (px) of the transport's parts, gaps included where they come with the part
const timeMin = 112, keys = 284 - 2 * 38, jump = 38, grid = 2 * 12, padding = 2 * 12;
const end = { facts: 65 + 6, view: 101 + 6, prism: 118 + 6, ink: 36 + 6, quality: 73 + 6, fullscreen: 36 };

function row(container: number, viewShown: boolean): number {
  const h = hiddenAt(container);
  const has = (frag: string) => h.some((s) => s.includes(frag) && (!s.includes(':has(.stage-view)') || viewShown) && !s.includes(':has(.seq-switch)'));
  let w = timeMin + keys + grid + (has('.tp-jump') ? 0 : 2 * jump);
  w += (has('.tp-facts') ? 0 : end.facts) + (viewShown ? end.view : 0) + end.prism + end.ink + (has('.stage-quality') ? 0 : end.quality) + end.fullscreen;
  return w;
}

describe('the transport row fits its stage', () => {
  for (const [label, stage] of [['1536×864', 826], ['1440×900', 738], ['1366×768', 688]] as const) {
    it(`${label} (stage ${stage} px), with and without a clip selected`, () => {
      const container = stage - padding;
      expect(row(container, false)).toBeLessThanOrEqual(container);
      expect(row(container, true)).toBeLessThanOrEqual(container);
    });
  }
});

describe('icon-only controls of the transport and the top bar name themselves on hover (UX_REDESIGN §3.4; visual audit 2026-12-02)', () => {
  const tag = (file: string, marker: string) => { const src = readFileSync(new URL(file, import.meta.url), 'utf8'); const i = src.indexOf(marker); expect(i, marker).toBeGreaterThan(-1); const start = src.lastIndexOf('<button', i); return src.slice(start, src.indexOf('</button>', start)); };
  it('play / pause', () => expect(tag('./Transport.tsx', 'className="tp-play"')).toMatch(/\btitle=/));
  it('the assistant avatar', () => expect(tag('./Header.tsx', 'pf-top-avatar is-agent')).toMatch(/\btitle=/));
});

describe('the format view (subject row shown)', () => {
  it('puts the end group on a second row of the whole width, so the format chips and full screen stay inside the stage', () => {
    const rules = [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!] as const);
    const end = rules.find(([sel]) => sel === '.transport:has(.subject-row) > .tp-end');
    expect(end?.[1]).toMatch(/grid-column:\s*1 \/ -1/);
    expect(end?.[1]).toMatch(/grid-row:\s*2/);
    expect(rules.find(([sel]) => sel === '.transport.pf-ds:has(.subject-row)')?.[1]).toMatch(/grid-template-rows:\s*auto auto/);
    expect(rules.find(([sel]) => sel === '.transport:has(.subject-row) .prism')?.[1]).toMatch(/flex:\s*none/);
  });
});

describe('a narrow transport with sequence tabs (shorts)', () => {
  it('puts the end group on a second row below 900 px, so the tabs, their delete button and full screen stay inside the stage', () => {
    const m = /@container \(max-width: 900px\) \{\s*\.transport:has\(\.seq-switch\) > \.tp-end \{([^}]*)\}/.exec(css);
    expect(m?.[1]).toMatch(/grid-row:\s*2/);
    expect(m?.[1]).toMatch(/grid-column:\s*1 \/ -1/);
  });
});
