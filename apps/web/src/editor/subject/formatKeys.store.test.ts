/**
 * C6 of the verifier (wave 8 subject): in a format view the picture's drag and the position sliders write a KEY at the playhead when the
 * format keys that property, through the REAL Editor.setTransformForView and the REAL ops (applyTransaction). Labelled stand-ins: api.commit
 * applies the ops to an in-memory document instead of calling the server, and reach() puts that document into the editor.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, SUBJECT_OPS_BUILT, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { f, project, tx, clipOf } from '@pulseframe/core/gradeCurves.testFixture.ts';
import { api } from '../../api.ts';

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
  vi.spyOn(api, 'commit').mockImplementation((async (_id: string, _rev: number, ops: OpCall[]) => {
    sent.push(ops);
    current = applyTransaction(current, ops, { idSeed: `w3_${sent.length}_`, actor: 'test' }).doc;
    return { revision: sent.length + 1, results: [] };
  }) as never);
  vi.spyOn(ed as unknown as { reach: () => Promise<void> }, 'reach').mockImplementation(async () => { ed.set({ doc: current, rawDoc: current }); });
  const at = (frame: number) => vi.spyOn(ed, 'frame', 'get').mockReturnValue(frame);
  const ov = () => (current.variants[tall]!.overrides[p.picture] ?? {}) as { transform?: Record<string, number>; keyframes?: Record<string, { time: unknown; value: number }[]> };
  return { ed, p, tall, sent, at, ov, doc: () => current };
}

describe.runIf(SUBJECT_OPS_BUILT)('C6: a drag in a keyed format writes a key at the playhead', () => {
  afterEach(() => vi.restoreAllMocks());
  it('two successive drags at two frames keep the planned keys and add one key each; the other property stays a fixed override', async () => {
    const { ed, p, tall, sent, at, ov } = rig();
    await ed.commit([{ op: 'set_variant_keyframes', args: { variantId: tall, clipId: p.picture, keys: { x: [key(0, -0.2), key(60, 0.2)] } } }], 'plan');
    sent.length = 0;
    const clip = clipOf(ed.doc!, p.picture);
    at(10); await ed.setTransformForView(clip, { x: 0.05, y: 0.1 }, 'Drag');
    at(40); await ed.setTransformForView(clip, { x: -0.05, y: 0.2 }, 'Drag');
    expect(sent.map((o) => o.map((c) => c.op))).toEqual([['set_variant_override', 'set_variant_keyframes'], ['set_variant_override', 'set_variant_keyframes']]);
    expect(sent[0]![1]!.args).toMatchObject({ keys: { x: expect.any(Array) } });
    expect(Object.keys((sent[0]![1]!.args as { keys: object }).keys)).toEqual(['x']); // the whole x list only; y is not keyed
    const xs = ov().keyframes!.x!;
    expect(xs.map((k) => [T.frameIndexAt(k.time as never, { num: 30, den: 1 }), k.value])).toEqual([[0, -0.2], [10, 0.05], [40, -0.05], [60, 0.2]]);
    expect(ov().transform).toEqual({ y: 0.2 });
  });
  it('a second drag at the same frame replaces that key (no duplicate time)', async () => {
    const { ed, p, tall, at, ov } = rig();
    await ed.commit([{ op: 'set_variant_keyframes', args: { variantId: tall, clipId: p.picture, keys: { x: [key(0, 0), key(60, 0.2)] } } }], 'plan');
    const clip = clipOf(ed.doc!, p.picture);
    at(30); await ed.setTransformForView(clip, { x: 0.1 }, 'Drag');
    at(30); await ed.setTransformForView(clip, { x: 0.15 }, 'Drag');
    expect(ov().keyframes!.x!.map((k) => k.value)).toEqual([0, 0.15, 0.2]);
  });
  it('without format keys a drag still writes set_variant_override only (and the master is untouched)', async () => {
    const { ed, p, sent, at, ov, doc } = rig();
    const before = JSON.stringify(doc().sequences);
    at(10); await ed.setTransformForView(clipOf(ed.doc!, p.picture), { x: 0.1, y: -0.1 }, 'Drag');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.map((c) => c.op)).toEqual(['set_variant_override']);
    expect(ov().transform).toEqual({ x: 0.1, y: -0.1 });
    expect(ov().keyframes).toBeUndefined();
    expect(JSON.stringify(doc().sequences)).toBe(before);
  });
  it('on the master view nothing changes: a static property is set directly', async () => {
    const { ed, p, sent } = rig();
    ed.set({ viewVariantId: null });
    await ed.setTransformForView(clipOf(ed.doc!, p.picture), { x: 0.3 }, 'Drag');
    expect(sent[0]!.map((c) => c.op)).toEqual(['set_clip_transform']);
  });
});
