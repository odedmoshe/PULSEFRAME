/**
 * Keeps the Hebrew of «עקבו אחרי הדמות» (packages/i18n/src/subject.ts HE_SUBJECT) in step with the fixed English of core
 * subjectContract.ts SUBJECT_REFUSALS and SUBJECT_ROUTE_REFUSALS: every sentence has its own pattern, says what to do next (a plural
 * imperative), every pattern is used; the strings have the same keys in he and en, plural Hebrew, nothing called good or checked.
 * W1: pictureOnly, cap and speedRefused are provoked through the real ops and their sentences get the Hebrew of their own pattern; the media
 * warning and the multicam dropped kind have words.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, FORMAT_KEYS_DROPPED, FORMAT_KEYS_KEPT_ON_MEDIA, FORMAT_REFRAME_WARNINGS, MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, OpError, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, SUBJECT_ROUTE_REFUSALS, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { en, he, HE_SUBJECT, SUBJECT_EN, SUBJECT_HE, translateRefusal } from '../../i18n/src/index.ts';

const SAMPLES: Record<string, { msg: string; hint: string }> = {
  notBuilt: { msg: SUBJECT_REFUSALS.notBuilt.message(), hint: SUBJECT_REFUSALS.notBuilt.hint },
  pictureOnly: { msg: SUBJECT_REFUSALS.pictureOnly.message(), hint: SUBJECT_REFUSALS.pictureOnly.hint },
  cap: { msg: SUBJECT_REFUSALS.cap.message(24_012, MAX_FORMAT_KEYS_TOTAL), hint: SUBJECT_REFUSALS.cap.hint },
  speedRefused: { msg: SUBJECT_REFUSALS.speedRefused.message(), hint: SUBJECT_REFUSALS.speedRefused.hint },
  'route.notBuilt': { msg: SUBJECT_ROUTE_REFUSALS.notBuilt.message(), hint: SUBJECT_ROUTE_REFUSALS.notBuilt.hint },
  'route.planTooLarge': { msg: SUBJECT_ROUTE_REFUSALS.planTooLarge.message(312, MAX_FORMAT_PLAN_OPS), hint: SUBJECT_ROUTE_REFUSALS.planTooLarge.hint },
  'route.badSubject': { msg: SUBJECT_ROUTE_REFUSALS.badSubject.message('ast_1'), hint: SUBJECT_ROUTE_REFUSALS.badSubject.hint },
};
const IMPERATIVE = /(בחרו|בטלו|קבעו|שנו|עקבו|החזירו|הגדילו|לחצו)/;

describe('subject wording', () => {
  it('every refusal is worded in Hebrew with a next step by its own pattern, and every pattern is used (route.cap shares the op\'s sentence)', () => {
    const used = new Set<RegExp>();
    for (const [k, { msg, hint }] of Object.entries(SAMPLES)) {
      const he = translateRefusal('he', msg);
      expect(he && /[א-ת]/.test(he), k).toBe(true);
      expect(IMPERATIVE.test(he!), `${k}: says what to do next`).toBe(true);
      const own = HE_SUBJECT.find(([re]) => re.test(msg));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(msg)!));
      expect(hint.length, k).toBeGreaterThan(10);
    }
    expect(SUBJECT_ROUTE_REFUSALS.cap.message(1, 2)).toBe(SUBJECT_REFUSALS.cap.message(1, 2));
    expect(translateRefusal('he', SAMPLES.cap!.msg)).toContain('24012');
    expect(HE_SUBJECT.filter(([re]) => !used.has(re)).map(([re]) => String(re))).toEqual([]);
  });
  it('he and en have the same keys, none empty, the placeholders match; every plan warning has words', () => {
    expect(Object.keys(SUBJECT_EN).sort()).toEqual(Object.keys(SUBJECT_HE).sort());
    const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(SUBJECT_HE) as (keyof typeof SUBJECT_HE)[]) {
      expect(SUBJECT_HE[k].trim().length, k).toBeGreaterThan(0);
      expect(holes(SUBJECT_EN[k]), k).toEqual(holes(SUBJECT_HE[k]));
    }
    for (const w of FORMAT_REFRAME_WARNINGS) expect(Object.hasOwn(SUBJECT_HE, `subject.warn.${w}`), w).toBe(true);
    expect(SUBJECT_HE['subject.follow']).toBe('עקבו אחרי הדמות');
    expect(SUBJECT_HE['subject.unseen']).toBe('המסגור חושב אוטומטית — עוד לא נבדק בעיניים');
  });
  it('nothing is called good, right, sharp, safe or verified; the Hebrew is plural; no face or model wording in version 1', () => {
    for (const s of [...Object.values(SUBJECT_HE), ...Object.values(SUBJECT_EN)]) {
      expect(/\b(safe|perfect|verified|good|sharp|AI|face|faces)\b|בטוח|מושלם|מדויק|בינה מלאכותית|פנים לבד/i.test(s), s).toBe(false);
      expect(/(^|\s)(בחר|בחרי|לחץ|לחצי|עקוב|עקבי|בטל|בטלי|מחק|מחקי)(\s|$)/.test(s), s).toBe(false);
    }
  });
});

describe.runIf(SUBJECT_OPS_BUILT)('subject wording through the real operations (W1)', () => {
  const R = { num: 30, den: 1 }, f = (k: number) => T.frameTime(k, R);
  let n = 0;
  const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `sw${n++}_`, actor: 'test', allowInternal });
  const refused = (fn: () => unknown): OpError => { try { fn(); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('not refused'); };
  const video = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' } };
  function setup() {
    let r = tx(createProject({ id: 'prj_sw', name: 'sw', frameRate: R }), [{ op: 'import_asset', args: { asset: video } }], true);
    const asset = r.results[0]!.output!.assetId as string;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(90) } }, { op: 'add_text', args: { text: 'שלום', start: f(0), duration: f(30) } }, { op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    return { doc: r.doc, picture: r.results[0]!.output!.clipId as string, title: r.results[1]!.output!.clipId as string, variantId: r.results[2]!.output!.variantId as string };
  }
  const keys = (count: number) => Array.from({ length: count }, (_, j) => ({ time: f(j), value: 0, easing: 'linear' }));
  const heOf = (e: OpError, key: 'pictureOnly' | 'cap' | 'speedRefused') => {
    const own = HE_SUBJECT.find(([re]) => re.test(e.message));
    expect(own, key).toBeTruthy();
    const words = translateRefusal('he', e.message)!;
    expect(words).toBe(own![1](own![0].exec(e.message)!));
    expect(IMPERATIVE.test(words), key).toBe(true);
    expect(e.hint).toBe(SUBJECT_REFUSALS[key].hint);
    return words;
  };
  it('pictureOnly (a title), cap (the document after the change) and speedRefused (speed_ramp, apply_speed_curve) come from the ops with their Hebrew', () => {
    const s = setup();
    heOf(refused(() => tx(s.doc, [{ op: 'set_variant_keyframes', args: { variantId: s.variantId, clipId: s.title, keys: { x: keys(1) } } }])), 'pictureOnly');
    const full = structuredClone(s.doc);
    for (let c = 0; c < MAX_FORMAT_KEYS_TOTAL / 2000; c++) full.variants[s.variantId]!.overrides[`clp_gone${c}`] = { keyframes: { x: keys(2000) as never } };
    const capped = heOf(refused(() => tx(full, [{ op: 'set_variant_keyframes', args: { variantId: s.variantId, clipId: s.picture, keys: { y: keys(3) } } }])), 'cap');
    expect(capped).toContain(String(MAX_FORMAT_KEYS_TOTAL + 3));
    const keyed = tx(s.doc, [{ op: 'set_variant_keyframes', args: { variantId: s.variantId, clipId: s.picture, keys: { x: keys(2) } } }]).doc;
    heOf(refused(() => tx(keyed, [{ op: 'speed_ramp', args: { clipId: s.picture, from: 1, to: 2 } }])), 'speedRefused');
    heOf(refused(() => tx(keyed, [{ op: 'apply_speed_curve', args: { clipId: s.picture, preset: 'hero' } }])), 'speedRefused');
  });
  it('the media warning and the multicam dropped kind have words in both languages', () => {
    expect(SUBJECT_HE[`subject.warn.${FORMAT_KEYS_KEPT_ON_MEDIA}` as keyof typeof SUBJECT_HE]).toMatch(/[א-ת]/);
    expect(SUBJECT_EN[`subject.warn.${FORMAT_KEYS_KEPT_ON_MEDIA}` as keyof typeof SUBJECT_EN].length).toBeGreaterThan(10);
    expect((he as Record<string, string>)[`multicam.dropped.${FORMAT_KEYS_DROPPED}`]).toMatch(/[א-ת]/);
    expect((en as Record<string, string>)[`multicam.dropped.${FORMAT_KEYS_DROPPED}`]!.length).toBeGreaterThan(5);
  });
});
