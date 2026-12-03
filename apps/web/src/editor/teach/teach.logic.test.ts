/**
 * The pure logic of the teach interface (wave 8; W3). The lesson routine of core is not merged when this is written: where a plan is
 * needed the tests pass a LABELLED STAND-IN (`standIn`, never used by the product, which always passes core's planApplyLesson).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, type ApplyLessonArgs, type DerivedLesson, type LessonPlan } from '@pulseframe/core';
import { readFileSync } from 'node:fs';
import { chipClipId, clipAndPartners, clipRows, detailPairs, eventNamesAny, honestLines, lessonClipId, offeredClips, planOf } from './teach.logic.ts';

const f = (n: number) => T.frameTime(n, { num: 30, den: 1 });
const made = applyTransaction(createProject({ id: 'p', name: 't' }), [
  { op: 'add_text', args: { text: 'a', start: f(0), duration: f(30) } },
  { op: 'add_text', args: { text: 'b', start: f(40), duration: f(30) } },
  { op: 'add_text', args: { text: 'c', start: f(80), duration: f(30) } },
], { idSeed: 't', actor: 'test' });
const doc = made.doc;
const ids = Object.values(doc.sequences)[0]!.tracks.flatMap((t) => t.clips).map((c) => c.id);
const part = (key: string, kind: DerivedLesson['parts'][number]['kind'], args: Record<string, unknown> = {}, detail: DerivedLesson['parts'][number]['detail'] = {}) =>
  ({ key, kind, steps: [{ op: 'x', args, fromTx: ['t'] }], detail, sound: false }) as DerivedLesson['parts'][number];
const lesson: DerivedLesson = { clipId: ids[0]!, revision: 1, parts: [part('speed', 'speed'), part('effect', 'effect', { type: 'light.strobe' }), part('gain', 'gain')], notLearned: [], window: { stop: 'created', learningRows: 3, scannedRows: 9 }, method: 'm' };
/** STAND-IN for core planApplyLesson (test only): every target gets every part; the second target has no sound. */
const standIn = (_d: unknown, a: ApplyLessonArgs): LessonPlan => ({
  applied: a.targets.flatMap((clipId, i) => a.parts.filter((p) => !(i === 1 && p.kind === 'gain')).map((p) => ({ clipId, part: p.key }))),
  skipped: a.targets.flatMap((clipId, i) => (i === 1 ? a.parts.filter((p) => p.kind === 'gain').map((p) => ({ clipId, part: p.key, code: 'no_sound' as const, message: 'no sound' })) : [])),
  rounded: [],
});

