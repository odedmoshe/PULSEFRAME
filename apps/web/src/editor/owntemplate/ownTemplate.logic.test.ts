/** Pure decisions of the owntemplate interface (wave 8, W3): shots, times, report rows, schematic geometry, the stale answer. */
import { describe, expect, it } from 'vitest';
import type { OwnSchematic, OwnTemplateReport, ProjectDocument } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import { alreadySavedId, axisLine, canConfirm, cutsCloseLine, frameClock, mergeOwn, reportRows, say, schematicGeometry, schematicLabel, schematicTotal, shotCount, stalePreview } from './ownTemplate.logic.ts';

const rate = { num: 30, den: 1 };
const report = (over: Partial<OwnTemplateReport> = {}): OwnTemplateReport => ({
  kept: [{ kind: 'shots', count: 2 }, { kind: 'titles', count: 0 }, { kind: 'music_style', count: 0 }],
  notKept: [{ code: 'cut_rounded', count: 3, atFrames: [360, 361, 900] }, { code: 'lut', count: 25, atFrames: [0] }],
  clips: [{ clipId: 'a', kept: true, as: 'slot', key: 'shot1' }, { clipId: 'b', kept: true, as: 'slot', key: 'shot2' }, { clipId: 'c', kept: false, code: 'lut' }],
  axis: 'beats', axisReason: null, cutsClose: null, operations: { count: 5, max: 2000 }, ...over,
});
const doc = (clips: { type: string; assetId?: string }[], kind = 'video', assets: Record<string, object> = { v: { video: {} }, s: { audio: {} } }) =>
  ({ mainSequenceId: 'm', sequences: { m: { tracks: [{ kind, clips }] } }, assets }) as unknown as ProjectDocument;

describe('shots and times', () => {
  it('counts picture clips of the main sequence only; audio files, text and other tracks are not shots', () => {
    expect(shotCount(null)).toBe(0);
    expect(shotCount(doc([{ type: 'media', assetId: 'v' }, { type: 'media', assetId: 's' }, { type: 'text' }]))).toBe(1);
    expect(shotCount(doc([{ type: 'media', assetId: 'v' }], 'audio'))).toBe(0);
    expect(shotCount(doc([]))).toBe(0);
  });
  it('frameClock is whole seconds as m:ss, integers only', () => {
    expect(frameClock(360, rate)).toBe('0:12');
    expect(frameClock(361, rate)).toBe('0:12');
    expect(frameClock(30 * 125, rate)).toBe('2:05');
    expect(frameClock(25, { num: 25, den: 1 })).toBe('0:01');
    expect(frameClock(30, { num: 30000, den: 1001 })).toBe('0:01');
  });
});

describe('report rows', () => {
  it('lists each kept kind and each not-kept code with its times, once per time, and says how many more', () => {
    const r = reportRows('he', report(), rate);
    expect(r.carried.map((c) => c.kind)).toEqual(['shots', 'music_style']);
    expect(r.notKept[0]).toMatchObject({ code: 'cut_rounded', count: 3, times: ['0:12', '0:30'], more: 0 });
    expect(r.notKept[1]).toMatchObject({ code: 'lut', more: 24 });
    expect(r.split).toEqual({ kept: 2, notKept: 1, total: 3 });
    expect(r.problems).toEqual([]);
  });
  it('a report that puts a clip in two lists is said', () => {
    const bad = report({ clips: [{ clipId: 'a', kept: true, as: 'slot', key: 'shot1' }, { clipId: 'a', kept: false, code: 'lut' }] });
    expect(reportRows('en', bad, rate).problems).toEqual(['clip a is in 2 lists']);
  });
  it('words come from the dictionary in both languages and fill {n}', () => {
    expect(say('en', 'owntemplate.kept.shots', { n: 4 })).toBe('4 shots on the rhythm');
    expect(say('he', 'owntemplate.kept.shots', { n: 4 })).toContain('4');
    expect(say('en', 'nonexistent.key')).toBe('nonexistent.key');
  });
  it('cuts-close and axis lines appear only when the report has them', () => {
    expect(cutsCloseLine('en', report())).toBeNull();
    expect(cutsCloseLine('en', report({ cutsClose: { atFrames: [1, 2], gapFrames: 10 } }))).toContain('2 cuts');
    expect(axisLine('en', { axis: 'frames', axisReason: 'music_none' })).toContain('no music');
    expect(axisLine('en', { axis: 'beats', axisReason: null })).toContain('beats');
  });
});

