/**
 * set_variant_keyframes (wave 8 subject W1; subjectOps.ts) and the format-keys validation rule (validate.ts): plan check 1 in pure form,
 * the refusals in the header's order, the cap counted on the document after the change, exact undo, and the projection unchanged for
 * formats without the field (plan checks 2/3 in pure form). These replace the W1 todo rows of subjectContracts.test.ts.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  ANIMATABLE, formatKeyCount, MAX_FORMAT_KEYS_TOTAL, projectVariant, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, transformAt, validateProject,
  type Keyframe, type ProjectDocument,
} from './index.ts';
import { clipOf, f, project, refusal, tx, undone } from './gradeCurves.testFixture.ts';

const key = (frame: number, value: number, easing: Keyframe['easing'] = 'linear'): Keyframe => ({ time: f(frame), value, easing });
/** A project with two formats (9:16 and 1:1); the picture has master x and scale keys. */
function setup() {
  const p = project();
  let r = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }, { op: 'add_variant', args: { profileId: 'square-1x1' } }]);
  const [tall, square] = r.results.map((x) => x.output!.variantId as string) as [string, string];
  r = tx(r.doc, [{ op: 'replace_clip_keyframes', args: { clipId: p.picture, property: 'x', keys: [key(0, -0.1), key(60, 0.1)] } }, { op: 'replace_clip_keyframes', args: { clipId: p.picture, property: 'scale', keys: [key(0, 1), key(119, 1.2)] } }]);
  return { ...p, doc: r.doc, tall, square };
}
const svk = (variantId: string, clipId: string, keys: unknown) => ({ op: 'set_variant_keyframes', args: { variantId, clipId, keys } });
const ov = (d: ProjectDocument, v: string, c: string) => (Object.hasOwn(d.variants[v]!.overrides, c) ? d.variants[v]!.overrides[c] : undefined);
const masterOf = (d: ProjectDocument) => JSON.stringify(d.sequences);

describe.runIf(SUBJECT_OPS_BUILT)('set_variant_keyframes: the body (plan check 1)', () => {
  it('sets, replaces per property, keeps a property left out, clears with null and keys null; each undo is exact; the master and the other format are byte-unchanged', () => {
    const s = setup();
    const xs = [key(0, 0.2), key(30, 0.3, 'ease-in-out'), key(60, 0.25)], ys = [key(10, -0.1)];
    let r = tx(s.doc, [svk(s.tall, s.picture, { x: xs, y: ys })]);
    expect(ov(r.doc, s.tall, s.picture)).toEqual({ keyframes: { x: xs, y: ys } });
    expect(r.results[0]!.output).toEqual({ keyframes: { x: xs, y: ys }, total: 4 });
    expect(r.affectedIds).toEqual([s.tall]);
    expect(masterOf(r.doc)).toBe(masterOf(s.doc));
    expect(r.doc.variants[s.square]).toEqual(s.doc.variants[s.square]);
    expect(undone(s.doc, r.doc)).toEqual(s.doc);
    // replace x only: y kept
    const d1 = r.doc;
    const xs2 = [key(5, -0.3)];
    r = tx(d1, [svk(s.tall, s.picture, { x: xs2 })]);
    expect(ov(r.doc, s.tall, s.picture)!.keyframes).toEqual({ x: xs2, y: ys });
    expect(undone(d1, r.doc)).toEqual(d1);
    // null clears one property; the static transform of the override survives every clear
    const d2 = tx(r.doc, [{ op: 'set_variant_override', args: { variantId: s.tall, clipId: s.picture, transform: { scale: 1.4 } } }]).doc;
    r = tx(d2, [svk(s.tall, s.picture, { y: null })]);
    expect(ov(r.doc, s.tall, s.picture)).toEqual({ transform: { scale: 1.4 }, keyframes: { x: xs2 } });
    r = tx(r.doc, [svk(s.tall, s.picture, { x: null })]);
    expect(ov(r.doc, s.tall, s.picture)).toEqual({ transform: { scale: 1.4 } }); // an empty keyframes object is deleted
    r = tx(d2, [svk(s.tall, s.picture, null)]);
    expect(ov(r.doc, s.tall, s.picture)).toEqual({ transform: { scale: 1.4 } });
    expect(undone(d2, r.doc)).toEqual(d2);
    // keys null on an override that held only keys deletes the override
    r = tx(d1, [svk(s.tall, s.picture, null)]);
    expect(ov(r.doc, s.tall, s.picture)).toBeUndefined();
    expect(r.doc.variants).toEqual(s.doc.variants);
    expect(r.results[0]!.output).toEqual({ keyframes: null, total: 0 });
  });
  it('keys outside the clip (before 0, after its end) are accepted, as master keys after a split', () => {
    const s = setup();
    const xs = [key(-30, 0.1), key(500, -0.2)];
    const r = tx(s.doc, [svk(s.tall, s.picture, { x: xs })]);
    expect(ov(r.doc, s.tall, s.picture)!.keyframes!.x).toEqual(xs);
    expect(validateProject(r.doc)).toEqual([]);
  });
  it('the projected framing takes the keys in that format only', () => {
    const s = setup();
    const r = tx(s.doc, [svk(s.tall, s.picture, { x: [key(0, 0.4), key(60, -0.4)] })]);
    expect(transformAt(clipOf(projectVariant(r.doc, s.tall), s.picture), f(30)).x).toBeCloseTo(0, 12);
    expect(transformAt(clipOf(projectVariant(r.doc, s.square), s.picture), f(30))).toEqual(transformAt(clipOf(r.doc, s.picture), f(30)));
  });
});

