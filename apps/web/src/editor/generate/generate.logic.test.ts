import { describe, expect, it } from 'vitest';
import { GEN_LIMITS, type GenerateEstimateAnswer, type GeneratorStateView } from '@pulseframe/core';
import { dictionaries } from '@pulseframe/i18n';
import { AI_TABS, PROCESSING_TABS, defaultTab } from '../aiTools.recheck.ts';
import { applyBody, candidateState, choosable, defaultService, estimateView, failureText, limitsBody, nextIndex, priceReadLine, readyCount, replaceTarget, requestOf, runBlock, servicesFor, stageLabel, termLine, type CreateForm } from './generate.logic.ts';
import { GEN_STRINGS, gs } from './generate.strings.ts';

// LABELLED STAND-INS: shapes of the contract (generateContract.ts), made here; no service exists behind them.
const model = { id: 'm1', label: 'Model 1', tasks: ['image', 'image-edit'] as const, sizes: ['1024x1024', '2048x2048'], price: { usd: 0.0504, unit: 'image', readAt: '2026-12-01', source: 'stand-in', confirmed: false, stale: false }, watermark: 'synthid' as const };
const svc = (over: Partial<GeneratorStateView> = {}): GeneratorStateView => ({ id: 'gemini', name: { he: 'Gemini', en: 'Gemini' }, where: 'cloud', state: 'ready', keySource: 'generate', keyAddedAt: null, next: null, models: [{ ...model, tasks: [...model.tasks] }], terms: [], wireStatus: 'documented-unverified', cancel: 'x', ...over });
const form = (over: Partial<CreateForm> = {}): CreateForm => ({ task: 'image', prompt: 'a boat', service: 'gemini', model: 'm1', size: '1024x1024', candidates: 2, inputAssetId: '', ...over });
const est = (over: Partial<GenerateEstimateAnswer> = {}): GenerateEstimateAnswer => ({ service: 'gemini', model: 'm1', task: 'image', candidates: 2, cents: 12, basis: 'price-table', priceReadAt: '2026-12-01T00:00:00Z', priceStale: false, limits: { perRequestCents: 100, monthlyCents: 500 }, overLimit: null, sent: [], sentLine: { he: 'נשלח ל־Gemini: הטקסט בלבד', en: 'Sent to Gemini: the words only' }, lines: [], wireStatus: 'documented-unverified', ...over });
const ctx = (over: Partial<Parameters<typeof runBlock>[1]> = {}): Parameters<typeof runBlock>[1] => ({ form: form(), service: svc(), estimate: est(), estimating: false, running: false, sending: false, ...over });

describe('the tabs', () => {
  it('«יצירה» is the FIFTH tab and first; the four processing tabs keep their order', () => {
    expect(AI_TABS).toEqual(['create', 'image', 'video', 'sound', 'captions']);
    expect(PROCESSING_TABS).toEqual(['image', 'video', 'sound', 'captions']);
  });
  it('the default tab keeps today\'s choice, and is «יצירה» only when no processing tab has tools', () => {
    expect(defaultTab({ image: false, video: true, sound: true, captions: false })).toBe('video');
    expect(defaultTab({ image: true, video: false, sound: false, captions: false })).toBe('image');
    expect(defaultTab({ image: false, video: false, sound: false, captions: false })).toBe('create');
  });
  it('the count is the services ready, not the tools', () => {
    expect(readyCount(null)).toBe(0);
    expect(readyCount([svc(), svc({ id: 'b', state: 'not_connected' }), svc({ id: 'c' })])).toBe(2);
  });
});

describe('services and the request', () => {
  it('lists only services that can do the task and are built; a ready one first', () => {
    const l = [svc({ id: 'a', state: 'not_connected' }), svc({ id: 'b' }), svc({ id: 'c', state: 'not_built' }), svc({ id: 'd', models: [] })];
    expect(servicesFor(l, 'image').map((s) => s.id)).toEqual(['a', 'b']);
    expect(defaultService(l, 'image')?.id).toBe('b');
  });
  it('builds the body from the form: trimmed words, 1–4 candidates, the picture only for a change', () => {
    expect(requestOf(form({ prompt: '  a boat  ', candidates: 9 }))).toEqual({ service: 'gemini', model: 'm1', task: 'image', prompt: 'a boat', candidates: 4, size: '1024x1024' });
    expect(requestOf(form({ prompt: '   ' }))).toBeNull();
    expect(requestOf(form({ task: 'image-edit' }))).toBeNull();
    expect(requestOf(form({ task: 'image-edit', inputAssetId: 'a1' }), 'k1')).toMatchObject({ task: 'image-edit', inputAssetId: 'a1', idempotencyKey: 'k1' });
  });
});

