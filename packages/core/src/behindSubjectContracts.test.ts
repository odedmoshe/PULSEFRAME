/**
 * «מאחורי הדמות» (wave 8 behind): the contract of core subject.ts, the validation of subjectValidate.ts and the two operations of
 * behindSubjectOps.ts. Every refusal fires with its own sentence and verifier name; the first-minute action is ONE commit of two ops with
 * one undo; a polygon is accepted without a box and stored with the derived one (verifier C12); a still refuses a motion track (C7);
 * a document without the fields is byte-identical; the assistant never offers the ops (C8); the gated template «טקסט מאחורי הדמות»
 * stays gated with its reason unchanged (C9).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { behindSetup, clipOf, f, tx } from './subject.testFixture.ts';
import {
  applyTransaction, assistantOps, ASSISTANT_EXCLUDED_OPS, BEHIND_OPS, BEHIND_REFUSAL_NAMES, BEHIND_REFUSALS, creativeProjection, diffEntities, ELLIPSE_SEGMENTS,
  getOp, MAX_SUBJECT_POINTS, MODEL_GATED_TEMPLATES, OpError, polygonBox, ProjectSchema, subjectQuantise, restoreEntities, ST, subjectPlacement, subjectPolygon, validateProject,
  type MediaClip, type OpCall, type ProjectDocument, type Subject, type TextClip,
} from './index.ts';

const ELLIPSE = { source: 'shape' as const, shape: 'ellipse' as const, x: 0.1, y: -0.05, width: 0.3, height: 0.5 };
const refusal = (doc: ProjectDocument, ops: OpCall[]): OpError => { try { tx(doc, ops); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('not refused'); };
const undoes = (before: ProjectDocument, after: ProjectDocument) => {
  const back = structuredClone(after);
  restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before })));
  return creativeProjection(back) === creativeProjection(before);
};

describe('set_clip_subject', () => {
  it('stores an ellipse with defaults (fixed, no feather), quantised; the output is the stored subject; undo is exact', () => {
    const s = behindSetup();
    const r = tx(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, x: 0.1234567891 } } }]);
    const stored = clipOf(r.doc, s.pic).subject!;
    expect(stored).toEqual({ source: 'shape', shape: 'ellipse', x: 0.123457, y: -0.05, width: 0.3, height: 0.5, motionTrackId: null, feather: 0 });
    expect(r.results[0]!.output).toEqual({ subject: stored });
    expect(validateProject(r.doc)).toEqual([]);
    expect(undoes(s.doc, r.doc)).toBe(true);
    // redraw and remove
    const again = tx(r.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, shape: 'rect', feather: 0.004 } } }]);
    expect(clipOf(again.doc, s.pic).subject).toMatchObject({ shape: 'rect', feather: 0.004 });
    expect(again.results[0]!.summary).toMatch(/^Redrew the subject of "1.mp4" as a rectangle$/);
    const gone = tx(r.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: null } }]);
    expect(clipOf(gone.doc, s.pic).subject).toBeUndefined();
    expect(JSON.stringify(gone.doc.sequences)).toBe(JSON.stringify(s.doc.sequences));
  });
  it('C12: a polygon is given its points only; its box is worked out, stored and re-checked exactly by validation', () => {
    const s = behindSetup();
    const points: [number, number][] = [[-0.2, -0.3], [0.25, -0.1], [0.1, 0.4], [-0.15, 0.2]];
    const r = tx(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points } } }]);
    const stored = clipOf(r.doc, s.pic).subject!;
    expect(stored.points).toEqual(points);
    expect({ x: stored.x, y: stored.y, width: stored.width, height: stored.height }).toEqual(polygonBox(points));
    expect(validateProject(r.doc)).toEqual([]);
    // a hand-written box that differs from the points is refused by validation
    const bad = structuredClone(r.doc);
    clipOf(bad, s.pic).subject!.width += 1e-9;
    expect(validateProject(bad).map((i) => i.code)).toEqual(['subject_shape']);
    // 32 points are accepted, 33 are refused by the schema
    const many = (k: number) => Array.from({ length: k }, (_, i) => [subjectQuantise(0.4 * Math.cos(i / 5)), subjectQuantise(0.4 * Math.sin(i / 5))] as [number, number]);
    expect(clipOf(tx(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points: many(MAX_SUBJECT_POINTS) } } }]).doc, s.pic).subject!.points).toHaveLength(32);
    expect(refusal(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points: many(33) } } }]).code).toBe('invalid_args');
  });
  it('follows a motion track of its own video file; a still refuses a track (C7); another file\'s track is refused', () => {
    const s = behindSetup();
    const r = tx(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, motionTrackId: s.mtA } } }]);
    expect(clipOf(r.doc, s.pic).subject!.motionTrackId).toBe(s.mtA);
    expect(r.results[0]!.summary).toMatch(/following a motion track$/);
    const still = refusal(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.stillClip, subject: { ...ELLIPSE, motionTrackId: s.mtA } } }]);
    expect([still.code, still.message, still.details.refusal]).toEqual(['incompatible', BEHIND_REFUSALS.trackOnStill.message(), 'subject_track_still']);
    const other = refusal(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, motionTrackId: s.mtB } } }]);
    expect([other.code, other.message, other.details.refusal]).toEqual(['incompatible', BEHIND_REFUSALS.trackOtherFile.message(), 'subject_track_other_file']);
    expect(refusal(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, motionTrackId: 'mtk_none' } } }]).message).toBe('motion track mtk_none not found');
    // a still takes a fixed subject
    expect(clipOf(tx(s.doc, [{ op: 'set_clip_subject', args: { clipId: s.stillClip, subject: ELLIPSE } }]).doc, s.stillClip).subject).toBeDefined();
  });
  it('every refusal of the table fires with its sentence, code and verifier name', () => {
    const s = behindSetup();
    const cases: [keyof typeof BEHIND_REFUSALS, OpCall[], unknown[]][] = [
      ['notPicture', [{ op: 'set_clip_subject', args: { clipId: s.title, subject: ELLIPSE } }], []],
      ['notPicture', [{ op: 'set_clip_subject', args: { clipId: s.sound, subject: ELLIPSE } }], []],
      ['noSubject', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: null } }], []],
      ['shapeBox', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'ellipse', x: 0, y: 0, width: 0.2 } } }], []],
      ['shapeBox', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { ...ELLIPSE, points: [[0, 0], [0.1, 0], [0, 0.1]] } } }], []],
      ['polygonPoints', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points: [[0, 0], [0.1, 0]] } } }], [3, MAX_SUBJECT_POINTS]],
      ['polygonPoints', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', x: 0, points: [[0, 0], [0.1, 0], [0, 0.1]] } } }], [3, MAX_SUBJECT_POINTS]],
      ['tooSmall', [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points: [[0, 0], [0.005, 0], [0, 0.3]] } } }], [0.01]],
      ['behindKind', [{ op: 'set_clip_behind', args: { clipIds: [s.pic], behind: true } }], []],
      ['repeated', [{ op: 'set_clip_behind', args: { clipIds: [s.title, s.title], behind: true } }], []],
    ];
    const seen = new Set<string>();
    for (const [key, ops, values] of cases) {
      const e = refusal(s.doc, ops);
      const r = BEHIND_REFUSALS[key] as { code: string; message: (...a: unknown[]) => string; hint?: string };
      expect({ key, code: e.code, message: e.message, hint: e.hint, name: e.details.refusal }).toEqual({ key, code: r.code, message: r.message(...values), hint: r.hint, name: BEHIND_REFUSAL_NAMES[key] });
      seen.add(key);
    }
    // the multicam refusal is provoked on a tagged copy (set_clip_subject never stores one, so validation needs no rule for it)
    const tagged = structuredClone(s.doc);
    clipOf(tagged, s.pic).multicam = { groupId: 'mcg_x', angleId: 'ang_x' };
    const mc = (() => { try { applyTransaction(tagged, [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: ELLIPSE } }], { idSeed: 'q', actor: 'test' }); } catch (e) { return e as OpError; } return null; })();
    expect([mc?.message, mc?.details.refusal]).toEqual([BEHIND_REFUSALS.multicam.message(), 'subject_multicam']);
    seen.add('multicam');
    // trackOnStill and trackOtherFile are provoked in the test above
    expect([...seen, 'trackOnStill', 'trackOtherFile'].sort()).toEqual(Object.keys(BEHIND_REFUSALS).sort());
    // every hint is a next step
    for (const r of Object.values(BEHIND_REFUSALS)) expect(r.hint?.length).toBeGreaterThan(5);
  });
});

describe('set_clip_behind', () => {
  it('writes true on titles (and drawings), deletes on false, is idempotent; undo is exact', () => {
    const s = behindSetup();
    const r = tx(s.doc, [{ op: 'set_clip_behind', args: { clipIds: [s.title], behind: true } }]);
    expect(clipOf<TextClip>(r.doc, s.title).behind).toBe(true);
    expect(tx(r.doc, [{ op: 'set_clip_behind', args: { clipIds: [s.title], behind: true } }]).doc).toEqual(r.doc);
    const back = tx(r.doc, [{ op: 'set_clip_behind', args: { clipIds: [s.title], behind: false } }]);
    expect('behind' in clipOf<TextClip>(back.doc, s.title)).toBe(false);
    expect(JSON.stringify(back.doc.sequences)).toBe(JSON.stringify(s.doc.sequences));
    expect(undoes(s.doc, r.doc)).toBe(true);
  });
});

describe('the first minute: «מאחורי הדמות» on a title with no subject below is one commit', () => {
  it('[set_clip_subject, set_clip_behind] is one transaction; undoing its entity changes restores the document; redo restores both', () => {
    const s = behindSetup();
    const ops: OpCall[] = [{ op: 'set_clip_subject', args: { clipId: s.pic, subject: { source: 'shape', shape: 'polygon', points: [[-0.1, -0.2], [0.1, -0.2], [0, 0.3]] } } }, { op: 'set_clip_behind', args: { clipIds: [s.title], behind: true } }];
    const r = tx(s.doc, ops);
    expect(r.results.map((x) => x.op)).toEqual(['set_clip_subject', 'set_clip_behind']);
    expect(undoes(s.doc, r.doc)).toBe(true);
    const changes = diffEntities(s.doc, r.doc);
    const redo = structuredClone(s.doc);
    restoreEntities(redo, changes.map((c) => ({ id: c.id, state: c.after })));
    expect(creativeProjection(redo)).toBe(creativeProjection(r.doc));
    expect(clipOf(redo, s.pic).subject?.shape).toBe('polygon');
    expect(clipOf<TextClip>(redo, s.title).behind).toBe(true);
    // a refusal of the second op leaves nothing of the first
    expect(refusal(s.doc, [ops[0]!, { op: 'set_clip_behind', args: { clipIds: [s.picB], behind: true } }]).details.refusal).toBe('behind_kind');
  });
});

describe('validation and the schema', () => {
  it('a document without the fields parses to exactly what it was; behind on a media clip is refused by the strict schema (no stickers)', () => {
    const s = behindSetup();
    expect(ProjectSchema.parse(JSON.parse(JSON.stringify(s.doc)))).toEqual(s.doc);
    const sticker = structuredClone(s.doc) as unknown as { sequences: Record<string, { tracks: { clips: Record<string, unknown>[] }[] }> };
    const c = Object.values(sticker.sequences)[0]!.tracks.flatMap((t) => t.clips).find((x) => x.id === s.picB)!;
    c.behind = true;
    expect(ProjectSchema.safeParse(sticker).success).toBe(false);
    // no matte or cut-out arm is reserved (C10, C11)
    const matte = structuredClone(s.doc);
    (clipOf(matte, s.pic) as unknown as Record<string, unknown>).subject = { source: 'matte', feather: 0 };
    expect(ProjectSchema.safeParse(matte).success).toBe(false);
  });
  it('subject_clip, subject_track and subject_shape fire on hand-made documents', () => {
    const s = behindSetup();
    const put = (clipId: string, subject: Subject) => { const d = structuredClone(s.doc); (clipOf(d, clipId) as MediaClip).subject = subject; return validateProject(d).map((i) => i.code); };
    const base: Subject = { source: 'shape', shape: 'ellipse', x: 0, y: 0, width: 0.2, height: 0.2, motionTrackId: null, feather: 0 };
    expect(put(s.sound, base)).toEqual(['subject_clip']);
    expect(put(s.stillClip, { ...base, motionTrackId: s.mtA })).toEqual(['subject_track']);
    expect(put(s.pic, { ...base, motionTrackId: s.mtB })).toEqual(['subject_track']);
    expect(put(s.pic, { ...base, motionTrackId: 'mtk_none' })).toEqual(['subject_track']);
    expect(put(s.pic, { ...base, points: [[0, 0], [0.1, 0], [0, 0.1]] })).toEqual(['subject_shape']);
    expect(put(s.pic, { ...base, shape: 'polygon' })).toEqual(['subject_shape']);
    expect(put(s.pic, base)).toEqual([]);
  });
});

describe('the pure geometry', () => {
  it('placement: fixed as stored; a point track moves it; a region track also scales offsets and size; nothing rotates', () => {
    const sub: Subject = { source: 'shape', shape: 'polygon', x: 0.05, y: 0, width: 0.2, height: 0.2, points: [[-0.05, -0.1], [0.15, -0.1], [0.05, 0.1]], motionTrackId: 'mtk_a', feather: 0 };
    const point = { id: 'mtk_a', assetId: 'a', name: 'p', kind: 'point' as const, from: 0, x: [6000], y: [5000], q: [100], st: [ST.manual], origin: { method: 'm', params: {}, createdAt: '', createdBy: '', edited: false } };
    expect(subjectPlacement({ ...sub, motionTrackId: null }, null, null)).toEqual({ x: 0.05, y: 0, width: 0.2, height: 0.2, points: sub.points });
    const p = subjectPlacement(sub, point, { x: 6000, y: 5000, s: 1000, q: 100, st: ST.manual, outside: false });
    expect(p.x).toBeCloseTo(0.15, 12); expect(p.width).toBe(0.2); expect(p.points![0]![0]).toBeCloseTo(0.05, 12);
    const region = { ...point, kind: 'region' as const, box: { w: 1000, h: 1000 }, s: [1000] };
    const q = subjectPlacement(sub, region, { x: 5000, y: 5000, s: 2000, q: 100, st: ST.manual, outside: false });
    expect([q.x, q.width, q.height, q.points![1]![0]]).toEqual([0.1, 0.4, 0.4, 0.3]);
  });
  it('polygon: an ellipse is its inscribed 72-gon, a rectangle its 4 corners, a polygon its points', () => {
    const e = subjectPolygon('ellipse', { x: 0, y: 0, width: 1, height: 0.5 });
    expect(e).toHaveLength(ELLIPSE_SEGMENTS);
    expect(e[0]).toEqual([0.5, 0]);
    expect(subjectPolygon('rect', { x: 0, y: 0, width: 0.4, height: 0.2 })).toEqual([[-0.2, -0.1], [0.2, -0.1], [0.2, 0.1], [-0.2, 0.1]]);
    expect(subjectQuantise(-1e-9)).toBe(0); expect(Object.is(subjectQuantise(-1e-9), -0)).toBe(false);
  });
});

describe('neighbours', () => {
  it('C8: both ops are registered public ops and the assistant never offers them', () => {
    for (const op of BEHIND_OPS) {
      expect(getOp(op)?.internal).toBeFalsy();
      expect(ASSISTANT_EXCLUDED_OPS as readonly string[]).toContain(op);
      expect(assistantOps()).not.toContain(op);
    }
  });
  it('C9: the gated template «טקסט מאחורי הדמות» stays gated, its reason word for word', () => {
    const t = MODEL_GATED_TEMPLATES.find((x) => x.id === 'tpl.text-behind-subject')!;
    expect([t.needsModel, t.name.he, t.reason]).toEqual(['video-segmentation', 'טקסט מאחורי הדמות', 'needs a video subject-segmentation model (a matte of the person in every frame), which is not installed on this machine; templates never download models']);
  });
});
