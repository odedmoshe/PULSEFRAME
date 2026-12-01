/**
 * The phone's pickup page (ADR-0035; pickupContracts.ts §4 GET /): one self-contained HTML document the pickup door serves at
 * GET /. No build step: page.html, page.css and page.js (ES2017, no imports, no external URL, under 20 KB together) sit next to
 * this file; this module inlines the CSS and the script into the HTML's {{css}} and {{js}} slots and computes the
 * Content-Security-Policy from the sha256 of exactly the inlined blocks (the drop page's builder, with `media-src 'none'`):
 *   default-src 'none'; script-src 'sha256-…'; style-src 'sha256-…'; connect-src 'self'; img-src data:; media-src 'none';
 *   form-action 'none'; base-uri 'none'; frame-ancestors 'none'
 * LEAD PRE-PASS (complete). BUILDER W3 owns page.html, page.css, page.js and pickupPage.test.ts; this file and testids.ts are frozen.
 * The page's words are packages/i18n/src/pickup.ts `pickup.page.*` (the page holds each value verbatim; W3's test checks it).
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface PickupPage {
  body: Buffer;
  csp: string;
}
const sha = (s: string) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const lf = (s: string) => s.replace(/\r\n?/g, '\n');

/** Inlines the style and the script and writes the policy that allows exactly those two blocks. Pure. */
export function buildPickupPage(html: string, css: string, js: string): PickupPage {
  const style = lf(css), script = lf(js);
  if (!html.includes('{{css}}') || !html.includes('{{js}}')) throw new Error('page.html must hold the {{css}} and {{js}} slots');
  const doc = lf(html).replace('{{css}}', () => style).replace('{{js}}', () => script);
  const csp = `default-src 'none'; script-src ${sha(script)}; style-src ${sha(style)}; connect-src 'self'; img-src data:; media-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`;
  return { body: Buffer.from(doc, 'utf8'), csp };
}

let cached: PickupPage | null = null;
/** The page from the three files next to this module (read once). */
export function loadPickupPage(): PickupPage {
  if (cached) return cached;
  const dir = fileURLToPath(new URL('.', import.meta.url));
  const read = (n: string) => fs.readFileSync(`${dir}${n}`, 'utf8');
  cached = buildPickupPage(read('page.html'), read('page.css'), read('page.js'));
  return cached;
}
