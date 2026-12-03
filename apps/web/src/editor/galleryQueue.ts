/**
 * Which gallery tile to draw next (EffectGallery.tsx), and what a drawn tile is kept under between openings.
 * The audit of 2026-12-02 measured 53 effect tiles taking 40–60 s under load, drawn in list order whether on screen or not, and
 * a hovered strobe tile that waited for that whole queue before it moved (about one frame a second; the flash guard could not
 * be judged at that rate). The rule here:
 *  - a tile is drawn only while it is in (or just beyond) the visible part of the scroller;
 *  - among those, the cheapest first (a compositor filter before a layer pass, a time effect last: it reads many frames);
 *  - while a tile is hot (hovered or focused, animating), no still tile starts: the animation never waits behind the queue.
 * Pure functions, no DOM: the dialog feeds them what it observes.
 */

/** Relative cost of drawing a tile, cheapest first (core EffectDef.cost; looks and transitions by their GPU flag). */
export type TileCost = 'filter' | 'layer' | 'time' | 'gpu';
const RANK: Record<TileCost, number> = { filter: 0, layer: 1, time: 2, gpu: 3 };

export interface QueueTile { key: string; cost: TileCost }
export interface QueueState {
  /** Tiles whose canvas (in the full list or a copy above it) is inside the scroller's visible area, with its margin. */
  visible: ReadonlySet<string>;
  /** Tiles already drawn (or taken from the cache). */
  done: ReadonlySet<string>;
  /** Tiles that must not be drawn here (a GPU tile without a GPU): skipped, never waited for. */
  skip?: ReadonlySet<string>;
  /** The tile animating now, if any: still tiles wait until it is left. */
  hot: string | null;
}

/**
 * The next tile to draw, or null when nothing should start now (nothing visible is left, or a tile is animating). `tiles` is the
 * list in its shown order; ties of cost keep that order, so a row fills from its reading start.
 */
export function nextTile(tiles: readonly QueueTile[], s: QueueState): string | null {
  if (s.hot !== null) return null;
  let best: QueueTile | null = null;
  for (const t of tiles) {
    if (s.done.has(t.key) || s.skip?.has(t.key) || !s.visible.has(t.key)) continue;
    if (!best || RANK[t.cost] < RANK[best.cost]) best = t;
  }
  return best?.key ?? null;
}

/**
 * A short fingerprint of a picture's pixels (two FNV-style hashes over every byte, plus the size). The gallery keys its kept
 * tiles by the snapshot it drew them over: the same pixels at the same size give the same tiles; anything that changes the
 * picture on screen (an edit, another frame, another format, media that had not loaded yet) changes the key.
 */
export function pixelKey(data: ArrayLike<number>, w: number, h: number): string {
  let a = 0x811c9dc5, b = 0x01000193 ^ data.length;
  for (let i = 0; i < data.length; i++) {
    a = Math.imul(a ^ data[i]!, 0x01000193) >>> 0;
    if ((i & 3) === 3) b = Math.imul(b ^ a, 0x5bd1e995) >>> 0;
  }
  return `${w}x${h}:${a.toString(16).padStart(8, '0')}${b.toString(16).padStart(8, '0')}`;
}

/** What a drawn tile is kept under: the picture it was drawn over, whether it shows a title or a picture, and the tile itself. */
export const tileCacheKey = (picture: string, onText: boolean, itemKey: string) => `${picture}|${onText ? 'T' : 'M'}|${itemKey}`;
