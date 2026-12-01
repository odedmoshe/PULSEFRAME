/** The dialog trap's selector (util.tsx FOCUSABLE) names every natively focusable kind the dialogs use, the summary of a <details> included. */
import { describe, expect, it } from 'vitest';
import { FOCUSABLE } from './util.tsx';

describe('FOCUSABLE', () => {
  it('lists details > summary next to links, buttons and fields (a Tab from a summary stays in the trap\'s order)', () => {
    const parts = FOCUSABLE.split(',').map((x) => x.trim());
    expect(parts).toEqual(expect.arrayContaining(['a[href]', 'button', 'input', 'select', 'textarea', 'details > summary', '[tabindex]']));
  });
});
