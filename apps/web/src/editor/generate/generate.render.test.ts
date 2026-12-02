/** The presentational parts of «יצירה» from props only (createElement + renderToStaticMarkup); what a real browser does is proof G17 / G18. */
import fs from 'node:fs';
import path from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GenerateLimitsAnswer, GenerationJobView, GeneratorStateView } from '@pulseframe/core';
import { Candidates } from './Candidates.tsx';
import { GenJobRow } from './GenJobRow.tsx';
import { LimitsCard, ServiceCard } from './GenerateConnectionCard.tsx';
import { GENERATE_TESTIDS as TID } from './generate.testids.ts';

// LABELLED STAND-INS of the contract's views; no service and no server stand behind them.
const cand = (i: number, over: object = {}) => ({ index: i, of: 2, kind: 'image' as const, contentHash: 'h', bytes: 10, mimeType: 'image/png', w: 512, h: 288, appliedAssetId: null, dismissed: false, url: `/c/${i}`, keepUntil: '2026-12-09', ...over });
const job = (over: Partial<GenerationJobView> = {}): GenerationJobView => ({
  jobId: 'j1', projectId: 'p1', status: 'running', state: 'sending', stage: 'waiting', service: 'gemini', model: 'm1', task: 'image', prompt: 'p', requestedBy: 'user:local', sent: [], sentLine: { he: 'x', en: 'x' },
  cost: { estimatedCents: 12, actualCents: null, basis: 'unknown', ledger: [] }, candidates: [], refused: null, failure: null, warnings: [], elapsedSeconds: 7, wireStatus: 'documented-unverified', ...over,
});
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const row = (j: GenerationJobView, lang: 'he' | 'en' = 'he') => html(createElement(GenJobRow, { job: j, lang, cancelling: false, cancelNote: null, onCancel() {} }));

describe('the job row', () => {
  it('a running request shows its stage, the seconds elapsed (LTR) and «ביטול»', () => {
    const h = row(job());
    expect(h).toContain(`data-testid="${TID.stage}"`);
    expect(h).toContain('מחכה לתשובה מהשירות');
    expect(h).toMatch(/<bdi dir="ltr">7 שניות<\/bdi>/);
    expect(h).toContain(`data-testid="${TID.cancel}"`);
    expect(h).toContain('ביטול');
  });
  it('a finished request has no «ביטול»', () => { expect(row(job({ state: 'held', status: 'succeeded' }))).not.toContain(TID.cancel); });
  it('a refusal is quoted after «השירות סירב:» exactly as it came, as text, never as markup', () => {
    const text = '<img src=x onerror=alert(1)> Content policy: "no faces" & more';
    const h = row(job({ state: 'refused', refused: { providerCode: 'SAFETY', providerText: text } }));
    expect(h).toContain('השירות סירב:');
    expect(h).toContain('&lt;img src=x onerror=alert(1)&gt; Content policy: &quot;no faces&quot; &amp; more');
    expect(h).not.toContain('<img');
    expect(h).toContain(`data-testid="${TID.refused}"`);
    expect(h).toContain('<bdi dir="auto">');
  });
  it('a failure says what happened and the next step, and is not shown beside a refusal', () => {
    const h = row(job({ state: 'failed', failure: { code: 'provider_unauthorized', message: 'm', hint: 'h' } }));
    expect(h).toContain(`data-testid="${TID.failure}"`);
    expect(h).toContain('הדביקו אותו שוב ב«חיבורים»');
    expect(row(job({ state: 'refused', refused: { providerCode: '', providerText: 'no' }, failure: { code: 'provider_refused', message: 'm', hint: 'h' } }))).not.toContain(TID.failure);
  });
  it('the price is labelled an estimate until the service reported one', () => {
    expect(row(job())).toContain('מחיר משוער: 12 סנט');
    expect(row(job({ cost: { estimatedCents: 12, actualCents: 11, basis: 'provider-reported', ledger: [] } }))).toContain('כפי שהשירות דיווח');
  });
});

describe('the candidates strip', () => {
  const held = job({ state: 'held', status: 'succeeded', candidates: [cand(0), cand(1, { appliedAssetId: 'a9' })] });
  const strip = (j = held, replaceReason: string | null = null) => html(createElement(Candidates, { job: j, lang: 'he', busy: false, replaceReason, onChoose() {}, onLibrary() {}, onReplace() {}, onDismissAll() {} }));
  it('is a listbox of options with aria-selected, each «לא נבדק בעין», and the options hold no button', () => {
    const h = strip();
    expect(h).toContain('role="listbox"');
    expect(h).toContain(`data-testid="${TID.candidate(0)}"`);
    expect(h).toMatch(/aria-selected="true"[^>]*data-testid="generate-candidate-0"|data-testid="generate-candidate-0"[^>]*aria-selected="true"/);
    expect(h).toContain('לא נבדק בעין');
    const options = [...h.matchAll(/<li[^>]*role="option"[\s\S]*?<\/li>/g)].map((m) => m[0]);
    expect(options).toHaveLength(2);
    for (const o of options) expect(o).not.toContain('<button');
  });
  it('every option has «בחירה», «לספרייה בלבד», «במקום הקליפ הנבחר»; an applied one cannot be chosen again; the 7 days are said', () => {
    const h = strip();
    for (const i of [0, 1]) for (const id of [TID.choose(i), TID.library(i), TID.replace(i)]) expect(h).toContain(`data-testid="${id}"`);
    expect(h).toMatch(/<button[^>]*data-testid="generate-choose-1"[^>]*disabled=""/);
    expect(h).toContain('האפשרויות נשמרות 7 ימים');
    expect(h).toContain('נוספה לפרויקט');
  });
  it('«במקום הקליפ הנבחר» without a selected picture clip gives its reason instead of being dead', () => {
    expect(strip(held, 'בחרו קודם קליפ תמונה בציר הזמן')).toContain('aria-disabled="true"');
  });
  it('renders nothing when there are no candidates', () => { expect(strip(job({ state: 'refused' }))).toBe(''); });
});

