/**
 * Which tools of the transport bar go into its «⋯» menu at a given width (round 2 V3 of the visual audit, 2026-12-02): the bar stays one
 * row at every width, the picture keeps its height, and what does not fit is still one click away in the menu. Pure, so the widths
 * can be checked without a browser (transport.fit.test.ts). The widths are the parts' measured widths in the built editor (1536×864 and
 * 1366×768, the transport's own rules in stage.css), each with the gap after it.
 */

/** A tool the bar can give to the menu, in the order they give way. */
export type TransportGroup = 'beat' | 'facts' | 'total' | 'jumps' | 'view' | 'fullscreen' | 'sequences' | 'loop' | 'voiceover' | 'prism';
export const COLLAPSE_ORDER: readonly TransportGroup[] = ['beat', 'facts', 'total', 'jumps', 'view', 'fullscreen', 'sequences', 'loop', 'voiceover', 'prism'];

export interface TransportParts {
  beat: boolean; facts: boolean; view: boolean; sequences: boolean; shortActive: boolean; ink: boolean; voiceover: boolean;
  /** chips of the format prism (the master and every linked format) */
  formats: number;
}

/** Below this content width the format chips show their shape only (stage.css). */
export const PRISM_COMPACT_BELOW = 820;

export const PART_WIDTH = {
  grid: 2 * 12, time: 112, total: 94 + 12, keys: 32 + 6 + 56 + 6 + 32, jumps: 2 * (32 + 6), loop: 32 + 6, voiceover: 32 + 6,
  beat: 92 + 8, facts: 65 + 8, view: 101 + 8, chipWide: 62, chipCompact: 34, prismFrame: 6 + 28 + 8, sequences: 132 + 8, shortDelete: 36 + 6,
  ink: 36 + 8, fullscreen: 36 + 8, more: 36 + 8,
} as const;

/** The width the bar needs with the given groups in the menu. */
export function transportWidth(width: number, p: TransportParts, hidden: ReadonlySet<TransportGroup>): number {
  const W = PART_WIDTH;
  const on = (g: TransportGroup) => !hidden.has(g);
  const chip = width <= PRISM_COMPACT_BELOW ? W.chipCompact : W.chipWide;
  let n = W.grid + W.time + (on('total') ? W.total : 0) + W.keys + (on('jumps') ? W.jumps : 0) + (p.voiceover && on('voiceover') ? W.voiceover : 0) + (on('loop') ? W.loop : 0);
  n += (p.beat && on('beat') ? W.beat : 0) + (p.facts && on('facts') ? W.facts : 0) + (p.view && on('view') ? W.view : 0);
  n += on('prism') ? W.prismFrame + p.formats * chip : 0;
  n += p.sequences && on('sequences') ? W.sequences + (p.shortActive ? W.shortDelete : 0) : 0;
  n += (p.ink ? W.ink : 0) + (on('fullscreen') ? W.fullscreen : 0) + W.more;
  return n;
}

/** The groups that go into the menu so the bar fits `width` (the transport's content width), fewest first. */
export function transportCollapse(width: number, p: TransportParts): Set<TransportGroup> {
  const hidden = new Set<TransportGroup>();
  for (const g of COLLAPSE_ORDER) {
    if (transportWidth(width, p, hidden) <= width) break;
    hidden.add(g);
  }
  return hidden;
}
