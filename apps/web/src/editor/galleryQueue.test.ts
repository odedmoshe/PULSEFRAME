import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { nextTile, pixelKey, tileCacheKey, type QueueTile } from './galleryQueue.ts';

const tiles: QueueTile[] = [
  { key: 'effect:time.echo', cost: 'time' },
  { key: 'effect:blur.box', cost: 'layer' },
  { key: 'effect:color.sepia', cost: 'filter' },
  { key: 'effect:color.grayscale', cost: 'filter' },
  { key: 'effect:light.glow', cost: 'gpu' },
];
const all = new Set(tiles.map((t) => t.key));
const none = new Set<string>();

describe('gallery drawing queue (audit 2026-12-02: 53 tiles > 40 s, hovered strobe at about one frame a second)', () => {
  it('draws only tiles that are visible in the scroller', () => {
    expect(nextTile(tiles, { visible: new Set(['effect:blur.box']), done: none, hot: null })).toBe('effect:blur.box');
    expect(nextTile(tiles, { visible: none, done: none, hot: null })).toBeNull();
  });
  it('draws the cheapest visible tile first, in shown order among equals', () => {
    const order: string[] = [];
    const done = new Set<string>();
    for (let k = nextTile(tiles, { visible: all, done, hot: null }); k; k = nextTile(tiles, { visible: all, done, hot: null })) { order.push(k); done.add(k); }
    expect(order).toEqual(['effect:color.sepia', 'effect:color.grayscale', 'effect:blur.box', 'effect:time.echo', 'effect:light.glow']);
  });
  it('starts no still tile while a tile is hot, so the animation never waits behind the queue', () => {
    expect(nextTile(tiles, { visible: all, done: none, hot: 'effect:light.strobe' })).toBeNull();
  });
  it('skips tiles that cannot be drawn here instead of waiting for them', () => {
    expect(nextTile(tiles, { visible: new Set(['effect:light.glow']), done: none, skip: new Set(['effect:light.glow']), hot: null })).toBeNull();
  });
  it('the hover animation does not wait for the still-tile queue (EffectGallery.tsx)', () => {
    const src = readFileSync(new URL('./EffectGallery.tsx', import.meta.url), 'utf8');
    const hover = src.slice(src.indexOf('// Animate only the hot tile'), src.indexOf('/** The tile just applied'));
    expect(hover.length).toBeGreaterThan(100);
    expect(hover).not.toMatch(/running\.current/);
    expect(src).toMatch(/nextTile\(/);
  });
});

describe('per-tile overhead (EffectGallery.tsx)', () => {
  it('a canvas gets its poster once per snapshot and only while its panel shows; React hears of drawn tiles at most every 100 ms', () => {
    const src = readFileSync(new URL('./EffectGallery.tsx', import.meta.url), 'utf8');
    const poster = src.slice(src.indexOf('// Never black'), src.indexOf('// Draw the visible tab'));
    expect(poster).toMatch(/postered\.current\.get\(c\)/);
    expect(poster).toMatch(/closest\('\[hidden\]'\)/);
    expect(src.match(/setRendered\(/g)?.length).toBe(1);
  });
});

describe('kept tiles are keyed by the picture they were drawn over', () => {
  it('the same pixels give the same key; one changed pixel or another size gives another', () => {
    const a = new Uint8ClampedArray(4 * 6).fill(40);
    const b = Uint8ClampedArray.from(a); b[9] = 41;
    expect(pixelKey(a, 3, 2)).toBe(pixelKey(Uint8ClampedArray.from(a), 3, 2));
    expect(pixelKey(a, 3, 2)).not.toBe(pixelKey(b, 3, 2));
    expect(pixelKey(a, 3, 2)).not.toBe(pixelKey(a, 2, 3));
  });
  it('a tile on a title and the same tile on a picture are kept apart', () => {
    expect(tileCacheKey('p', true, 'motion:x')).not.toBe(tileCacheKey('p', false, 'motion:x'));
  });
});