describe.runIf(SUBJECT_OPS_BUILT)('set_variant_keyframes: refusals in order', () => {
  const near = (doc: ProjectDocument, variantId: string, n: number) => {
    // n format keys on overrides of clips that are gone (overrides outlive clips, so the document stays valid)
    const d = structuredClone(doc);
    for (let c = 0; n > 0; c++) { const k = Math.min(2000, n); d.variants[variantId]!.overrides[`clp_gone${c}`] = { keyframes: { x: Array.from({ length: k }, (_, j) => key(j, 0)) } }; n -= k; }
    expect(validateProject(d)).toEqual([]);
    return d;
  };
  it('variant → clip → pictureOnly → off-grid time → cap; nothing changes on any refusal', () => {
    const s = setup();
    const x = [key(0, 0.1)];
    let e = refusal(() => tx(s.doc, [svk('var_none', 'clp_none', { x })]));
    expect([e.code, e.message]).toEqual(['not_found', 'variant var_none not found']);
    e = refusal(() => tx(s.doc, [svk(s.tall, 'clp_none', { x })]));
    expect([e.code, e.message]).toEqual(['not_found', 'clip clp_none not found']);
    const offGrid = [{ time: T.rt(1, 7), value: 0, easing: 'linear' }];
    // pictureOnly before the grid: a title with an off-grid key is refused as a title
    e = refusal(() => tx(s.doc, [svk(s.tall, s.title, { x: offGrid })]));
    expect([e.code, e.message, e.hint, e.details.why]).toEqual([SUBJECT_REFUSALS.pictureOnly.code, SUBJECT_REFUSALS.pictureOnly.message(), SUBJECT_REFUSALS.pictureOnly.hint, 'format_keys_picture_only']);
    e = refusal(() => tx(s.doc, [svk(s.tall, s.picture, { y: offGrid })]));
    expect([e.code, e.message.startsWith('keys.y time must fall on a 30/1 fps frame boundary')]).toEqual(['invalid_args', true]);
    // the grid before the cap
    const full = near(s.doc, s.square, MAX_FORMAT_KEYS_TOTAL - 1000);
    e = refusal(() => tx(full, [svk(s.tall, s.picture, { x: [...Array.from({ length: 1999 }, (_, j) => key(j, 0)), ...offGrid] })]));
    expect(e.code).toBe('invalid_args');
    // the cap on the document after the change: 23,000 + 1,000 is accepted, + 1,001 is refused
    expect(formatKeyCount(tx(full, [svk(s.tall, s.picture, { x: Array.from({ length: 1000 }, (_, j) => key(j, 0)) })]).doc)).toBe(MAX_FORMAT_KEYS_TOTAL);
    e = refusal(() => tx(full, [svk(s.tall, s.picture, { x: Array.from({ length: 1001 }, (_, j) => key(j, 0)) })]));
    expect([e.code, e.message, e.details.why, e.details.total]).toEqual(['out_of_bounds', SUBJECT_REFUSALS.cap.message(MAX_FORMAT_KEYS_TOTAL + 1, MAX_FORMAT_KEYS_TOTAL), 'format_keys_cap', MAX_FORMAT_KEYS_TOTAL + 1]);
    // replacing keys counts only what stays: a document at the cap may replace a list by a shorter one
    const atCap = tx(full, [svk(s.tall, s.picture, { x: Array.from({ length: 1000 }, (_, j) => key(j, 0)) })]).doc;
    expect(formatKeyCount(tx(atCap, [svk(s.tall, s.picture, { x: [key(0, 0)] })]).doc)).toBe(MAX_FORMAT_KEYS_TOTAL - 999);
  });
  it('pictureOnly: titles, caption cues, sound, adjustment clips and drawn clips are refused', () => {
    const s = setup();
    let d = tx(s.doc, [{ op: 'add_adjustment', args: { span: 'edit' } }]).doc;
    const adj = Object.values(d.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((c) => c.type === 'adjustment')!.id;
    d = tx(d, [{ op: 'add_ink', args: { start: f(30), strokes: [{ brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: [1000, 1100, 1200], y: [-500, -500, -500], t: [0, 20, 40] }] } }]).doc;
    const ink = Object.values(d.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((c) => c.type === 'drawn')!.id;
    for (const id of [s.title, s.cue, s.sound, adj, ink]) {
      const e = refusal(() => tx(d, [svk(s.tall, id, { x: [key(0, 0.1)] })]));
      expect([id, e.details.why]).toEqual([id, 'format_keys_picture_only']);
    }
    // a picture on another picture track is accepted (format keys are not a timeline edit, so the track lock does not stop them, as set_variant_override)
    expect(tx(d, [svk(s.tall, s.lockedClip, { x: [key(0, 0.1)] })]).doc.variants[s.tall]!.overrides[s.lockedClip]!.keyframes).toBeDefined();
  });
});

describe('validation of format keys (validate.ts)', () => {
  const withKeys = (doc: ProjectDocument, v: string, c: string, keyframes: unknown) => { const d = structuredClone(doc); d.variants[v]!.overrides[c] = { keyframes } as never; return d; };
  const codes = (d: ProjectDocument) => validateProject(d).map((i) => i.code);
  it('only on media clips of video tracks; an override whose clip is gone keeps its keys and stays valid', () => {
    const s = setup();
    expect(codes(withKeys(s.doc, s.tall, s.picture, { x: [key(0, 0.1)] }))).toEqual([]);
    for (const id of [s.title, s.sound, s.cue]) expect(codes(withKeys(s.doc, s.tall, id, { x: [key(0, 0.1)] }))).toEqual(['format_keys_target']);
    const d = withKeys(s.doc, s.tall, s.picture, { x: [key(0, 0.1)] });
    const gone = tx(d, [{ op: 'delete_clip', args: { clipId: s.picture } }]).doc;
    expect(gone.variants[s.tall]!.overrides[s.picture]!.keyframes).toEqual({ x: [key(0, 0.1)] });
    expect(codes(gone)).toEqual([]);
  });
  it('the master keys\' rules: frame-aligned, ordered, unique times, values in range, bezier handles exactly with bezier, no empty list', () => {
    const s = setup();
    const at = (keys: unknown, prop = 'x') => codes(withKeys(s.doc, s.tall, s.picture, { [prop]: keys }));
    expect(at([{ time: T.rt(1, 7), value: 0, easing: 'linear' }])).toEqual(['not_frame_aligned']);
    expect(at([key(10, 0), key(5, 0)])).toEqual(['unsorted_keyframes']);
    expect(at([key(5, 0), key(5, 0.1)])).toEqual(['unsorted_keyframes']);
    expect(at([key(5, 5)])).toEqual(['keyframe_out_of_range']);
    expect(at([key(5, 0)], 'scale')).toEqual(['keyframe_out_of_range']);
    expect(at([key(0, 0, 'bezier'), key(5, 1)])).toEqual(['keyframe_curve']);
    expect(at([{ ...key(0, 0), bezier: [0.2, 0, 0.8, 1] }, key(5, 1)])).toEqual(['keyframe_curve']);
    expect(at([{ ...key(0, 0, 'bezier'), bezier: [0.2, 0, 0.8, 1] }, key(5, 0.5, 'smooth'), key(9, 1)])).toEqual([]);
    expect(at([])).toEqual(['empty_keyframes']);
  });
});

describe('projection for formats without the field (plan checks 2/3, pure form)', () => {
  it('a format without keyframes projects exactly the old rule: static values merged, the master keys of overridden properties removed, the rest kept byte for byte', () => {
    const s = setup();
    const d = tx(s.doc, [
      { op: 'set_variant_override', args: { variantId: s.tall, clipId: s.picture, transform: { y: 0.2, rotation: 3 } } },
      { op: 'set_variant_override', args: { variantId: s.tall, clipId: s.title, transform: { x: -0.2 }, text: 'קצר' } },
      { op: 'set_variant_override', args: { variantId: s.square, clipId: s.picture, hidden: true } },
    ]).doc;
    for (const v of [s.tall, s.square]) {
      const out = projectVariant(d, v);
      for (const seq of Object.values(d.sequences)) for (const tr of seq.tracks) for (const c of tr.clips) {
        const o = Object.hasOwn(d.variants[v]!.overrides, c.id) ? d.variants[v]!.overrides[c.id] : undefined;
        const shown = Object.values(out.sequences).flatMap((q) => q.tracks.flatMap((t) => t.clips)).find((x) => x.id === c.id);
        if (o?.hidden) { expect(shown).toBeUndefined(); continue; }
        expect(shown!.transform).toEqual({ ...c.transform, ...o?.transform });
        const kept = Object.fromEntries(ANIMATABLE.filter((p) => c.keyframes?.[p] && o?.transform?.[p] === undefined).map((p) => [p, c.keyframes![p]]));
        expect(shown!.keyframes ?? {}).toEqual(kept);
      }
    }
  });
  it('with format x keys, the master scale keys still apply in that format', () => {
    const s = setup();
    if (!SUBJECT_OPS_BUILT) return;
    const r = tx(s.doc, [svk(s.tall, s.picture, { x: [key(0, 0.3)] })]);
    const shown = clipOf(projectVariant(r.doc, s.tall), s.picture);
    expect(shown.keyframes).toEqual({ x: [key(0, 0.3)], scale: clipOf(r.doc, s.picture).keyframes!.scale });
  });
});