describe('who sees the chip', () => {
  it('only the owner\'s own session, one selected clip, no format viewed', () => {
    expect(chipClipId({ actor: 'user:local', selection: ['c'], viewVariantId: null })).toBe('c');
    expect(chipClipId({ actor: 'agent:x', selection: ['c'], viewVariantId: null })).toBeNull();
    expect(chipClipId({ actor: null, selection: ['c'], viewVariantId: null })).toBeNull();
    expect(chipClipId({ actor: 'user:local', selection: ['c', 'd'], viewVariantId: null })).toBeNull();
    expect(chipClipId({ actor: 'user:local', selection: [], viewVariantId: null })).toBeNull();
    expect(chipClipId({ actor: 'user:local', selection: ['c'], viewVariantId: 'v' })).toBeNull();
  });
  it('never asks for a clip the document no longer holds (an undo removed it while it stayed selected; final audit F3a)', () => {
    const own = { actor: 'user:local', viewVariantId: null };
    expect(lessonClipId({ ...own, selection: [ids[1]!], doc })).toBe(ids[1]);
    const undone = applyTransaction(doc, [{ op: 'delete_clip', args: { clipId: ids[1]! } }], { idSeed: 'u', actor: 'test' }).doc;
    expect(chipClipId({ ...own, selection: [ids[1]!] })).toBe(ids[1]); // the selection still names it…
    expect(lessonClipId({ ...own, selection: [ids[1]!], doc: undone })).toBeNull(); // …but the chip does not ask
    expect(lessonClipId({ ...own, selection: [ids[1]!], doc: null })).toBeNull();
    expect(lessonClipId({ ...own, actor: 'agent:x', selection: [ids[0]!], doc })).toBeNull();
    // the chip uses it, and drops a request still out when the clip goes (aborted, so the browser logs no 404)
    const chip = readFileSync(new URL('./TeachChip.tsx', import.meta.url), 'utf8');
    expect(chip).toMatch(/lessonClipId\(state\)/);
    expect(chip).toMatch(/deriveLesson\(projectId, clipId, abort\.signal\)/);
    expect(chip).toMatch(/abort\.abort\(\)/);
  });
  it('a revision event concerns the clip or a partner', () => {
    expect(clipAndPartners(doc, ids[0]!)).toEqual([ids[0]]);
    expect(eventNamesAny({ affectedIds: ['z', ids[1]!] }, [ids[1]!])).toBe(true);
    expect(eventNamesAny({ affectedIds: ['z'] }, [ids[1]!])).toBe(false);
    expect(eventNamesAny(undefined, [ids[1]!])).toBe(false);
  });
});
describe('the clips offered', () => {
  it('the source is left out, the track list is in time order and capped', () => {
    const o = offeredClips(doc, ids[1]!);
    expect(o.clips.map((c) => c.id)).toEqual([ids[0], ids[2]]);
    expect(o.sameTrack).toEqual([ids[0], ids[2]]);
    expect(o.all).toBe(2);
    expect(offeredClips(doc, 'nope').clips).toEqual([]);
  });
});
describe('honest lines', () => {
  it('look or effect: no preview and same steps; no adapter only when known absent; light for a light* effect; absolute for any ticked part', () => {
    expect(honestLines(lesson, ['speed', 'effect'], true)).toEqual({ lookNoPreview: true, lookNoAdapter: false, sameSteps: true, absolute: true, light: true, speedApprox: false });
    expect(honestLines(lesson, ['speed', 'effect'], false).lookNoAdapter).toBe(true);
    expect(honestLines(lesson, ['speed', 'effect'], null).lookNoAdapter).toBe(false);
    expect(honestLines(lesson, ['speed', 'gain'], false)).toEqual({ lookNoPreview: false, lookNoAdapter: false, sameSteps: false, absolute: true, light: false, speedApprox: false });
    expect(honestLines(lesson, [], true).absolute).toBe(false);
    const calm = { parts: [part('effect', 'effect', { type: 'color.sepia' })] };
    expect(honestLines(calm, ['effect'], true).light).toBe(false);
  });
  it('integration: a speed part folded from two or more speed changes (fold `last`) says it is approximate; one change does not', () => {
    const two = { parts: [{ ...part('speed', 'speed'), steps: [{ op: 'set_clip_speed', args: {}, fromTx: ['t1', 't2'] }] }] };
    expect(honestLines(two, ['speed'], true).speedApprox).toBe(true);
    expect(honestLines(two, [], true).speedApprox).toBe(false);
    expect(honestLines(lesson, ['speed'], true).speedApprox).toBe(false);
  });
});
describe('rows and plans', () => {
  it('a row is applies, partly or skipped from the plan itself', () => {
    const args = [ids[1]!, ids[2]!];
    const p = planOf(doc, lesson, ['speed', 'gain'], args, 'he', standIn);
    expect(p.ok).toBe(true);
    if (p.ok !== true) return;
    const rows = clipRows(p.plan, args);
    expect(rows.map((r) => r.state)).toEqual(['applies', 'partly']);
    expect(rows[1]!.skips[0]).toMatchObject({ part: 'gain', code: 'no_sound' });
    expect(clipRows({ applied: [], skipped: [{ clipId: 'q', part: 'gain', code: 'no_sound', message: 'm' }], rounded: [{ clipId: 'q', part: 'fades', by: f(1), frames: 3 }] }, ['q'])[0]).toMatchObject({ state: 'skipped', rounded: [{ part: 'fades', frames: 3 }] });
    expect(p.args.parts.map((x) => x.key)).toEqual(['speed', 'gain']);
  });
  it('nothing ticked or no clip plans nothing; a refusal becomes words; the 200 cap is kept', () => {
    expect(planOf(doc, lesson, [], [ids[1]!], 'he', standIn).ok).toBe('nothing');
    expect(planOf(doc, lesson, ['speed'], [], 'he', standIn).ok).toBe('nothing');
    const boom = planOf(doc, lesson, ['speed'], [ids[1]!], 'en', () => { throw new Error('the lesson has 99 steps; at most 64'); });
    expect(boom).toMatchObject({ ok: false });
    expect(planOf(doc, lesson, ['speed'], Array.from({ length: 201 }, (_, i) => `c${i}`), 'en', standIn).ok).toBe(false);
  });
  it('the details show machine values only, at most four', () => {
    expect(detailPairs({ edge: 'start', frames: 10, off: false, a: null, b: '', c: 1, d: 2, e: 3 })).toEqual(['Edge start', 'Frames ⁨10⁩', 'Off no']);
    expect(detailPairs({ scale: 1.25, color: '#ffcc00' }, 'he')).toEqual(['גודל ⁨1.25⁩', 'צבע ⁨#ffcc00⁩']);
  });
});

describe('every property a learned part can show has a name (round 2 V5 of the visual audit)', () => {
  it('the keys of every op a lesson learns (lesson.ts), one level into object arguments, are in the shared dictionary', async () => {
    const { readFileSync } = await import('node:fs');
    const { getOp } = await import('@pulseframe/core');
    const { PROPERTY_NAMES } = await import('@pulseframe/i18n');
    const src = readFileSync(new URL('../../../../../packages/core/src/lesson.ts', import.meta.url), 'utf8');
    const ops = [...new Set([...src.slice(src.indexOf('switch (c.op)'), src.indexOf('a learnable op this routine does not know')).matchAll(/case '([a-z_]+)'/g)].map((m) => m[1]!))];
    expect(ops.length).toBeGreaterThan(20);
    const shape = (s: any): Record<string, unknown> | null => { let x = s; for (let i = 0; i < 6 && x; i++) { if (x.shape) return x.shape; x = x._def?.innerType ?? x._def?.schema ?? x._zod?.def?.innerType; } return null; };
    const keys = new Set<string>(['seconds', 'off']); // added by the lesson itself (trim and stabilise)
    for (const op of ops) { const sh = shape((getOp(op) as any)?.args); expect(sh, op).not.toBeNull(); for (const [k, v] of Object.entries(sh!)) { keys.add(k); const inner = shape(v); if (inner) for (const k2 of Object.keys(inner)) keys.add(k2); } }
    // ids and plumbing a lesson removes before it shows a detail (lesson.ts deletes clipId; timescale/value are a rational time's parts)
    for (const k of ['clipId', 'timescale', 'value', 'params', 'style', 'modulator', 'stabilise', 'to']) keys.delete(k);
    expect([...keys].filter((k) => !PROPERTY_NAMES[k])).toEqual([]);
  });
});
