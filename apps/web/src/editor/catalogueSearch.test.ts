/**
 * The search box of the Effects, Transitions and Looks drawers (journey audit 2026-12-02) said «חיפוש בקבצים…» / "Search files…",
 * the media drawer's words, though it searches effects by name. It now has its own words.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHROME_STRINGS } from './chrome.strings.ts';

describe('the catalogue drawers\' search box', () => {
  it('names what it searches, in both languages, and the drawer uses those words', () => {
    expect(CHROME_STRINGS.he.catSearch).toBe('חיפוש לפי שם…');
    expect(CHROME_STRINGS.en.catSearch).toBe('Search by name…');
    const src = fs.readFileSync(path.join(import.meta.dirname, 'Library.tsx'), 'utf8');
    expect(src).toMatch(/placeholder=\{S\.catSearch\} aria-label=\{S\.catSearch\} data-testid="catalogue-search"/);
  });
});

describe('the catalogue rows', () => {
  it('show one name, in the interface language (the other is a search alias only)', () => {
    const src = fs.readFileSync(path.join(import.meta.dirname, 'Library.tsx'), 'utf8');
    expect(src).not.toMatch(/pf-bw-rowAlt/);
    expect(src).toMatch(/<span className="pf-bw-rowName" lang=\{lang\}>\{i\.name\[lang\]\}<\/span>/);
  });
});
