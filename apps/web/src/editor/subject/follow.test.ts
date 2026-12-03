/**
 * «עקבו אחרי הדמות» (wave 8 subject W3): the press commits the plan's operations as ONE transaction (one undo), plan_too_large says
 * subject.inParts, the rows of the result list, the inspector list's operations. Labelled stand-ins: the plan route is a fake answer
 * (W2's planner is built elsewhere; the key ops it returns are real set_variant_keyframes), api.commit applies the real ops in memory.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyTransaction, diffEntities, restoreEntities, SUBJECT_OPS_BUILT, type FormatReframePlanView, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { f, project, tx, clipOf } from '@pulseframe/core/gradeCurves.testFixture.ts';
import { api, ApiFailure } from '../../api.ts';
import { centredRows, followedCount } from './SubjectRow.tsx';
import { followSubject } from './follow.ts';
import { clearKeysOps, deleteKeyOps, formatKeyRows, formatKeyTotal } from './formatKeys.ts';
import { subjectT } from './subject.strings.ts';

// ---- labelled stand-ins (test only) ----
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal('window', globalThis);
const { Editor } = await import('../store.ts');
// ---- end of stand-ins ----

const key = (frame: number, value: number) => ({ time: f(frame), value, easing: 'linear' as const });
function rig() {
  const p = project();
  const r0 = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
  const tall = r0.results[0]!.output!.variantId as string;
  let current: ProjectDocument = r0.doc;
  const ed = new Editor();
  ed.set({ doc: current, rawDoc: current, revision: 1, lang: 'en', viewVariantId: tall });
  const sent: OpCall[][] = [];
  vi.spyOn(api, 'commit').mockImplementation((async (_id: string, _rev: number, ops: OpCall[]) => { sent.push(ops); current = applyTransaction(current, ops, { idSeed: `w3f_${sent.length}_`, actor: 'test' }).doc; return { revision: 2, results: [] }; }) as never);
  vi.spyOn(ed as unknown as { reach: () => Promise<void> }, 'reach').mockImplementation(async () => { ed.set({ doc: current, rawDoc: current, revision: 2 }); });
  const answer = (ops: OpCall[], over: Partial<FormatReframePlanView> = {}): FormatReframePlanView => ({ revision: 1, sequenceId: 'seq', variantId: tall, operations: ops, shots: [], warnings: [], note: '', ...over });
  return { ed, p, tall, sent, doc: () => current, before: r0.doc, answer };
}
const planOps = (tall: string, clipId: string): OpCall[] => [
  { op: 'set_variant_keyframes', args: { variantId: tall, clipId, keys: { x: [key(0, -0.2), key(60, 0.2)], y: [key(0, 0.1), key(60, 0.1)] } } },
  { op: 'set_variant_override', args: { variantId: tall, clipId, transform: { scale: 1.2 } } },
];

describe.runIf(SUBJECT_OPS_BUILT)('the press of «עקבו אחרי הדמות»', () => {
  afterEach(() => vi.restoreAllMocks());
  it('commits the plan as ONE transaction; one undo restores the document exactly', async () => {
    const { ed, p, tall, sent, doc, before, answer } = rig();
    const res = await followSubject(ed, { projectId: 'prj', variantId: tall, body: { framing: 1.2 }, api: { planFormatReframe: async () => answer(planOps(tall, p.picture)) } });
    expect(res.phase).toBe('done');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.map((c) => c.op)).toEqual(['set_variant_keyframes', 'set_variant_override']);
    expect(formatKeyTotal(doc().variants[tall]!.overrides[p.picture]!.keyframes)).toBe(4);
    const back = structuredClone(doc());
    restoreEntities(back, diffEntities(before, doc()).map((c) => ({ id: c.id, state: c.before })));
    expect(back).toEqual(before);
  });
  it('plans once more when the film moved while it was planned, and sends the framing it was given', async () => {
    const { ed, p, tall, answer } = rig();
    const plan = vi.fn().mockResolvedValueOnce(answer([], { revision: 0 })).mockResolvedValueOnce(answer(planOps(tall, p.picture)));
    const res = await followSubject(ed, { projectId: 'prj', variantId: tall, body: { framing: 1.35 }, api: { planFormatReframe: plan } });
    expect(plan).toHaveBeenCalledTimes(2);
    expect(plan.mock.calls[0]![2]).toEqual({ framing: 1.35 });
    expect(res.phase).toBe('done');
  });
  it('plan_too_large says subject.inParts and commits nothing; 501 subject_not_built goes to the error bar', async () => {
    const { ed, tall, sent } = rig();
    const big = await followSubject(ed, { projectId: 'prj', variantId: tall, body: {}, api: { planFormatReframe: async () => { throw new ApiFailure(422, 'plan_too_large', 'the plan needs 300 operations', undefined, 'x'); } } });
    expect(big).toEqual({ phase: 'refused', plan: null, refusal: 'inParts' });
    expect(subjectT('he')('subject.inParts')).toContain('בחלקים');
    const off = await followSubject(ed, { projectId: 'prj', variantId: tall, body: {}, api: { planFormatReframe: async () => { throw new ApiFailure(501, 'subject_not_built', 'following the subject in a format is not built in this build yet'); } } });
    expect(off).toEqual({ phase: 'refused', plan: null, refusal: null });
    expect(ed.getState().error).toBeTruthy();
    expect(sent).toHaveLength(0);
  });
  it('plan_too_large with clips selected: the plan is asked again for the selected picture clips only and committed (the «choose fewer clips» of subject.inParts can be done)', async () => {
    const { ed, p, tall, sent, answer } = rig();
    ed.set({ selection: [p.picture, p.title] }); // the title is not a picture clip: left out of clipIds
    const calls: unknown[] = [];
    const res = await followSubject(ed, { projectId: 'prj', variantId: tall, body: { framing: 1 }, api: { planFormatReframe: async (_p: string, _v: string, body: Record<string, unknown>) => {
      calls.push(body);
      if (!body.clipIds) throw new ApiFailure(422, 'plan_too_large', 'the plan needs 300 operations', undefined, 'x');
      return answer(planOps(tall, p.picture));
    } } as never });
    expect(calls).toEqual([{ framing: 1 }, { framing: 1, clipIds: [p.picture] }]);
    expect(res.phase).toBe('done');
    expect(sent).toHaveLength(1);
  });
  it('an empty plan commits nothing and still reports', async () => {
    const { ed, tall, sent, answer } = rig();
    const res = await followSubject(ed, { projectId: 'prj', variantId: tall, body: {}, api: { planFormatReframe: async () => answer([]) } });
    expect(res.phase).toBe('done');
    expect(sent).toHaveLength(0);
  });
});

describe('the result list and the key list', () => {
  const shot = (clipId: string, source: 'track' | 'centre', xKeys = 0, yKeys = 0) => ({ clipId, source, motionTrackId: source === 'track' ? 'mt' : null, xKeys, yKeys, heldFrames: 0 });
  it('counts followed clips and lists centred and skipped ones once each, with the words of subject.warn.*', () => {
    const plan = { shots: [shot('a', 'track', 3, 0), shot('b', 'centre'), shot('c', 'centre'), shot('d', 'track', 0, 0)], warnings: [{ code: 'rotated_skipped' as const, clipId: 'c', details: {} }, { code: 'track_mostly_lost' as const, clipId: 'a', details: {} }] };
    expect(followedCount(plan)).toBe(1);
    expect(centredRows(plan)).toEqual([{ clipId: 'c', codes: ['rotated_skipped'] }, { clipId: 'a', codes: ['track_mostly_lost'] }, { clipId: 'b', codes: ['clip_centred'] }]);
    for (const lang of ['he', 'en'] as const) for (const c of ['clip_centred', 'rotated_skipped', 'track_mostly_lost']) expect(subjectT(lang)(`subject.warn.${c}`)).not.toBe(`subject.warn.${c}`);
  });
  it('the strings fill their placeholders in both languages and never say good or checked', () => {
    expect(subjectT('he')('subject.done', { n: 3 })).toContain('3');
    expect(subjectT('en')('subject.keys.title', { n: 7 })).toBe('Keys in this format: 7');
    expect(subjectT('he')('subject.unseen')).toContain('לא נבדק');
  });
  it.runIf(SUBJECT_OPS_BUILT)('delete one key sends that property\'s whole list minus the key (an empty list is null); clear sends keys null; each is exact through the real op', () => {
    const p = project();
    let r = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    const tall = r.results[0]!.output!.variantId as string;
    r = tx(r.doc, [{ op: 'set_variant_keyframes', args: { variantId: tall, clipId: p.picture, keys: { x: [key(0, -0.2), key(30, 0), key(60, 0.2)], y: [key(0, 0.1)] } } }]);
    const keys = () => (r.doc.variants[tall]!.overrides[p.picture] ?? {}).keyframes;
    expect(formatKeyRows(keys()).map((x) => `${x.prop}${x.index}`)).toEqual(['x0', 'x1', 'x2', 'y0']);
    const del = deleteKeyOps(tall, p.picture, keys(), 'x', 1);
    expect(del).toHaveLength(1);
    expect((del[0]!.args as { keys: { x: { value: number }[] } }).keys.x.map((k) => k.value)).toEqual([-0.2, 0.2]);
    const r2 = tx(r.doc, del);
    expect(formatKeyTotal((r2.doc.variants[tall]!.overrides[p.picture] ?? {}).keyframes)).toBe(3);
    const delY = deleteKeyOps(tall, p.picture, keys(), 'y', 0);
    expect(delY[0]!.args).toEqual({ variantId: tall, clipId: p.picture, keys: { y: null } });
    const r3 = tx(r.doc, delY);
    expect(Object.keys((r3.doc.variants[tall]!.overrides[p.picture] ?? {}).keyframes ?? {})).toEqual(['x']);
    const r4 = tx(r.doc, clearKeysOps(tall, p.picture));
    expect(r4.doc.variants[tall]!.overrides[p.picture]).toBeUndefined();
    expect(deleteKeyOps(tall, p.picture, keys(), 'x', 9)).toEqual([]);
    expect(clipOf(r4.doc, p.picture)).toEqual(clipOf(r.doc, p.picture)); // the master's clip is untouched
  });
});
