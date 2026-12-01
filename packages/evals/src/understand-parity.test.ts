/**
 * Node and Chromium give the same answers for «מה יש בקליפ»'s pure functions (wave 8 understand, W1; the search proof's S3 precedent,
 * verify C13: understandSpans and searchNotes, never producerId). core is bundled for the browser by the esbuild that tsx ships and run
 * in headless Chromium on the very inputs Node's run gets (the synthetic fixture of understand-proof.core.ts, labelled TEST DOUBLE).
 * A Chromium that cannot start is a failure here, not a skip.
 */
import { createRequire } from 'node:module';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { understandSpans } from '@pulseframe/core';
import { UNDERSTAND_PARITY_QUERIES, understandParityJson, understandProofFixture } from './understand-proof.core.ts';

const SPAN_CASES: [number[], number, { num: number; den: number } | null, { densitySeconds: number; minSpanSeconds: number; framesPerSpan: number }][] = [
  [[150, 270], 750, { num: 30, den: 1 }, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 1 }],
  [[150, 270], 750, { num: 30, den: 1 }, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 3 }],
  [[610, 30, 45, 60, 600, 45, 0, 750], 750, { num: 30000, den: 1001 }, { densitySeconds: 30, minSpanSeconds: 2, framesPerSpan: 4 }],
  [Array.from({ length: 39 }, (_, k) => (k + 1) * 30), 1200, { num: 24000, den: 1001 }, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 3 }],
  [[], 200_000, { num: 1, den: 1 }, { densitySeconds: 10, minSpanSeconds: 0, framesPerSpan: 2 }],
  [[], 1, null, { densitySeconds: 10, minSpanSeconds: 2, framesPerSpan: 3 }],
];
let browser: Browser;
let bundle = '';
beforeAll(async () => {
  const esbuild = createRequire(createRequire(import.meta.url).resolve('tsx'))('esbuild') as { build(o: unknown): Promise<{ outputFiles: { text: string }[] }> };
  const r = await esbuild.build({ stdin: { contents: "export { understandSpans, searchNotes } from '@pulseframe/core';", resolveDir: import.meta.dirname, loader: 'ts' }, bundle: true, format: 'iife', globalName: 'PFUnderstand', platform: 'browser', write: false, logLevel: 'error' });
  bundle = r.outputFiles[0]!.text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

describe('Node and Chromium agree (understandSpans, searchNotes)', () => {
  it('the same spans and the same notes moments, byte for byte', async () => {
    const page = await browser.newPage();
    await page.addScriptTag({ content: bundle });
    const f = understandProofFixture();
    const nodeSpans = SPAN_CASES.map((c) => JSON.stringify(understandSpans(...c)));
    const nodeSearch = understandParityJson(f);
    const web = await page.evaluate(({ cases, doc, notes, queries }) => {
      const pf = (globalThis as unknown as { PFUnderstand: { understandSpans: (...a: unknown[]) => unknown; searchNotes: (...a: unknown[]) => unknown } }).PFUnderstand;
      const map = new Map(notes);
      return {
        spans: cases.map((c) => JSON.stringify(pf.understandSpans(...c))),
        search: queries.map((q) => JSON.stringify(pf.searchNotes(doc, map, q, { lang: /[א-ת]/.test(q) ? 'he' : 'en', limit: 30 }))),
      };
    }, { cases: SPAN_CASES, doc: JSON.parse(JSON.stringify(f.doc)), notes: [...f.notes.entries()], queries: [...UNDERSTAND_PARITY_QUERIES] });
    await page.close();
    expect(web.spans).toEqual(nodeSpans);
    expect(web.search).toEqual(nodeSearch);
    // the comparison proves little if nothing is found
    expect(nodeSearch.filter((j) => j !== '[]').length).toBeGreaterThanOrEqual(10);
  }, 120_000);
});
