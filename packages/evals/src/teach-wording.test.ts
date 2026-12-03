/**
 * Keeps the Hebrew wording of «למדו אותי פעם אחת» (packages/i18n/src/teach.ts HE_TEACH) in step with the fixed English of core
 * lessonContract.ts LESSON_REFUSALS and LESSON_API_REFUSALS: every sentence is worded in Hebrew with a next step, by its own
 * pattern, and every pattern is used. Also: both languages have the same keys, every part kind, not-learned reason and window
 * stop is worded, the Hebrew is plural, and nothing calls the result right or matched. W1: every refusal of apply_lesson but
 * notBuilt is provoked through the op itself, and its message is the one worded here; the per-clip `no_sound` row says the English
 * of teach.skip.no_sound.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, DERIVE_LEFT_OUT, LESSON_API_REFUSALS, LESSON_LIMITS, LESSON_OPS_BUILT, LESSON_PART_ORDER, LESSON_REFUSALS, NOT_LEARNED_WHY, OpError, planApplyLesson, WINDOW_STOPS } from '@pulseframe/core';
import { dictionaries, HE_TEACH, TEACH_EN, TEACH_HE, TEACH_REFUSAL_PATTERNS, translateRefusal } from '../../i18n/src/index.ts';

const R = LESSON_REFUSALS;
const SAMPLES: Record<keyof typeof LESSON_REFUSALS, string> = {
  notBuilt: R.notBuilt.message(),
  tooBig: R.tooBig.message(2002),
  tooManySteps: R.tooManySteps.message(65),
  duplicatePart: R.duplicatePart.message('gain'),
  sourceIsTarget: R.sourceIsTarget.message('clp_a'),
  targetNotFound: R.targetNotFound.message('clp_x'),
  notStepOp: R.notStepOp.message('add_person'),
  wrongPart: R.wrongPart.message('set_clip_gain', 'look'),
  literalClip: R.literalClip.message('set_clip_gain'),
  unknownArg: R.unknownArg.message('set_clip_gain', 'extra'),
  neverCarried: R.neverCarried.message('update_text', 'text'),
  unknownBinding: R.unknownBinding.message('set_clip_gain', '$dur'),
  badBinding: R.badBinding.message('trim_clip', 'to', '{"$edge":"start"|"end","by":<time>}'),
  unboundRef: R.unboundRef.message('update_effect', 'fx9'),
  fontNotInCatalogue: R.fontNotInCatalogue.message('Noa Handwriting'),
  nothing: R.nothing.message(),
};
const API = { notBuilt: LESSON_API_REFUSALS.notBuilt.message(), ownerRequired: LESSON_API_REFUSALS.ownerRequired.message(), agentRefused: LESSON_API_REFUSALS.agentRefused.message() };

describe('teach wording', () => {
  it('every refusal is worded in Hebrew with a next step, by its own pattern, and every pattern is used', () => {
    const used = new Set<RegExp>();
    for (const [k, msg] of [...Object.entries(SAMPLES), ...Object.entries(API).map(([k, m]) => [`api.${k}`, m])] as [string, string][]) {
      const he = translateRefusal('he', msg);
      expect(he, k).toBeTruthy();
      expect(/[א-ת]/.test(he!), k).toBe(true);
      expect(he!.includes('. ') || he!.includes('; '), `${k}: says what to do next`).toBe(true);
      const own = HE_TEACH.find(([re]) => re.test(msg));
      expect(own, `${k}: has its own pattern`).toBeTruthy();
      used.add(own![0]);
      expect(he, `${k}: no earlier pattern answers it`).toBe(own![1](own![0].exec(msg)!));
    }
    for (const k of Object.keys(R) as (keyof typeof R)[]) expect(R[k].hint.length, k).toBeGreaterThan(10);
    expect(TEACH_REFUSAL_PATTERNS.filter((re) => !used.has(re)).map(String)).toEqual([]);
    expect(SAMPLES.tooBig).toContain(String(LESSON_LIMITS.opRuns));
  });
  it('both languages have the same keys; every part kind, reason, stop and error code is worded', () => {
    expect(Object.keys(TEACH_EN).sort()).toEqual(Object.keys(TEACH_HE).sort());
    for (const lang of ['he', 'en'] as const) {
      const d = dictionaries[lang] as Record<string, string>;
      for (const k of LESSON_PART_ORDER) expect(d[`teach.part.${k}`], `${lang} part ${k}`).toBeTruthy();
      for (const k of [...NOT_LEARNED_WHY, ...DERIVE_LEFT_OUT]) expect(d[`teach.why.${k}`], `${lang} why ${k}`).toBeTruthy();
      for (const k of WINDOW_STOPS) expect(d[`teach.stop.${k}`], `${lang} stop ${k}`).toBeTruthy();
      for (const k of [LESSON_API_REFUSALS.notBuilt.code, LESSON_API_REFUSALS.agentRefused.code]) expect(d[`error.code.${k}`], `${lang} ${k}`).toBeTruthy();
      expect(d['op.apply_lesson'], lang).toBeTruthy();
      expect(d['cmd.teachApply'], lang).toBeTruthy();
    }
    expect(TEACH_HE['teach.chipMany']).toBe('למדתי {n} שלבים מהקליפ הזה · החילו גם על…');
    expect(TEACH_HE['teach.allOnTrack']).toBe('כל הקליפים במסלול');
  });
  it('integration (ADR-0036): the owner-only refusals describe GUARDED mode truthfully with the next step (open mode in Settings › Access, or the owner\'s window); nothing narrows the editor to one kind of film', () => {
    const he = dictionaries.he as Record<string, string>, en = dictionaries.en as Record<string, string>;
    for (const [lang, d, guarded, settings] of [['he', he, 'במצב מוגן', 'הגדרות › גישה'], ['en', en, 'guarded mode', 'Settings › Access']] as const) {
      const line = d['error.code.lesson_owner_only']!;
      expect(line, lang).toContain(guarded);
      expect(line, lang).not.toMatch(/^(רק בעלי הפרויקט|Only the project owner)/);
    }
    for (const r of [LESSON_API_REFUSALS.ownerRequired, LESSON_API_REFUSALS.agentRefused]) {
      expect(`${r.message()} ${r.hint}`, r.code).toMatch(/guarded mode/);
      expect(r.hint, r.code).toContain('Settings › Access');
      const said = translateRefusal('he', r.message())!;
      expect(said, r.code).toContain('במצב מוגן');
      expect(said, r.code).toContain('הגדרות › גישה');
    }
    for (const d of [he, en]) for (const [k, v] of Object.entries(d)) if (k.startsWith('teach.')) expect(v, k).not.toMatch(/כל הסרט|whole film|סרט אוטומטי|automatic film/);
  });
  it('plural Hebrew, no gendered imperative; nothing is called right, matched, verified or AI', () => {
    for (const v of Object.values(TEACH_HE)) {
      expect(/(^|\s)(בחר|בחרי|לחץ|לחצי|החל|החילי|פתח|פתחי|בטל|בטלי)(\s|$)/.test(v), v).toBe(false);
      expect(/מושלם|מדויק|בינה מלאכותית|מאומת/.test(v), v).toBe(false);
    }
    for (const v of Object.values(TEACH_EN)) expect(/\b(perfect|correct|verified|matched|AI)\b/i.test(v), v).toBe(false);
  });
  it.runIf(LESSON_OPS_BUILT)('every refusal but notBuilt is provoked through apply_lesson itself, worded in Hebrew; the no_sound row says teach.skip.no_sound', () => {
    const f = (n: number) => T.frameTime(n, { num: 30, den: 1 });
    const made = applyTransaction(createProject({ id: 'prj_tw', name: 'tw' }), [{ op: 'add_text', args: { text: 'a', start: f(0), duration: f(30) } }, { op: 'add_text', args: { text: 'b', start: f(30), duration: f(30) } }], { idSeed: 'tw_', actor: 'user:local' });
    const [a, b] = made.results.map((r) => r.output!.clipId as string) as [string, string];
    const slot = { $slot: 'clip' };
    const gain = (k: string, x: Record<string, unknown> = {}) => ({ key: k, kind: 'gain', steps: [{ op: 'set_clip_gain', args: { clipId: slot, gain: 1, ...x } }] });
    const lesson = (parts: unknown[], targets = [b]) => ({ sourceClipId: a, targets, parts });
    const provoke: Record<Exclude<keyof typeof LESSON_REFUSALS, 'notBuilt'>, unknown> = {
      tooBig: lesson([{ key: 'g', kind: 'gain', steps: Array.from({ length: 11 }, () => gain('x').steps[0]) }], Array.from({ length: 182 }, (_, i) => `clp_${i}`)),
      tooManySteps: lesson(Array.from({ length: 5 }, (_, i) => ({ key: `g${i}`, kind: 'gain', steps: Array.from({ length: 13 }, () => gain('x').steps[0]) }))),
      duplicatePart: lesson([gain('g'), gain('g')]),
      sourceIsTarget: lesson([gain('g')], [a]),
      targetNotFound: lesson([gain('g')], ['clp_none']),
      notStepOp: lesson([{ key: 'g', kind: 'gain', steps: [{ op: 'add_person', args: { name: 'x' } }] }]),
      wrongPart: lesson([{ key: 'g', kind: 'look', steps: gain('x').steps }]),
      literalClip: lesson([{ key: 'g', kind: 'gain', steps: [{ op: 'set_clip_gain', args: { clipId: b, gain: 1 } }] }]),
      unknownArg: lesson([gain('g', { extra: 1 })]),
      neverCarried: lesson([{ key: 't', kind: 'title', steps: [{ op: 'update_text', args: { clipId: slot, text: 'x' } }] }]),
      unknownBinding: lesson([gain('g', { gain: { $dur: f(1) } })]),
      badBinding: lesson([{ key: 't', kind: 'trim', steps: [{ op: 'trim_clip', args: { clipId: slot, edge: 'start', to: f(1) } }] }]),
      unboundRef: lesson([{ key: 'e', kind: 'effect', steps: [{ op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, enabled: false } }] }]),
      fontNotInCatalogue: lesson([{ key: 't', kind: 'title', steps: [{ op: 'update_text', args: { clipId: slot, style: { fontFamily: 'Noa Handwriting' } } }] }]),
      nothing: lesson([{ key: 'g', kind: 'gain', steps: [{ op: 'set_clip_gain', args: { clipId: { $slot: 'sound' }, gain: 1 } }] }]),
    };
    for (const [k, args] of Object.entries(provoke)) {
      let err: OpError | null = null;
      try { applyTransaction(made.doc, [{ op: 'apply_lesson', args: args as Record<string, unknown> }], { idSeed: 'p_', actor: 'user:local' }); } catch (e) { if (e instanceof OpError) err = e; else throw e; }
      const row = LESSON_REFUSALS[k as keyof typeof LESSON_REFUSALS];
      expect([k, err?.code], k).toEqual([k, row.code]);
      expect(err!.hint, k).toBe(row.hint);
      const he = translateRefusal('he', err!.message);
      expect(he && /[א-ת]/.test(he), `${k}: ${err!.message}`).toBe(true);
    }
    const skip = planApplyLesson(made.doc, provoke.nothing as never).skipped[0]!;
    expect(skip.code).toBe('no_sound');
    expect(skip.message).toBe(TEACH_EN['teach.skip.no_sound'].replace(/^T/, 't'));
  });
});