describe('schematic', () => {
  const s: OwnSchematic = { unit: 'ticks', meter: 4, lead: 0, slots: [{ len: 384, accept: 'video' }, { len: 768, accept: 'image' }], texts: [{ from: 0, to: 192 }], looks: [{ from: 384, to: 1152 }] };
  it('blocks are proportional to the slot length and follow one another', () => {
    expect(schematicTotal(s)).toBe(1152);
    const g = schematicGeometry(s, 1152);
    expect(g.blocks.map((b) => [b.x, b.w, b.accept])).toEqual([[0, 384, 'video'], [384, 768, 'image']]);
    expect(g.texts[0]).toEqual({ x: 0, w: 192 });
  });
  it('beat ticks every 192 ticks, taller on every meter-th beat', () => {
    const g = schematicGeometry(s, 1152);
    expect(g.ticks.slice(0, 5).map((t) => t.tall)).toEqual([true, false, false, false, true]);
    expect(g.ticks).toHaveLength(7);
  });
  it('an empty strip never divides by zero and the label carries the counts', () => {
    const e: OwnSchematic = { unit: 'frames', meter: 0, lead: 0, slots: [], texts: [], looks: [] };
    expect(schematicGeometry(e, 100).blocks).toEqual([]);
    expect(schematicLabel('en', s)).toBe('The film as a strip: 2 shots, 1 titles, 1 looks');
  });
});

describe('save answers', () => {
  const preview = { revision: 9, summary: {}, report: report(), scan: { ok: true, findings: [] } };
  it('reads the remade preview of a stale_revision and nothing else', () => {
    expect(stalePreview(new ApiFailure(409, 'stale_revision', 'x', { preview }))?.revision).toBe(9);
    expect(stalePreview(new ApiFailure(409, 'stale_revision', 'x', {}))).toBeNull();
    expect(stalePreview(new ApiFailure(409, 'already_saved', 'x', { preview }))).toBeNull();
    expect(stalePreview(new Error('x'))).toBeNull();
  });
  it('already_saved names the existing card', () => {
    expect(alreadySavedId(new ApiFailure(409, 'already_saved', 'x', { templateId: 'tpl.own-abc' }))).toBe('tpl.own-abc');
    expect(alreadySavedId(new ApiFailure(409, 'already_saved', 'x'))).toBeNull();
  });
  it('the save button needs a name, a clean preview and nothing in flight', () => {
    const p = preview as never;
    expect(canConfirm({ name: ' x ', preview: p, loading: false, saving: false })).toBe(true);
    expect(canConfirm({ name: '  ', preview: p, loading: false, saving: false })).toBe(false);
    expect(canConfirm({ name: 'x', preview: p, loading: true, saving: false })).toBe(false);
    expect(canConfirm({ name: 'x', preview: null, loading: false, saving: false })).toBe(false);
    expect(canConfirm({ name: 'x', preview: { ...preview, scan: { ok: false, findings: [] } } as never, loading: false, saving: false })).toBe(false);
    expect(canConfirm({ name: 'x'.repeat(61), preview: p, loading: false, saving: false })).toBe(false);
  });
  it('mergeOwn puts new cards first, once each, without the deleted', () => {
    expect(mergeOwn([{ id: 'n' }, { id: 'a' }], [{ id: 'a' }, { id: 'b' }, { id: 'c' }], new Set(['c'])).map((x) => x.id)).toEqual(['n', 'a', 'b']);
  });
});
