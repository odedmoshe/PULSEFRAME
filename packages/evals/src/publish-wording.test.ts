/**
 * Keeps the Hebrew wording of «פרסום» (packages/i18n/src/publish.ts) in step with the fixed English of core publishContract.ts:
 * every REST refusal is worded in Hebrew by its own pattern with a next step (a plural imperative), every pattern is used, every
 * issue, warning and job failure has its he/en string with the same placeholders, the same keys in both languages, no gendered
 * address (C17f), nothing called safe or approved, the outward act said plainly. W3 owns this file after the pre-pass.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLISH_API, PUBLISH_ISSUE_CODES, PUBLISH_JOB_FAILURES, PUBLISH_TERMS, PUBLISH_WARNING_CODES } from '@pulseframe/core';
import { HE_PUBLISH, PUBLISH_EN, PUBLISH_HE, PUBLISH_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const IMPERATIVE = /(עדכנו|בחרו|פתחו|חברו|הקלידו|בדקו|חכו|ייצאו|פרסמו|תקנו|הדביקו|התחברו|נסו|הגדירו|פנו|קצרו|הסירו|כתבו|צרו|בקשו|קראו)/;
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('publish wording', () => {
  it('every REST refusal is worded in Hebrew with a next step by its own pattern, and every pattern is used', () => {
    const used = new Set<RegExp>();
    for (const [k, r] of Object.entries(PUBLISH_API)) {
      const he = translateRefusal('he', r.message);
      expect(he && /[א-ת]/.test(he), k).toBe(true);
      expect(IMPERATIVE.test(he!), `${k}: says what to do next`).toBe(true);
      const own = HE_PUBLISH.find(([re]) => re.test(r.message));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(r.message)!));
    }
    expect(PUBLISH_REFUSAL_PATTERNS.filter((re) => !used.has(re)).map(String)).toEqual([]);
  });
  it('every issue, warning and failure has he and en with the same placeholders; issues and failures say what to do next', () => {
    expect(Object.keys(PUBLISH_EN).sort()).toEqual(Object.keys(PUBLISH_HE).sort());
    const keys = [...PUBLISH_ISSUE_CODES.map((c) => `publish.issue.${c}`), ...PUBLISH_WARNING_CODES.map((c) => `publish.warn.${c}`), ...Object.values(PUBLISH_JOB_FAILURES).map((r) => `publish.fail.${r.why}`)] as (keyof typeof PUBLISH_HE)[];
    for (const k of keys) {
      expect(PUBLISH_HE[k], k).toBeTruthy();
      expect(holes(PUBLISH_HE[k]), k).toEqual(holes(PUBLISH_EN[k]));
      if (!k.startsWith('publish.warn.')) expect(IMPERATIVE.test(PUBLISH_HE[k]), `${k}: next step`).toBe(true);
    }
  });
  it('plural, not gendered; nothing called safe, approved or verified by us; the outward act and the private default said plainly', () => {
    const he = Object.values(PUBLISH_HE).join('\n');
    expect(he).not.toMatch(/מחובר[ ת.]|מחוברת|את\/ה|בחר |לחץ |התחבר |בטוח|מאושר|מאומת/);
    expect(Object.values(PUBLISH_EN).join('\n')).not.toMatch(/\bsafe\b|\bapproved\b|\bverified\b/i);
    expect(PUBLISH_HE['publish.connect.callbackDone']).toBe('החיבור הצליח. אפשר לסגור את הלשונית');
    expect(PUBLISH_HE['publish.warn.publish_outward']).toContain('לא יכול לבטל');
    expect(PUBLISH_HE['publish.defaultPrivate']).toContain('«פרטי»');
  });
  it('YouTube\'s rows: each Hebrew line is marked a translation or a summary, or says the page was not read', () => {
    for (const [id, r] of Object.entries(PUBLISH_TERMS)) {
      if (r.kind === 'quote') expect(r.he, id).toContain('(תרגום');
      if (r.kind === 'summary') expect(r.he, id).toContain('סיכום');
      if (r.kind === 'not_read') expect(r.he, id).toContain('לא נקראו');
    }
  });
  it('every publish.* key the interface names exists in both languages', () => {
    const dir = path.resolve(import.meta.dirname, '../../../apps/web/src/editor/publish');
    const used = new Set<string>();
    for (const f of fs.readdirSync(dir).filter((n) => /\.tsx?$/.test(n) && !/test|testids/.test(n))) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/'(publish\.[a-zA-Z_.]+[a-zA-Z_])'/g)) used.add(m[1]!);
    for (const k of used) { expect(Object.keys(PUBLISH_HE), k).toContain(k); expect(Object.keys(PUBLISH_EN), k).toContain(k); }
  });
  it('every key has the same placeholders in he and en; the interface\'s own lines say what happened and what to do, with no gendered form', () => {
    for (const k of Object.keys(PUBLISH_HE) as (keyof typeof PUBLISH_HE)[]) expect(holes(PUBLISH_HE[k]), k).toEqual(holes(PUBLISH_EN[k]));
    for (const k of ['publish.notConnectedYet', 'publish.connect.notBuilt', 'publish.fail.unknown', 'publish.fail.cancelFailed', 'publish.thumbnail.failed', 'publish.progress.noUpdate'] as const) expect(IMPERATIVE.test(PUBLISH_HE[k]), `${k}: next step`).toBe(true);
    // a part the server does not have says so in words: never an endless wait, never a claim
    expect(PUBLISH_HE['publish.notConnectedYet']).toContain('שום דבר לא נשלח');
    expect(PUBLISH_EN['publish.notConnectedYet']).toContain('Nothing was sent');
    expect(PUBLISH_HE['publish.runsOnServer']).toContain('«ביטול»');
    const he = Object.values(PUBLISH_HE).join('\n');
    expect(he).not.toMatch(/\bתלחץ|\bלחצו על|\bהתחבר\b|\bחבר\b|\bאתה\b|\bאת\b|\bשלך\b/);
  });
});
