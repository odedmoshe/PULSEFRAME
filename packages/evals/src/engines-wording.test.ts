/**
 * Keeps the Hebrew wording of «מנועים» (packages/i18n/src/engines.ts) in step with the fixed English of core engineContract.ts: every
 * refusal of apply_engine_result and of the engine routes is worded in Hebrew by its own pattern with a next step (a plural
 * imperative), every pattern is used, every job failure and warning has a he/en string, nothing is called safe or checked by eye,
 * C18's wording of the custom command, and a refusal provoked through the real op.
 */
import { describe, expect, it } from 'vitest';
import { applyTransaction, createProject, ENGINE_API, ENGINE_JOB_FAILURES, ENGINE_OP_REFUSALS, ENGINE_WARNINGS, OpError } from '@pulseframe/core';
import { ENGINES_EN, ENGINES_HE, ENGINES_REFUSAL_PATTERNS, HE_ENGINES, translateRefusal } from '../../i18n/src/index.ts';

const SAMPLES: Record<string, string> = {
  notBuilt: ENGINE_OP_REFUSALS.notBuilt.message(), noRecord: ENGINE_OP_REFUSALS.noRecord.message(), noPrimary: ENGINE_OP_REFUSALS.noPrimary.message('wave'),
  thenKind: ENGINE_OP_REFUSALS.thenKind.message('video', 'replace a sound clip'), oneThen: ENGINE_OP_REFUSALS.oneThen.message(),
  replaceUnused: ENGINE_OP_REFUSALS.replaceUnused.message('ast_x1'), tooShort: ENGINE_OP_REFUSALS.tooShort.message('clp_x1', 120),
  ...Object.fromEntries(Object.entries(ENGINE_API).map(([k, v]) => [`api.${k}`, v.message])),
  linkRefused: ENGINE_JOB_FAILURES.linkRefused.message('127.0.0.1'),
};
const IMPERATIVE = /(הריצו|הוסיפו|בחרו|חכו|חדשו|תקנו|השתמשו|עדכנו|נסו|קצרו|צרו|בקשו|בדקו|פתחו|שימו|קראו|התקינו|תנו|הקטינו|כתבו|קודדו|שמרו|פנו|הגדילו)/;

describe('engines wording', () => {
  it('every refusal is worded in Hebrew with a next step by its own pattern, and every pattern is used', () => {
    const used = new Set<RegExp>();
    for (const [k, msg] of Object.entries(SAMPLES)) {
      const he = translateRefusal('he', msg);
      expect(he && /[א-ת]/.test(he), k).toBe(true);
      expect(IMPERATIVE.test(he!), `${k}: says what to do next`).toBe(true);
      const own = HE_ENGINES.find(([re]) => re.test(msg));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(msg)!));
    }
    for (const r of Object.values(ENGINE_OP_REFUSALS)) expect(r.hint.length).toBeGreaterThan(10);
    expect(translateRefusal('he', SAMPLES.tooShort!)).toContain('120');
    expect(ENGINES_REFUSAL_PATTERNS.filter((re) => !used.has(re)).map(String)).toEqual([]);
  });
  it('every job failure and warning has its he and en string; Hebrew failures say what to do next; the same keys in both languages', () => {
    expect(Object.keys(ENGINES_EN).sort()).toEqual(Object.keys(ENGINES_HE).sort());
    for (const r of Object.values(ENGINE_JOB_FAILURES)) {
      const k = `engines.fail.${r.why}` as keyof typeof ENGINES_HE;
      expect(ENGINES_HE[k], k).toBeTruthy();
      expect(IMPERATIVE.test(ENGINES_HE[k]), `${k}: next step`).toBe(true);
      expect(r.hint.length).toBeGreaterThan(10);
    }
    for (const r of Object.values(ENGINE_WARNINGS)) expect(ENGINES_HE[`engines.warn.${r.why}` as keyof typeof ENGINES_HE], r.why).toBeTruthy();
  });
  it('nothing is called safe, verified or seen; the result says nobody looked at it; the custom command is worded as C18 says', () => {
    const all = [...Object.values(ENGINES_HE), ...Object.values(ENGINES_EN)].join('\n');
    expect(all).not.toMatch(/בטוח(?!ן)|מאומת|\bsafe\b|\bverified\b/i);
    expect(ENGINES_HE['engines.unseen']).toContain('אף אחד עוד לא צפה');
    expect(ENGINES_HE['engines.custom']).toBe('פקודה משלכם — מצב מתקדם');
  });
  it('provoked for real: apply_engine_result refuses a file without an engine record in its own Hebrew words', () => {
    const doc = createProject({ id: 'p', name: 'p' });
    const asset = { kind: 'audio', name: 'a.wav', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: { value: '1', timescale: 1 }, audio: { sampleRate: 48000, channels: 1, codec: 'pcm' }, provenance: { origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' } };
    let err: unknown;
    try { applyTransaction(doc, [{ op: 'apply_engine_result', args: { assets: [asset], primary: 'wave' } }], { idSeed: 'w_', actor: 'test', allowInternal: true }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(OpError);
    expect((err as OpError).details.why).toBe('engine_no_record');
    const he = translateRefusal('he', (err as OpError).message);
    expect(he).toBe(HE_ENGINES[1]![1](HE_ENGINES[1]![0].exec((err as OpError).message)!));
  });
});
