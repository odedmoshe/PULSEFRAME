import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closeAllTips, hoverMayOpen, notePointerMove, onCloseTips } from './tipQuiet.ts';

describe('tooltips after the language toggle (audit sweep 1: one stayed open over the toolbar)', () => {
  it('closing closes every registered tooltip and holds hover until the pointer really moves', () => {
    let closed = 0;
    const off = onCloseTips(() => { closed++; });
    onCloseTips(() => { closed++; });
    closeAllTips();
    expect(closed).toBe(2);
    expect(hoverMayOpen()).toBe(false);
    notePointerMove(0, 0); // the browser's own event after a layout change
    expect(hoverMayOpen()).toBe(false);
    notePointerMove(3, 0);
    expect(hoverMayOpen()).toBe(true);
    off();
  });
  it('the language toggle closes them, and the tooltip obeys (store.ts setLang, Tooltip.tsx)', () => {
    const store = readFileSync(new URL('../editor/store.ts', import.meta.url), 'utf8');
    expect(store.slice(store.indexOf('  setLang('), store.indexOf('\n  }', store.indexOf('  setLang(')))).toMatch(/closeAllTips\(\)/);
    const tip = readFileSync(new URL('./Tooltip.tsx', import.meta.url), 'utf8');
    expect(tip).toMatch(/onCloseTips\(/);
    expect(tip).toMatch(/hoverMayOpen\(\)/);
  });
});
