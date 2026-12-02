/**
 * The error bar's message (journey audit 2026-12-02). The bar is a flex row with space-between; the coded refusal was written as
 * three siblings (headline, a bare ": " text node, the detail), so the headline sat at one edge, a lone colon in the middle and the
 * detail at the other edge. The message is now ONE flex item beside the close button.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorMessage } from './ErrorBar.tsx';

const kids = (html: string) => {
  // the top-level children of the rendered fragment: element tags and bare text at depth 0
  const out: string[] = [];
  let depth = 0, text = '';
  for (const m of html.matchAll(/<\/?([a-z]+)[^>]*>|[^<]+/g)) {
    const tok = m[0];
    if (tok.startsWith('</')) { depth--; continue; }
    if (tok.startsWith('<')) { if (depth === 0) out.push(`<${m[1]}>`); if (!tok.endsWith('/>')) depth++; continue; }
    if (depth === 0 && tok.trim()) out.push(`text:${tok}`);
    text += tok;
  }
  return out;
};

describe('the error bar message', () => {
  it('a coded refusal (headline + detail) renders as one element, so the bar\'s space-between cannot pull the colon away', () => {
    const html = renderToStaticMarkup(createElement(ErrorMessage, { error: 'אין מקום פנוי ברצועה: הטווח תפוס', headline: 'אין מקום פנוי ברצועה', exportFailed: 'הייצוא נכשל', jobError: null }));
    expect(kids(html)).toEqual(['<span>']);
    expect(html).toContain('data-testid="error-headline"');
    expect(html).toContain('data-testid="error-detail"');
    expect(html.replace(/<[^>]+>/g, '')).toBe('אין מקום פנוי ברצועה: הטווח תפוס');
  });
  it('a plain error and a failed export are one element too', () => {
    expect(kids(renderToStaticMarkup(createElement(ErrorMessage, { error: 'משהו נכשל', headline: null, exportFailed: 'x', jobError: null })))).toEqual(['<span>']);
    const html = renderToStaticMarkup(createElement(ErrorMessage, { error: null, headline: null, exportFailed: 'הייצוא נכשל', jobError: 'disk full' }));
    expect(kids(html)).toEqual(['<span>']);
    expect(html.replace(/<[^>]+>/g, '')).toBe('הייצוא נכשל: disk full');
  });
});
