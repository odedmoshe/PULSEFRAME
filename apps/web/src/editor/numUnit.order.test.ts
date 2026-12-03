/**
 * Numbers with units read number first in Hebrew (design review D12; round 2 V6 of the visual audit): the number is isolated in .num and
 * the unit follows it outside the isolate (ds/util NumUnit / isolate). A whole «4.0 ש׳» inside one left-to-right .num puts the unit on
 * the right, where a Hebrew reader meets it first. Holds the places the screenshots showed, read as text.
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { NumUnit } from '../ds/util.tsx';

const src = (f: string) => readFileSync(new URL(f, import.meta.url), 'utf8');

describe('number first, unit after it, outside the number\'s isolate', () => {
  it('NumUnit puts the unit after the isolated number', () => {
    expect(renderToStaticMarkup(createElement(NumUnit, { value: '4.0', unit: 'ש׳' }))).toBe('<bdi><span class="num">4.0</span> ש׳</bdi>');
  });
  it('the frame rate, the clip time rows, the cut length while dragging and the ride bar\'s selection count', () => {
    expect(src('./InspectorProject.tsx')).toMatch(/<NumUnit value=\{\(rate\.num \/ rate\.den\)[^}]*\} unit=\{S\.fps\} \/>/);
    expect(src('./craft/ClipTimeRows.tsx')).not.toMatch(/className="num">\{(start|dur)\}/);
    expect(src('./CutChip.tsx')).not.toMatch(/cut-len-chip num/);
    expect(src('./RideBar.tsx')).not.toMatch(/<bdi className="num">\{s\.nSelected/);
  });
});
