import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { OpenWarningsView } from './OpenWarnings.tsx';
import { visibleEntries, type OpenWarningEntry } from './openWarnings.strings.ts';

const e = (jobId: string, at: string, actor = 'agent:builtin'): OpenWarningEntry => ({ jobId, projectId: 'p', type: 'capability', capabilityId: 'comfyui.x', actor, at, warning: { code: 'host_not_listed', he: 'האתר github.com לא ברשימה, והעבודה ממשיכה', en: 'github.com is not on the list; work continues' } });
const view = (lang: 'he' | 'en', entries: OpenWarningEntry[]) => renderToStaticMarkup(createElement(OpenWarningsView, { lang, entries, standing: [], onClear: () => {} }));

describe('OpenWarningsView', () => {
  it('lists what was done, by whom, when and the warning words, with a count and «ניקוי»', () => {
    const h = view('he', [e('b', '2026-12-01T10:00:00.000Z'), e('a', '2026-12-01T09:00:00.000Z', 'user:local')]);
    expect(h).toContain('אזהרות');
    expect(h).toContain('2 אזהרות');
    expect(h).toContain('האתר github.com לא ברשימה');
    expect(h).toContain('העוזר');
    expect(h).toContain('הבעלים');
    expect(h).toContain('ניקוי');
    expect(h.indexOf('2026')).toBeGreaterThan(-1);
    expect(h).not.toMatch(/approve|אשר/i); // no approval step
  });
  it('an empty list says so and offers no clear button; «ניקוי» hides what is older than the moment it was pressed', () => {
    const h = view('he', []);
    expect(h).toContain('open-warnings-empty');
    expect(h).not.toContain('open-warnings-clear');
    const all = [e('b', '2026-12-01T10:00:00.000Z'), e('a', '2026-12-01T09:00:00.000Z')];
    expect(visibleEntries(all, '2026-12-01T09:30:00.000Z').map((x) => x.jobId)).toEqual(['b']);
    expect(visibleEntries(all, null)).toHaveLength(2);
  });
});