describe('why «יצירה עכשיו» is blocked (never a silent dead button)', () => {
  it('runs only with words, a ready service, a shown estimate with a known price, inside the limits', () => {
    expect(runBlock('he', ctx())).toBeNull();
    expect(runBlock('he', ctx({ form: form({ prompt: '' }) }))?.code).toBe('prompt');
    expect(runBlock('he', ctx({ form: form({ task: 'image-edit' }) }))?.code).toBe('input');
    expect(runBlock('he', ctx({ estimate: null, estimating: true }))?.code).toBe('estimate');
    expect(runBlock('he', ctx({ running: true }))?.code).toBe('busy');
    expect(runBlock('he', ctx({ sending: true }))?.code).toBe('sending');
  });
  it('says the price is not known (generate.priceUnknown) and does not offer the request', () => {
    const b = runBlock('he', ctx({ estimate: est({ cents: null, basis: 'unknown' }) }))!;
    expect(b.code).toBe('price_unknown');
    expect(b.text).toBe(dictionaries.he['generate.priceUnknown']);
  });
  it('names the limit the estimate would pass, with its figure', () => {
    const b = runBlock('he', ctx({ estimate: est({ cents: 120, overLimit: 'per_request' }) }))!;
    expect(b.code).toBe('over_limit');
    expect(b.text).toContain('100');
    expect(runBlock('en', ctx({ estimate: est({ overLimit: 'monthly' }) }))!.text).toContain('500');
  });
  it('a service that is not connected says its next step', () => {
    const b = runBlock('he', ctx({ service: svc({ state: 'not_connected', next: { he: 'הדביקו מפתח', en: 'Paste a key' } }) }))!;
    expect(b.code).toBe('not_connected');
    expect(b.text).toContain('הדביקו מפתח');
  });
});

describe('the estimate lines', () => {
  it('shows the server\'s figure, the read date, the sent line and the limits; the stale sentence replaces the read one', () => {
    const v = estimateView('he', est());
    expect(v.price).toBe('משוער: 12 סנט');
    expect(v.sent).toBe('נשלח ל־Gemini: הטקסט בלבד');
    expect(v.limits).toContain('100');
    expect(priceReadLine('he', est())).toBe('המחיר נקרא ב־2026-12-01');
    expect(priceReadLine('he', est({ priceStale: true }))).toBe('המחיר נקרא ב־2026-12-01 וייתכן שהשתנה');
    expect(priceReadLine('en', est({ priceReadAt: null }))).toBeNull();
    expect(estimateView('he', est({ cents: null })).price).toBeNull();
    expect(estimateView('he', est({ priceStale: true })).stale).toBe(true);
  });
  it('the limits line says «בלי מגבלה חודשית» when the owner cleared it', () => {
    expect(estimateView('he', est({ limits: { perRequestCents: 100, monthlyCents: null } })).limits).toContain('בלי מגבלה חודשית');
  });
});

describe('the job row words', () => {
  it('names each state and its failure with the next step from the dictionary', () => {
    expect(stageLabel('he', { state: 'sending', stage: 'waiting' })).toBe(dictionaries.he['generate.stage.waiting']);
    expect(stageLabel('he', { state: 'held', stage: null })).toBe(dictionaries.he['generate.stage.held']);
    expect(failureText('he', { code: 'provider_no_credit', message: 'm', hint: 'h' })).toBe(dictionaries.he['generate.fail.provider_no_credit']);
    expect(failureText('en', { code: 'answer_unknown', message: 'm', hint: 'h' })).toBe(dictionaries.en['generate.fail.answer_unknown']);
  });
});

describe('the candidates strip keys', () => {
  it('arrows follow the page direction and stay inside the strip', () => {
    expect(nextIndex('ArrowLeft', 0, 3, true)).toBe(1);
    expect(nextIndex('ArrowRight', 1, 3, true)).toBe(0);
    expect(nextIndex('ArrowRight', 0, 3, false)).toBe(1);
    expect(nextIndex('ArrowRight', 2, 3, false)).toBe(2);
    expect(nextIndex('End', 0, 3, true)).toBe(2);
    expect(nextIndex('x', 0, 3, true)).toBeNull();
  });
  it('an applied, dismissed or collected candidate cannot be chosen again', () => {
    const c = { index: 0, of: 2, kind: 'image' as const, contentHash: 'h', bytes: 1, mimeType: 'image/png', w: 1, h: 1, appliedAssetId: null, dismissed: false, url: '/u', keepUntil: 'x' };
    expect(choosable(c)).toBe(true);
    expect(candidateState({ ...c, appliedAssetId: 'a' })).toBe('applied');
    expect(choosable({ ...c, dismissed: true })).toBe(false);
    expect(candidateState({ ...c, url: null })).toBe('gone');
  });
});