describe('the cards', () => {
  const svc = (over: Partial<GeneratorStateView> = {}): GeneratorStateView => ({
    id: 'gemini', name: { he: 'Gemini', en: 'Gemini' }, where: 'cloud', state: 'not_connected', keySource: null, keyAddedAt: null, next: { he: 'הדביקו מפתח', en: 'Paste a key' }, models: [],
    terms: [{ id: 't1', text: 'Free tier data may train models', source: 'https://example.invalid/terms', readAt: '2026-12-01', verify: true }, { id: 't2', text: 'Outputs are yours', source: 'https://example.invalid/t2', readAt: '2026-12-01', verify: false }], wireStatus: 'documented-unverified', cancel: 'x', ...over,
  });
  const card = (s: GeneratorStateView, owner: boolean) => html(createElement(ServiceCard, { s, lang: 'he', owner, onChanged() {} }));
  it('the owner sees the key field (a password field, never prefilled) and the next step; «השירות לא נוסה כאן עדיין» is said', () => {
    const h = card(svc(), true);
    expect(h).toContain(`data-testid="${TID.key}"`);
    expect(h).toContain('type="password"');
    expect(h).toMatch(/data-testid="generate-key"[^>]*value=""/);
    expect(h).toContain('הדביקו מפתח');
    expect(h).toContain('השירות לא נוסה כאן עדיין');
    expect(h).not.toContain(TID.keyForget);
  });
  it('another session sees the state and the owner-only sentence, and no key field', () => {
    const h = card(svc(), false);
    expect(h).not.toContain(TID.key);
    expect(h).not.toContain(TID.keySave);
    expect(h).toContain('המפתח והמגבלות נקבעים מחלון העורך של בעלי הפרויקט');
  });
  it('a key of the agent is said, a stored key can be forgotten', () => {
    expect(card(svc({ state: 'ready', keySource: 'agent' }), true)).toContain('משתמש במפתח של הסוכן');
    const h = card(svc({ state: 'ready', keySource: 'generate', keyAddedAt: '2026-12-02T10:00:00Z' }), true);
    expect(h).toContain(`data-testid="${TID.keyForget}"`);
    expect(h).not.toContain(TID.usesAgentKey);
  });
  it('terms are quoted: verbatim, or «לבדיקה: …» when marked', () => {
    const h = card(svc(), true);
    expect(h).toContain('לבדיקה: Free tier data may train models');
    expect(h).toContain('Outputs are yours');
    expect(h).not.toContain('לבדיקה: Outputs');
  });
  const limits = (over: Partial<GenerateLimitsAnswer> = {}): GenerateLimitsAnswer => ({ limits: { perRequestCents: 100, monthlyCents: null }, month: '2026-12', spentCents: 12, heldCents: 30, held: [{ ledgerId: 'j1:gen1', jobId: 'j1', cents: 30, at: '2026-12-02T10:00:00Z', status: 'unknown' }], ...over });
  const lcard = (d: GenerateLimitsAnswer, owner: boolean) => html(createElement(LimitsCard, { data: d, lang: 'he', owner, onChanged() {} }));
  it('the limits form shows both limits, «בלי מגבלה חודשית» checked when cleared, spent / held, and «שחרור הסכום המוחזק» per held row (owner only)', () => {
    const h = lcard(limits(), true);
    for (const id of [TID.perRequest, TID.monthly, TID.noMonthly, TID.limitsSave, TID.spent, TID.held, TID.release('j1:gen1')]) expect(h).toContain(`data-testid="${id}"`);
    expect(h).toMatch(/type="checkbox"[^>]*checked=""/);
    expect(h).toContain('החודש: 12 סנט שולמו, 30 סנט מוחזקים');
    const o = lcard(limits(), false);
    expect(o).not.toContain(TID.limitsSave);
    expect(o).not.toContain(TID.release('j1:gen1'));
    expect(o).toContain('readOnly=""');
  });
});

describe('the panel source', () => {
  const dir = path.dirname(new URL(import.meta.url).pathname);
  const src = fs.readFileSync(path.join(dir, 'CreatePanel.tsx'), 'utf8');
  it('the prompt is dir="auto", Ctrl+Enter runs, and Esc only moves the keyboard to «ביטול» (it calls no cancel)', () => {
    expect(src).toMatch(/<textarea[^>]*dir="auto"/);
    expect(src).toMatch(/ctrlKey \|\| e\.metaKey\) && e\.key === 'Enter'/);
    const esc = /e\.key === 'Escape'[^\n]*/.exec(src)![0];
    expect(esc).toContain('focusNow(cancelRef.current)');
    expect(esc).not.toMatch(/cancel\(\)/);
  });
  it('sends nothing before an estimate is shown: the run is blocked by runBlock and calls start only when it is null', () => {
    expect(src).toMatch(/if \(!body \|\| !projectId \|\| block\) return;/);
  });
  it('never puts a key anywhere: no console call, no toast', () => {
    const card = fs.readFileSync(path.join(dir, 'GenerateConnectionCard.tsx'), 'utf8');
    expect(card).not.toMatch(/console\.|useToasts|localStorage|sessionStorage/);
    expect(src).not.toMatch(/console\./);
  });
});
