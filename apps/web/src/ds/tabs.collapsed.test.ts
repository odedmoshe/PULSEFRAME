/**
 * Collapsed tabs show icons only (the inspector's object tabs at 1536×864 and 1366×768). An icon with no word must say its name on
 * hover (UX_REDESIGN §3.4); before the visual audit of 2026-12-02 the collapsed tab carried only an aria-label, so a mouse user saw
 * eight unnamed icons. The open tabs keep their visible label and no duplicate title.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Tabs } from './Tabs.tsx';

const tabs = [{ id: 'clip', label: 'בסיסי', icon: createElement('svg') }, { id: 'speed', label: 'מהירות', icon: createElement('svg'), count: 2 }];
const render = (collapsed: boolean) => renderToStaticMarkup(createElement(Tabs, { tabs, value: 'clip', onChange: () => {}, label: 'מאפיינים', collapsed }));

describe('collapsed tabs name themselves on hover', () => {
  it('an icon-only tab has a title with its name', () => {
    const html = render(true);
    expect(html).toContain('title="בסיסי"');
    expect(html).toContain('title="מהירות"');
    expect(html).not.toContain('pf-tab-label');
  });
  it('a tab with its word shown has no title', () => {
    expect(render(false)).not.toContain('title=');
  });
});
