/**
 * The transport bar under the picture (visual audit 2026-12-02; round 2 V3): one row at every width, what does not fit in the «⋯» menu.
 * Round 1 measured the row at 893 px in an 826 px stage (1536×864) and 812 in 688 (1366×768): full screen and, in a project with shorts,
 * «מחיקת הקטע» lay outside the stage under the inspector. transportFit.ts decides from the parts' measured widths which tools go into
 * the menu; this test holds the row inside the transport's content width at every desktop width, with the heaviest set of parts.
 * Reads the sources as text for the menu's wiring (no browser here).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COLLAPSE_ORDER, transportCollapse, transportWidth, type TransportParts } from './transportFit.ts';

const css = readFileSync(new URL('./stage.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tools = readFileSync(new URL('./StageHeader.tsx', import.meta.url), 'utf8');
const transport = readFileSync(new URL('./Transport.tsx', import.meta.url), 'utf8');

const heavy: TransportParts = { beat: true, facts: true, view: true, sequences: true, shortActive: true, ink: true, voiceover: true, formats: 4 };
const light: TransportParts = { beat: false, facts: true, view: false, sequences: false, shortActive: false, ink: true, voiceover: true, formats: 1 };
// the transport's content width (stage width − 24 px padding) at the desktop widths, measured in the built editor; 1101 is the narrowest
// desktop window (≤1100 is the tablet layout)
const widths: [string, number][] = [['1920×1080', 1096], ['1536×864', 802], ['1440×900', 714], ['1366×768', 664], ['1280×720', 580], ['1101×700', 407]];

describe('the transport bar is one row at every width', () => {
  for (const [label, w] of widths) {
    it(`${label}: the heaviest bar fits ${w} px, time, keys and «⋯» stay on it`, () => {
      for (const parts of [heavy, light]) {
        const hidden = transportCollapse(w, parts);
        expect(transportWidth(w, parts, hidden)).toBeLessThanOrEqual(w);
        expect(hidden.size).toBeLessThan(COLLAPSE_ORDER.length + 1);
      }
    });
  }
  it('a wide bar keeps everything of a plain project; the order is fixed (least needed first)', () => {
    expect(transportCollapse(1096, light).size).toBe(0);
    const at664 = transportCollapse(664, heavy);
    for (const g of at664) expect(COLLAPSE_ORDER.indexOf(g)).toBeLessThan(COLLAPSE_ORDER.indexOf('prism') + 1);
  });
  it('no rule puts anything of the transport on a second row', () => {
    expect(css).not.toMatch(/\.tp-end\s*\{[^}]*grid-row:\s*2/);
    expect(css).not.toMatch(/\.transport[^{]*\{[^}]*grid-template-rows:\s*auto auto/);
  });
});

describe('the «⋯» menu', () => {
  it('is a named menu button with the tools the bar gave up, the picture while playing and the safe area', () => {
    expect(tools).toMatch(/data-testid="transport-more"/);
    expect(tools).toMatch(/aria-label=\{S\.more\}/);
    for (const id of ['transport-more-start', 'transport-more-end', 'transport-more-loop', 'transport-more-voiceover', 'transport-more-view', 'transport-more-fullscreen', 'transport-more-seq-delete', 'safe-area-toggle', 'stage-play-sharpness-smooth', 'stage-play-sharpness-sharper', 'transport-more-format-master']) expect(tools, id).toContain(id);
    // ds/Menu puts the focus back on its trigger when an item is chosen or Escape closes it
    expect(readFileSync(new URL('../ds/Menu.tsx', import.meta.url), 'utf8')).toMatch(/if \(restore\) btn\.current\?\.focus\(\)/);
  });
  it('the bar draws a group only while it is not in the menu', () => {
    for (const g of ['total', 'jumps', 'loop', 'voiceover', 'beat', 'facts']) expect(transport, g).toContain(`on('${g}')`);
    for (const g of ['view', 'sequences', 'fullscreen', 'prism']) expect(tools, g).toContain(`on('${g}')`);
  });
  it('the subject tools of a viewed format are in the inspector, not in the transport', () => {
    expect(tools).not.toMatch(/<SubjectRow/);
    expect(readFileSync(new URL('./Inspector.tsx', import.meta.url), 'utf8')).toMatch(/<SubjectRow \/>/);
  });
});

describe('icon-only controls of the transport and the top bar name themselves on hover (UX_REDESIGN §3.4; visual audit 2026-12-02)', () => {
  const tag = (src: string, marker: string) => { const i = src.indexOf(marker); expect(i, marker).toBeGreaterThan(-1); const start = src.lastIndexOf('<button', i); return src.slice(start, src.indexOf('</button>', start)); };
  it('play / pause', () => expect(tag(transport, 'className="tp-play"')).toMatch(/\btitle=/));
  it('the assistant avatar', () => expect(tag(readFileSync(new URL('./Header.tsx', import.meta.url), 'utf8'), 'pf-top-avatar is-agent')).toMatch(/\btitle=/));
  it('«⋯»', () => expect(tag(tools, 'stage-btn tp-more')).toMatch(/\btitle=\{S\.more\}/));
});
