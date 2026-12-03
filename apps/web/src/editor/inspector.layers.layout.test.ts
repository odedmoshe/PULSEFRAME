/**
 * «שכבות» (the layer moves of the selected clip) scrolls with the tab it is shown under. Mounted as a sibling of the object's tabs in
 * the clip panel (a flex column with overflow hidden, inspector.css), the open block kept its full height (≈ 140 px) and squeezed the
 * scrolling tab panel above it: at 1280×720 the colour tab had 136 px left, and the curve graph's points lay under the layers block,
 * so a press on a visible-looking point went to the block (proof:grade G12, 2026-12-02: "the drag made 0 commits"). There is no DOM in
 * the unit tests, so this reads the source; proof:grade G12 drags a curve point in a real browser.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const inspector = fs.readFileSync(path.join(import.meta.dirname, 'Inspector.tsx'), 'utf8');
const object = fs.readFileSync(path.join(import.meta.dirname, 'InspectorObject.tsx'), 'utf8');

describe('the layers block in the inspector', () => {
  it('is not a fixed-height sibling of the scrolling tab panels in the clip panel', () => {
    expect(inspector.match(/<LayersBlock \/>/g)).toHaveLength(1);
    expect(inspector).toMatch(/<ObjectPanels [^\n]*\n\s*tail=\{<LayersBlock \/>\} \/>/);
  });
  it('is drawn inside the shown tab panel (the last one in the all-tools view), once', () => {
    const panels = object.slice(object.indexOf('function panels('));
    expect(panels.slice(0, panels.indexOf('\n  }\n'))).toMatch(/\(flat \? id === tabs\.at\(-1\) : id === tab\) && tail/);
  });
});
