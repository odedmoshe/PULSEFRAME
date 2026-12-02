/**
 * «עקבו אחרי הדמות» pre-pass contracts (wave 8 subject; subjectContract.ts). The projection rule (verifier C5) is lead-built here and
 * its first test failed before variants.ts learned the field; set_variant_override keeping format keys holds already and is pinned.
 * The rest are W1/W2 todos named after the plan's checks.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  ASSISTANT_EXCLUDED_OPS, FORMAT_KEY_PROPS, formatKeyCount, hasFormatKeys, learnRow, listOps, MAX_FORMAT_KEYS_TOTAL, MAX_FORMAT_PLAN_OPS, OpError, planFormatReframe, projectVariant,
  ProjectSchema, sampleKeyframes, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, SubjectNotBuiltError, transformAt, TRANSFORM_RANGE, validateProject, VariantOverrideSchema, type Keyframe, type ProjectDocument,
} from './index.ts';
import { clipOf, f, project, refusal, tx, undone } from './gradeCurves.testFixture.ts';

const key = (frame: number, value: number): Keyframe => ({ time: f(frame), value, easing: 'linear' });
/** A project with a 9:16 format; the picture has master x and scale keys (a Ken Burns move). */
function keyed() {
  const p = project();
  let r = tx(p.doc, [{ op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
  const variantId = r.results[0]!.output!.variantId as string;
  r = tx(r.doc, [{ op: 'replace_clip_keyframes', args: { clipId: p.picture, property: 'x', keys: [key(0, -0.1), key(60, 0.1)] } }, { op: 'replace_clip_keyframes', args: { clipId: p.picture, property: 'scale', keys: [key(0, 1), key(119, 1.2)] } }]);
  return { ...p, doc: r.doc, variantId };
}
/** Format keys written straight into the document (the op is not built yet; W1's body writes exactly this shape). */
function withFormatKeys(doc: ProjectDocument, variantId: string, clipId: string, keys: NonNullable<ProjectDocument['variants'][string]['overrides'][string]['keyframes']>, transform?: Record<string, number>): ProjectDocument {
  const d = structuredClone(doc);
  d.variants[variantId]!.overrides[clipId] = { ...d.variants[variantId]!.overrides[clipId], ...(transform ? { transform } : {}), keyframes: keys };
  return d;
}

describe('the schema field (additive, optional)', () => {
  it('VariantOverride accepts x/y/scale keys and refuses any other property or extra key', () => {
    expect(VariantOverrideSchema.safeParse({ keyframes: { x: [key(0, 0.1)], y: [key(3, -0.2)], scale: [key(0, 1.1)] } }).success).toBe(true);
    expect(VariantOverrideSchema.safeParse({ keyframes: { rotation: [key(0, 1)] } }).success).toBe(false);
    expect(VariantOverrideSchema.safeParse({ keyframes: { x: [{ ...key(0, 0), extra: 1 }] } }).success).toBe(false);
    expect(FORMAT_KEY_PROPS).toEqual(['x', 'y', 'scale']);
  });
  it('a document with format keys parses and validates; formatKeyCount and hasFormatKeys read it', () => {
    const p = keyed();
    const d = withFormatKeys(p.doc, p.variantId, p.picture, { x: [key(0, 0.2), key(30, 0.3)], y: [key(10, 0.05)] });
    expect(ProjectSchema.safeParse(d).success).toBe(true);
    expect(validateProject(d)).toEqual([]);
    expect(formatKeyCount(d)).toBe(3);
    expect(hasFormatKeys(d, p.picture)).toBe(true);
    expect(hasFormatKeys(d, p.title)).toBe(false);
    expect(formatKeyCount(p.doc)).toBe(0);
    expect(MAX_FORMAT_KEYS_TOTAL).toBe(24_000);
    expect(MAX_FORMAT_PLAN_OPS).toBe(200);
  });
});

describe('projection: format keys win like master keys (C5)', () => {
  it('format x keys replace the master x keys in that format only; the master scale keys still apply (failed before the projection step)', () => {
    const p = keyed();
    const fx = [key(0, 0.25), key(60, -0.25)];
    const d = withFormatKeys(p.doc, p.variantId, p.picture, { x: fx });
    const shown = clipOf(projectVariant(d, p.variantId), p.picture);
    expect(shown.keyframes?.x).toEqual(fx);
    expect(shown.keyframes?.scale).toEqual(clipOf(d, p.picture).keyframes?.scale);
    expect(transformAt(shown, f(30)).x).toBe(sampleKeyframes(fx, f(30), TRANSFORM_RANGE.x));
    // the master is untouched
    expect(clipOf(d, p.picture).keyframes?.x).toEqual([key(0, -0.1), key(60, 0.1)]);
  });
  it('keys win over the format\'s static value of the same property; before the first key the first key holds', () => {
    const p = keyed();
    const d = withFormatKeys(p.doc, p.variantId, p.picture, { y: [key(30, 0.2), key(60, 0.3)] }, { y: -0.4, x: 0.15 });
    const shown = clipOf(projectVariant(d, p.variantId), p.picture);
    expect(transformAt(shown, f(0)).y).toBe(0.2);
    expect(transformAt(shown, f(90)).y).toBe(0.3);
    // a static x without format x keys still stops the master x animation (unchanged rule)
    expect(shown.keyframes?.x).toBeUndefined();
    expect(transformAt(shown, f(45)).x).toBe(0.15);
  });
  it('a format without the field projects exactly as before; an empty list changes nothing', () => {
    const p = keyed();
    const d = tx(p.doc, [{ op: 'set_variant_override', args: { variantId: p.variantId, clipId: p.picture, transform: { scale: 1.3 } } }]).doc;
    const before = projectVariant(d, p.variantId);
    expect(projectVariant(withFormatKeys(d, p.variantId, p.picture, { x: [] }), p.variantId).sequences).toEqual(before.sequences);
    expect(clipOf(before, p.picture).keyframes?.x).toEqual([key(0, -0.1), key(60, 0.1)]);
  });
  it('the projected keys are a copy: changing the projection never reaches the stored format keys', () => {
    const p = keyed();
    const d = withFormatKeys(p.doc, p.variantId, p.picture, { x: [key(0, 0.1)] });
    const out = projectVariant(d, p.variantId);
    clipOf(out, p.picture).keyframes!.x![0]!.value = 9;
    expect(d.variants[p.variantId]!.overrides[p.picture]!.keyframes!.x![0]!.value).toBe(0.1);
  });
});

describe('set_variant_override keeps format keys (C5: unchanged op, digest unmoved)', () => {
  it('a transform, transform null, hidden and back leave the keys as they were; one undo is exact', () => {
    const p = keyed();
    const keys = { x: [key(0, 0.2), key(30, 0.3)] };
    const d = withFormatKeys(p.doc, p.variantId, p.picture, keys);
    let r = tx(d, [{ op: 'set_variant_override', args: { variantId: p.variantId, clipId: p.picture, transform: { x: 0.4, scale: 1.2 } } }]);
    expect(r.doc.variants[p.variantId]!.overrides[p.picture]!.keyframes).toEqual(keys);
    expect(undone(d, r.doc)).toEqual(d);
    r = tx(r.doc, [{ op: 'set_variant_override', args: { variantId: p.variantId, clipId: p.picture, transform: null } }, { op: 'set_variant_override', args: { variantId: p.variantId, clipId: p.picture, hidden: true } }, { op: 'set_variant_override', args: { variantId: p.variantId, clipId: p.picture, hidden: false } }]);
    expect(r.doc.variants[p.variantId]!.overrides[p.picture]).toEqual({ keyframes: keys });
  });
});

describe('set_variant_keyframes registration', () => {
  it('is public, excluded from the assistant, LEARN no(formats)', () => {
    const op = listOps().find((o) => o.name === 'set_variant_keyframes');
    expect(op && !op.internal).toBe(true);
    expect(ASSISTANT_EXCLUDED_OPS).toContain('set_variant_keyframes');
    expect(learnRow('set_variant_keyframes')).toMatchObject({ learn: 'no' });
  });
  it.runIf(!SUBJECT_OPS_BUILT)('until W1 builds it, it refuses notBuilt and changes nothing', () => {
    const p = keyed();
    const e = refusal(() => tx(p.doc, [{ op: 'set_variant_keyframes', args: { variantId: p.variantId, clipId: p.picture, keys: { x: [key(0, 0.1)] } } }]));
    expect(e).toBeInstanceOf(OpError);
    expect([e.code, e.message, e.details.why]).toEqual(['unknown_op', SUBJECT_REFUSALS.notBuilt.message(), 'subject_not_built']);
  });
  it('the planner is a typed not-built stub until W2', () => {
    const p = keyed();
    expect(() => planFormatReframe(p.doc, p.variantId, { framing: 1 })).toThrow(SubjectNotBuiltError);
  });
  // W1 (plan check 1, verify C8): the op body
  it.todo('W1 check 1: set_variant_keyframes sets, replaces per property, clears (null and keys null) and undoes exactly; the master and the other formats are byte-unchanged');
  it.todo('W1: refusals in order — variant, clip, pictureOnly (title, drawn, caption, adjustment, sound), off-grid time (assertAligned), cap above MAX_FORMAT_KEYS_TOTAL counted on the document after the change; a key outside the clip is accepted');
  it.todo('W1: validation — format keys only on media clips of video tracks (validate.ts), the master keys\' rules (frame-aligned, ordered, unique times, bezier handles), an override whose clip is gone keeps its keys (overrides outlive clips)');
  it.todo('W1 check 2/3: projection goldens over the phase12 fixtures are byte-identical for formats without the field; with x/y keys the master\'s scale keys still apply');
  // W2 (plan checks 5–8 in pure form)
  it.todo('W2: planFormatReframe on a known track: x keys from cameraPath unchanged, y from the swapped-axes call; |Δ| per frame ≤ maxSpeed/fps + ε; |value| ≤ the cover clamp (no fill colour at the edges)');
  it.todo('W2: an axis that does not move gets a static set_variant_override value (never null) and master_animation_replaced when master keys existed; rotated/follow/backdrop clips skipped with their warnings; stills centred');
  it.todo('W2: planTooLarge above MAX_FORMAT_PLAN_OPS, cap above MAX_FORMAT_KEYS_TOTAL, badSubject for a track of another file; plans through projectOutput with a sequence id');
  it('a format key time is a rational (no float seconds)', () => {
    expect(key(3, 0).time).toEqual(T.frameTime(3, { num: 30, den: 1 }));
  });
});