describe('where a choice lands', () => {
  const ph = { value: '45', timescale: 30 };
  it('«בחירה» is at the playhead on a NEW track, 3 seconds for a still, exact rational time', () => {
    expect(applyBody('timeline', 1, { playhead: ph, sequenceId: 's1' })).toEqual({ candidate: 1, sequenceId: 's1', place: { start: ph, duration: { value: '3', timescale: 1 } } });
  });
  it('«לספרייה בלבד» has neither place nor replace; replace names the clip', () => {
    expect(applyBody('library', 0, { playhead: ph })).toEqual({ candidate: 0 });
    expect(applyBody('replace', 0, { playhead: ph, replaceClipId: 'c1' })).toEqual({ candidate: 0, replaceClipId: 'c1' });
    expect(() => applyBody('replace', 0, { playhead: ph })).toThrow();
  });
  it('only a selected media clip of a still picture can be replaced', () => {
    const doc = { assets: { a1: { id: 'a1', kind: 'image', name: 'x' }, v1: { id: 'v1', kind: 'video', name: 'y' } } } as never;
    expect(replaceTarget(doc, { id: 'c1', type: 'media', assetId: 'a1' })).toEqual({ clipId: 'c1', assetId: 'a1' });
    expect(replaceTarget(doc, { id: 'c2', type: 'media', assetId: 'v1' })).toBeNull();
    expect(replaceTarget(doc, { id: 'c3', type: 'caption' })).toBeNull();
    expect(replaceTarget(doc, undefined)).toBeNull();
  });
});

describe('the limits form', () => {
  it('sends whole cents; «בלי מגבלה חודשית» sends null; nonsense is refused with the reason', () => {
    expect(limitsBody('he', { perRequest: '150', monthly: '900', noMonthly: false })).toEqual({ ok: true, body: { perRequestCents: 150, monthlyCents: 900 } });
    expect(limitsBody('he', { perRequest: '150', monthly: '', noMonthly: true })).toEqual({ ok: true, body: { perRequestCents: 150, monthlyCents: null } });
    for (const bad of [{ perRequest: '0', monthly: '1', noMonthly: false }, { perRequest: '1.5', monthly: '1', noMonthly: false }, { perRequest: String(GEN_LIMITS.maxPerRequestCents + 1), monthly: '1', noMonthly: false }, { perRequest: '5', monthly: 'x', noMonthly: false }]) {
      const r = limitsBody('he', bad);
      expect(r.ok).toBe(false);
    }
  });
  it('terms are shown verbatim, or «לבדיקה: …» when marked to check', () => {
    expect(termLine('he', { text: 'Do not misuse', verify: false })).toBe('Do not misuse');
    expect(termLine('he', { text: 'Do not misuse', verify: true })).toBe('לבדיקה: Do not misuse');
  });
});

describe('strings', () => {
  it('the layout strings have Hebrew and English for every key, and no gendered address', () => {
    expect(Object.keys(GEN_STRINGS.en).sort()).toEqual(Object.keys(GEN_STRINGS.he).sort());
    for (const [k, v] of Object.entries(GEN_STRINGS.he)) { expect(v.trim(), k).not.toBe(''); expect(v, k).not.toMatch(/\b(?:הקלד|בחר|לחץ|לחצי|הקלידי|בחרי)\b/); }
    for (const [k, v] of Object.entries(GEN_STRINGS.en)) expect(v.trim(), k).not.toBe('');
  });
  it('the slots of both languages match', () => {
    const slots = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of Object.keys(GEN_STRINGS.he) as (keyof typeof GEN_STRINGS.he)[]) expect(slots(GEN_STRINGS.en[k]), k).toEqual(slots(GEN_STRINGS.he[k]));
    expect(gs('he', 'candidate', { i: 2, n: 3 })).toBe('אפשרות 2 מתוך 3');
  });
});

describe('integration rows (wave 8 generate)', () => {
  it('the export sheet has a Hebrew and an English row for the generated_content reminder; the two new failure kinds have wording', async () => {
    const { EXPORT_STRINGS } = await import('../exportSheet.strings.ts');
    expect(EXPORT_STRINGS.he.issue.generated_content?.[0]).toMatch(/בינה מלאכותית/);
    expect(EXPORT_STRINGS.en.issue.generated_content?.[0]).toMatch(/AI-generated/);
    for (const code of ['provider_unavailable', 'bad_request'] as const) {
      expect(failureText('he', { code, message: 'm', hint: 'h' })).toBe(dictionaries.he[`generate.fail.${code}`]);
      expect(failureText('en', { code, message: 'm', hint: 'h' })).toBe(dictionaries.en[`generate.fail.${code}`]);
    }
  });
});
