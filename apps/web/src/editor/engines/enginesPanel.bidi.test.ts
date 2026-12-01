/** Settings › «מנועים»: every left-to-right run of an engine row is its own isolate inside the right-to-left paragraph. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { EngineInfo } from '@pulseframe/core';
import { EngineRow } from './EnginesPanel.tsx';

const info = {
  id: 'ffmpeg', title: { he: 'FFmpeg', en: 'FFmpeg' }, state: 'ready', version: '7.1.1', path: '/usr/bin/ffmpeg', problem: 'Unknown encoder libx265',
  licence: { name: 'LGPL-2.1+', url: 'https://ffmpeg.org/legal.html', readAt: '2026-11-20', note: { he: 'FFmpeg is licensed under the LGPL', en: 'FFmpeg is licensed under the LGPL' } },
} as unknown as EngineInfo;

describe('EngineRow bidi isolation', () => {
  it('wraps version, path, licence name, URL, date and printed text in dir=ltr isolates; the licence text is an auto isolate', () => {
    const html = renderToStaticMarkup(createElement('ul', null, createElement(EngineRow, { e: info, lang: 'he' })));
    for (const v of ['7.1.1', '/usr/bin/ffmpeg', 'LGPL-2.1+', 'https://ffmpeg.org/legal.html', '2026-11-20', 'Unknown encoder libx265']) {
      expect(html, v).toContain(`<bdi dir="ltr"`);
      expect(html, v).toMatch(new RegExp(`<bdi[^>]*dir="ltr"[^>]*>${v.replace(/[.+/]/g, '\\$&')}</bdi>`));
    }
    expect(html).toMatch(/class="pf-engines-note pf-engines-iso" dir="auto">FFmpeg is licensed under the LGPL/);
  });
});
