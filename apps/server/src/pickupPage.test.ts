/** The phone's pickup page (pickup-page/*; ADR-0035; pickup-verify.md C2): its words, ids, policy and the C2 rules, read from the source. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PICKUP_PAGE_TITLE } from '@pulseframe/core';
import { PICKUP_EN, PICKUP_HE } from '../../../packages/i18n/src/pickup.ts';
import { loadPickupPage } from './pickup-page/index.ts';
import { PICKUP_PAGE_TESTIDS } from './pickup-page/testids.ts';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pickup-page');
const js = fs.readFileSync(path.join(dir, 'page.js'), 'utf8');
const html = fs.readFileSync(path.join(dir, 'page.html'), 'utf8');

describe('pickup page', () => {
  it('holds every pickup.page.* value verbatim in both languages', () => {
    const he = PICKUP_HE as Record<string, string>, en = PICKUP_EN as Record<string, string>;
    for (const k of Object.keys(he).filter((x) => x.startsWith('pickup.page.'))) {
      const lit = (s: string) => s.replace(/'/g, "\\'");
      expect({ k, he: js.includes(lit(he[k]!)), en: js.includes(lit(en[k]!)) }).toEqual({ k, he: true, en: true });
    }
  });
  it('carries every test id, the fixed title, and a CSP with exactly two sha256 sources; under 20 KB', () => {
    for (const id of Object.values(PICKUP_PAGE_TESTIDS)) expect({ id, ok: html.includes(`data-testid="${id}"`) }).toEqual({ id, ok: true });
    expect(html).toContain(`<title>${PICKUP_PAGE_TITLE}</title>`);
    const p = loadPickupPage();
    expect(p.csp.match(/'sha256-/g)?.length).toBe(2);
    expect(p.body.length).toBeLessThan(20 * 1024);
  });
  it('C2: strips the fragment before any request, never sets the title, never writes HTML, no external URL', () => {
    expect(js.indexOf("history.replaceState(null, '', '/')")).toBeGreaterThan(0);
    expect(js.indexOf("history.replaceState(null, '', '/')")).toBeLessThan(js.indexOf("fetch('/hello'"));
    expect(/document\.title|innerHTML|outerHTML|insertAdjacentHTML|localStorage|document\.cookie|https?:\/\//.test(js)).toBe(false);
  });
});
