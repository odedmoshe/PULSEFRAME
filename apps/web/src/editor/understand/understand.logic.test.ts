/** Pure helpers of «מה יש בקליפ». The server answers here are LABELLED stand-ins (routes answer 501 until the server tracks merge). */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import type { NoteRow, UnderstandAssetRow, UnderstandDescriberView, UnderstandStatusAnswer } from '@pulseframe/core';
import { captionOf, centsText, clockOfFrame, controlsOf, costAfterOf, costBeforeOf, groupByShot, jobIsOpen, listSignature, mergeRows, setupLineKey, spanClock, stateLineOf, viewerFrameOf } from './understand.logic.ts';
import { describerOptions, optionValue } from './understand.settings.logic.ts';

const asset = (over: Partial<UnderstandAssetRow> = {}): UnderstandAssetRow => ({ assetId: 'a', state: 'shots_only', shots: 3, spans: 0, described: 0, failed: 0, model: null, transactionId: null, ...over });
const note = (i: number, shots: [number, number], over: Partial<NoteRow> = {}): NoteRow => ({ i, shots, startFrame: i * 100, endFrame: i * 100 + 100, keys: [i * 100 + 50], state: 'described', ...over });
const R30 = { num: 30, den: 1 };

describe('clock and frames', () => {
  it('clock text is exact integer arithmetic at the file rate', () => {
    expect(clockOfFrame(0, R30)).toBe('0:00.0');
    expect(clockOfFrame(150, R30)).toBe('0:05.0');
    expect(clockOfFrame(30000, { num: 30000, den: 1001 })).toBe('16:41.0');
    expect(clockOfFrame(1800, R30)).toBe('1:00.0');
    expect(spanClock(0, 45, R30)).toBe('0:00.0–0:01.5');
    expect(clockOfFrame(5, null)).toBe('0:00.0');
  });
  it('the viewer frame comes from the rational start at the project rate, not from the file frame number', () => {
    expect(viewerFrameOf(T.rt(5, 1), R30)).toBe(150);
    expect(viewerFrameOf(T.rt(5, 1), { num: 24, den: 1 })).toBe(120);
  });
});

describe('caption language', () => {
  it('shows the UI language plainly, the other with its chip', () => {
    expect(captionOf({ caption: 'כלב', captionLang: 'he' }, 'he')).toEqual({ text: 'כלב', chip: null });
    expect(captionOf({ caption: 'a dog', captionLang: 'en' }, 'he')).toEqual({ text: 'a dog', chip: 'en' });
    expect(captionOf({ caption: 'כלב', captionLang: 'he' }, 'en')).toEqual({ text: 'כלב', chip: 'he' });
    expect(captionOf({}, 'he')).toBeNull();
  });
});

describe('the list', () => {
  it('groups rows by the shots they start in, keeping the order', () => {
    const g = groupByShot([note(0, [0, 0]), note(1, [0, 0]), note(2, [1, 2]), note(3, [3, 3])]);
    expect(g.map((x) => [x.first, x.last, x.rows.length])).toEqual([[0, 0, 2], [1, 2, 1], [3, 3, 1]]);
  });
  it('a repeated page never doubles a row', () => {
    expect(mergeRows([note(0, [0, 0]), note(1, [0, 0])], [note(1, [0, 0]), note(2, [1, 1])]).map((r) => r.i)).toEqual([0, 1, 2]);
  });
});

describe('buttons and lines', () => {
  const ready = 'ready' as const;
  it('«תארו את הצילומים» only with a ready describer, shots and no job', () => {
    expect(controlsOf(asset(), ready, null)).toEqual({ describe: true, stop: false, redescribe: false, undo: false });
    expect(controlsOf(asset(), 'none', null).describe).toBe(false);
    expect(controlsOf(asset(), 'not_connected', null).describe).toBe(false);
    expect(controlsOf(asset({ state: 'described' }), ready, null).describe).toBe(false);
  });
  it('«עצרו» only while a job is open, and it hides the others', () => {
    const job = { jobId: 'j', status: 'running', done: 3, total: 40 };
    expect(jobIsOpen(job)).toBe(true);
    expect(controlsOf(asset({ state: 'stale_model', transactionId: 't', spans: 4 }), ready, job)).toEqual({ describe: false, stop: true, redescribe: false, undo: false });
    expect(jobIsOpen({ ...job, status: 'succeeded' })).toBe(false);
  });
  it('«תארו שוב» for a stale model or changed shots, never otherwise; «ביטול התיאורים» needs the pointer\'s transaction', () => {
    expect(controlsOf(asset({ state: 'stale_model', spans: 3, transactionId: 't1' }), ready, null)).toEqual({ describe: false, stop: false, redescribe: true, undo: true });
    expect(controlsOf(asset({ state: 'shots_changed', spans: 3, transactionId: null }), ready, null)).toMatchObject({ redescribe: true, undo: false });
    expect(controlsOf(asset({ state: 'partly_failed', spans: 3, transactionId: 't' }), ready, null)).toMatchObject({ redescribe: false, undo: true });
  });
  it('the state line is the progress while a job runs, else the state word; the setup line names the describer state', () => {
    expect(stateLineOf(asset(), { jobId: 'j', status: 'running', done: 3, total: 40 })).toEqual({ key: 'understand.progress', vars: { done: 3, total: 40 } });
    expect(stateLineOf(asset({ state: 'stale_model' }), null).key).toBe('understand.state.stale_model');
    expect(stateLineOf(null, null).key).toBe('understand.state.shots_pending');
    expect(setupLineKey('ready')).toBeNull();
    expect(setupLineKey('not_connected')).toBe('understand.describer.not_connected');
  });
  it('the list reloads when the state, counts, model, pointer or progress change', () => {
    const a = listSignature(asset(), null);
    expect(listSignature(asset({ model: 'm' }), null)).not.toBe(a);
    expect(listSignature(asset(), { jobId: 'j', status: 'running', done: 1, total: 2 })).not.toBe(a);
    expect(listSignature(asset(), null)).toBe(a);
  });
});

describe('Settings describer options (labelled agent-api stand-ins)', () => {
  const prov = (id: string, over: Record<string, unknown> = {}) => ({ id, family: 'openai-chat' as const, baseUrl: 'x', model: null, needsKey: true, keySet: true, keyAddedAt: null, unencrypted: false, compatNote: false, local: false, ...over });
  const row = (providerId: string, id: string, vision: boolean) => ({ providerId, id, label: id, contextTokens: null, maxOutputTokens: null, priceInPerMTok: null, priceOutPerMTok: null, vision, readAt: '2026-11-01', source: 's' });
  it('cloud rows need a key and vision; a local server offers its named model', () => {
    const o = describerOptions(
      [prov('openai'), prov('xai', { keySet: false }), prov('llamacpp', { local: true, needsKey: false, keySet: false, model: 'qwen-vl' })],
      [row('openai', 'gpt-a', true), row('openai', 'gpt-b', false), row('xai', 'grok', true)], null);
    expect(o.map((x) => optionValue(x.choice))).toEqual([optionValue({ providerId: 'openai', model: 'gpt-a' }), optionValue({ providerId: 'llamacpp', model: 'qwen-vl' })]);
  });
  it('nothing connected offers nothing; the choice that is set stays listed with its own fields', () => {
    expect(describerOptions([], [], null)).toEqual([]);
    const cur = { providerId: 'gone', model: 'm', seeing: true as const };
    const o = describerOptions([], [], cur);
    expect(o).toHaveLength(1);
    expect(o[0]!.choice).toBe(cur);
  });
});

describe('cost lines (owner, 2026-12-01: the estimate before describing, the spend after)', () => {
  const cloud: UnderstandDescriberView = { state: 'ready', providerId: 'openai', model: 'm', local: false, framesPerSpan: 3, sends: 'frames', detail: null, spendLimitCents: 25,
    estimate: { heuristic: true, longSide: 512, framesPerSpan: 3, perSpan: { inputTokens: 900, outputTokens: 800, cents: 0.12 }, perMinute: { spans: 6, cents: 0.72 }, basis: 'labelled stand-in' } };
  const status = (over: Partial<UnderstandStatusAnswer>): UnderstandStatusAnswer => ({ describer: cloud, settings: { version: 1, auto: true, density: 10, describer: null }, assets: [], job: null, last: null, heuristic: true, ...over });
  it('cents keep two decimals and never show a spend as zero', () => {
    expect([centsText(0), centsText(0.004), centsText(0.125), centsText(25)]).toEqual(['0', '0.01', '0.13', '25']);
  });
  it('before: a cloud model gets the file\'s estimate (minutes × cents a minute, at least one stretch) and the run limit; a local model none; no price → unknown', () => {
    expect(costBeforeOf(cloud, 120)).toEqual({ key: 'understand.cost.before', vars: { cents: '1.44', span: '0.12', limit: '25' } });
    expect(costBeforeOf(cloud, 3)!.vars.cents).toBe('0.12');
    expect(costBeforeOf({ ...cloud, local: true }, 120)).toBeNull();
    expect(costBeforeOf({ ...cloud, state: 'none' }, 120)).toBeNull();
    expect(costBeforeOf({ ...cloud, estimate: { ...cloud.estimate!, perSpan: { ...cloud.estimate!.perSpan, cents: null } } }, 120)!.key).toBe('understand.cost.unknown');
  });
  it('after: an open job shows spent of its limit; an ended one its spend, needs_request or the spend limit with its numbers', () => {
    expect(costAfterOf(status({ job: { jobId: 'j', status: 'running', done: 1, total: 4, spentCents: 0.3, limitCents: 25 } }))).toEqual({ key: 'understand.cost.spent', vars: { spent: '0.3', limit: '25' } });
    const last = { jobId: 'j', status: 'succeeded', state: 'done', error: null, spentCents: 1.2, limitCents: 25 };
    expect(costAfterOf(status({ last }))).toEqual({ key: 'understand.cost.spent', vars: { spent: '1.2', limit: '25' } });
    expect(costAfterOf(status({ last: { ...last, state: 'needs_request', spentCents: 0 } }))!.key).toBe('understand.last.needs_request');
    expect(costAfterOf(status({ last: { ...last, status: 'failed', error: 'spend_limit_reached', spentCents: 24.9 } }))).toEqual({ key: 'understand.last.spend_limit_reached', vars: { spent: '24.9', limit: '25' } });
    expect(costAfterOf(status({ last: { ...last, spentCents: 0 } }))).toBeNull();
  });
});
