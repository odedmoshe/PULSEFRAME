/**
 * Lead contracts of «למדו אותי פעם אחת» (wave 8 teach; lessonContract.ts, lessonValidate.ts, lessonOps.ts, pairRun.ts).
 * THE TABLE test: every registered op has a LEARN row and every argument key of a learnable op (also inside merged and whole
 * objects) has a kind, so a new op or a new argument fails here until someone classifies it (plan §3.3, verifier C4–C9).
 * THE CATALOGUE test (verifier C5, C6): every string parameter of EFFECTS and AUDIO_EFFECTS is classified carried or never carried,
 * and every frame-count parameter is $frames. Then the validation rules (C12) through validateLessonArgs and through the op.
 * W1 owns the todo rows at the end (they name the plan's checks) and turns them into tests when lesson.ts is built.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, ASSISTANT_EXCLUDED_OPS, assistantOps, AUDIO_EFFECTS, AUDIO_EFFECT_STRING_PARAMS, createProject, EFFECTS, EFFECT_FRAME_PARAMS, EFFECT_NOT_FRAME_PARAMS,
  EFFECT_STRING_PARAMS, getOp, inFixedOrder, LEARN, LEARNABLE_OPS, LESSON_LIMITS, LESSON_OPS_BUILT, LESSON_PART_ORDER, LESSON_REFUSALS, LESSON_STEP_OPS, listOps, OpError, PASTE_ORDER,
  PERSON_OPS, validateLessonArgs, type ArgClass, type LessonPart,
  canonical, deriveLesson, diffEntities, findClip, LESSON_METHOD, lessonArgsOf, planApplyLesson,
  type ApplyLessonOutput, type Clip, type LessonTxRow, type OpCall, type ProjectDocument,
} from './index.ts';

type Zod = { def: { type: string; innerType?: Zod; shape?: Record<string, Zod>; entries?: Record<string, unknown>; checks?: unknown[] }; shape?: Record<string, Zod>; description?: string; regex?: unknown };
const base = (s: Zod): Zod => { let t = s; while (['optional', 'nullable', 'default', 'prefault', 'readonly'].includes(t.def.type) && t.def.innerType) t = t.def.innerType; return t; };
const shapeOf = (s: Zod): Record<string, Zod> | null => { const b = base(s); return b.def.type === 'object' ? (b.shape ?? b.def.shape ?? null) : null; };

describe('the LEARN table (exhaustive)', () => {
  it('every registered op has exactly one row, and no row names an op that does not exist', () => {
    const names = listOps().map((o) => o.name);
    expect(names.filter((n) => !Object.hasOwn(LEARN, n))).toEqual([]);
    expect(Object.keys(LEARN).filter((n) => !getOp(n))).toEqual([]);
  });
  it('a learnable op\'s argument keys equal its schema\'s keys, merged and whole objects too; clipId is the slot', () => {
    const check = (cls: ArgClass, schema: Zod, where: string) => {
      if (typeof cls !== 'object') return;
      const sh = shapeOf(schema);
      expect(sh, `${where} is an object`).toBeTruthy();
      expect(Object.keys(cls.sub).sort(), where).toEqual(Object.keys(sh!).sort());
      if (cls.nullable) expect(['nullable', 'optional'].includes(schema.def.type) || schema.def.type === 'nullable', `${where} nullable`).toBe(true);
      for (const [k, c] of Object.entries(cls.sub)) check(c, sh![k]!, `${where}.${k}`);
    };
    for (const name of LEARNABLE_OPS) {
      const row = LEARN[name]!;
      if (row.learn !== 'yes') continue;
      const sh = shapeOf(getOp(name)!.args as unknown as Zod)!;
      expect(Object.keys(row.args).sort(), name).toEqual(Object.keys(sh).sort());
      expect(row.args.clipId, name).toBe('slot');
      for (const [k, c] of Object.entries(row.args)) check(c, sh[k]!, `${name}.${k}`);
    }
  });
  it('the learnable set after the cuts: 26 ops read, 23 of them steps (the designer listed 29 as "28"; ripple_trim, set_audio_crossfade, apply_lut are cut)', () => {
    expect(listOps().length).toBeGreaterThanOrEqual(161);
    expect(LEARNABLE_OPS.length).toBe(26);
    expect(LESSON_STEP_OPS.length).toBe(23);
    for (const op of ['ripple_trim', 'set_audio_crossfade', 'apply_lut', 'clean_voice', 'set_clip_mask']) expect(LEARN[op], op).toEqual({ learn: 'no', why: 'not_v1' });
    expect([...LEARNABLE_OPS].filter((o) => !LESSON_STEP_OPS.includes(o)).sort()).toEqual(['remove_audio_effect', 'remove_effect', 'update_audio_effect']);
  });
  it('nothing learnable is internal, a person op, a marked-range op, a privacy region or a motion-track op; apply_lesson is excluded from the assistants', () => {
    const forbidden = new Set<string>([...listOps().filter((o) => o.internal).map((o) => o.name), ...PERSON_OPS, 'add_source_range', 'update_source_range', 'remove_source_range', 'set_redact_region', 'create_motion_track', 'attach_motion_track', 'edit_motion_track', 'remove_motion_track', 'set_clip_follow', 'paste_attributes', 'apply_lesson']);
    expect(LEARNABLE_OPS.filter((o) => forbidden.has(o))).toEqual([]);
    for (const o of listOps()) if (o.internal) expect(LEARN[o.name], o.name).toEqual({ learn: 'no', why: 'internal' });
    expect(ASSISTANT_EXCLUDED_OPS as readonly string[]).toContain('apply_lesson');
    expect(assistantOps()).not.toContain('apply_lesson');
  });
  it('C4: the ops that merge partial values are folded key by key (or as the colour grade); C6 frames; C7 positions dropped', () => {
    const fold = (op: string) => (LEARN[op] as { fold: string }).fold;
    for (const op of ['set_clip_transform', 'set_text_animation', 'set_transition_options', 'set_clip_fades', 'update_text']) expect(fold(op), op).toBe('keys');
    expect(fold('animate_clip')).toBe('sides'); // integration: the table says what lesson.ts SidesUnit does (an entrance and an exit fold; a side set again is a new step)
    for (const op of ['apply_look', 'set_colour_grade']) expect(fold(op), op).toBe('grade');
    const args = (op: string) => (LEARN[op] as { args: Record<string, ArgClass> }).args;
    expect((args('set_clip_transform').transform as { kind: string }).kind).toBe('merge');
    expect((args('set_colour_grade').params as { kind: string }).kind).toBe('merge');
    expect((args('update_text').style as { kind: string; sub: Record<string, ArgClass> }).sub.fontFamily).toBe('font');
    expect(args('update_text').text).toBe('words');
    expect((args('set_text_animation').animation as { sub: Record<string, ArgClass> }).sub.inFrames).toBe('frames');
    expect((args('set_clip_stabilise').stabilise as { sub: Record<string, ArgClass> }).sub.zoomPm).toBe('measured');
    for (const op of ['add_effect', 'update_effect']) expect(args(op).index, op).toBe('position');
    for (const op of ['set_transition', 'apply_motion_preset']) expect(args(op).frames, op).toBe('frames');
    for (const op of ['add_effect', 'update_effect', 'remove_effect', 'set_effect_modulator']) expect(fold(op), op).toBe('effect');
    for (const op of ['add_audio_effect', 'update_audio_effect', 'remove_audio_effect', 'apply_audio_preset']) expect(fold(op), op).toBe('soundEffect');
  });
  it('the part order is fixed and every learnable op\'s part is one of it (C10)', () => {
    expect([...LESSON_PART_ORDER]).toEqual(['speed', 'trim', 'transform', 'motion', 'look', 'effect', 'title', 'gain', 'fades', 'soundFx', 'transition', 'stabilise']);
    for (const op of LEARNABLE_OPS) expect(LESSON_PART_ORDER, op).toContain((LEARN[op] as { part: string }).part);
  });
});

describe('the catalogues\' parameters (C5, C6, exhaustive)', () => {
  const walk = (list: readonly { id: string; params: unknown }[], table: Readonly<Record<string, Readonly<Record<string, string>>>>, name: string) => {
    const seen: Record<string, Record<string, string>> = {};
    for (const e of list) for (const [k, s] of Object.entries(shapeOf(e.params as Zod)!)) {
      const b = base(s);
      if (b.def.type === 'number' || b.def.type === 'boolean') continue;
      (seen[e.id] ??= {})[k] = b.def.type === 'enum' ? 'enum' : b.def.type === 'string' ? 'string' : b.def.type;
    }
    // every string or enum parameter has a row; no row names a parameter that is not one
    expect(Object.keys(table).sort(), name).toEqual(Object.keys(seen).sort());
    for (const [id, ps] of Object.entries(seen)) {
      expect(Object.keys(table[id]!).sort(), `${name} ${id}`).toEqual(Object.keys(ps).sort());
      for (const [k, t] of Object.entries(ps)) {
        if (t === 'enum') expect(table[id]![k], `${id}.${k} is an enum`).toBe('enum');
        else expect(['colour', 'words', 'asset', 'measured'], `${id}.${k}`).toContain(table[id]![k]);
      }
    }
  };
  it('every string parameter of EFFECTS is classified (color.lut lut: asset; the date stamp\'s text: words)', () => {
    walk(EFFECTS as unknown as { id: string; params: unknown }[], EFFECT_STRING_PARAMS, 'EFFECTS');
    expect(EFFECT_STRING_PARAMS['color.lut']!.lut).toBe('asset');
    expect(EFFECT_STRING_PARAMS['stylize.date-stamp']!.text).toBe('words');
  });
  it('every string parameter of AUDIO_EFFECTS is classified (the denoise profile and its source: measured)', () => {
    walk(AUDIO_EFFECTS as unknown as { id: string; params: unknown }[], AUDIO_EFFECT_STRING_PARAMS, 'AUDIO_EFFECTS');
    expect(AUDIO_EFFECT_STRING_PARAMS['cleanup.denoise']).toEqual({ profile: 'measured', source: 'measured' });
  });
  it('a colour is a #RRGGBB pattern, never free words', () => {
    for (const e of EFFECTS as unknown as { id: string; params: unknown }[]) for (const [k, s] of Object.entries(shapeOf(e.params as Zod)!))
      if (EFFECT_STRING_PARAMS[e.id]?.[k] === 'colour') {
        const p = base(s) as unknown as { safeParse(v: unknown): { success: boolean } };
        expect([p.safeParse('#1A2B3C').success, p.safeParse('נועה').success, p.safeParse('Noa 1.5.24').success], `${e.id}.${k}`).toEqual([true, false, false]);
      }
  });
  it('every numeric parameter described in frames is classified a frame count or not one, and frame counts are integers', () => {
    for (const e of EFFECTS as unknown as { id: string; params: unknown }[]) for (const [k, s] of Object.entries(shapeOf(e.params as Zod)!)) {
      const b = base(s);
      if (b.def.type !== 'number') continue;
      const desc = s.description ?? b.description ?? '';
      const mentions = /\bframes?\b/.test(desc) && !/fraction of (the )?frame/.test(desc);
      const isF = !!EFFECT_FRAME_PARAMS[e.id]?.includes(k), notF = !!EFFECT_NOT_FRAME_PARAMS[e.id]?.includes(k);
      if (mentions) expect(isF !== notF, `${e.id}.${k} classified once`).toBe(true);
      else expect(isF || notF, `${e.id}.${k} needs no row`).toBe(false);
      if (isF) expect(JSON.stringify(b.def), `${e.id}.${k} integer`).toMatch(/int|safeint/);
    }
  });
});

// ---------- validation (C12) ----------
const R30 = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R30);
const slot = { $slot: 'clip' } as const;
const part = (kind: LessonPart['kind'], key: string, steps: LessonPart['steps']): LessonPart => ({ key, kind, steps });
const ok = (parts: LessonPart[], targets = ['clp_b']) => ({ sourceClipId: 'clp_a', parts, targets });
const code = (fn: () => unknown): string => { try { fn(); } catch (e) { if (e instanceof OpError) return `${e.code}: ${e.message}`; throw e; } return 'ok'; };

describe('lesson validation (lessonValidate.ts)', () => {
  const trim = part('trim', 'trim-start', [{ op: 'trim_clip', args: { clipId: slot, edge: 'start', to: { $edge: 'start', by: f(10) } } }]);
  const gain = part('gain', 'gain', [{ op: 'set_clip_gain', args: { clipId: { $slot: 'sound' }, gain: 0.7 } }]);
  const fades = part('fades', 'fades', [{ op: 'set_clip_fades', args: { clipId: { $slot: 'sound' }, fadeIn: { $dur: f(15) } } }]);
  const look = part('look', 'look', [{ op: 'apply_look', args: { clipId: slot, lookId: 'warm-sun' } }]);
  const fx = part('effect', 'effect-1', [
    { op: 'add_effect', args: { clipId: slot, type: 'time.echo', params: { delay: { $frames: 3, rate: R30 }, mode: 'trail' } }, bind: 'fx1' },
    { op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx1', out: 'effectId' }, enabled: false } },
  ]);
  it('accepts the proof\'s example and an effect life with its own $ref; targets named twice count once', () => {
    expect(validateLessonArgs(ok([trim, look, gain, fades, fx], ['clp_b', 'clp_c', 'clp_b'])).targets).toEqual(['clp_b', 'clp_c']);
  });
  it('refuses a literal clip, a step op that is not learnable, a step in the wrong part, an unclassified or never-carried argument', () => {
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'set_clip_gain', args: { clipId: 'clp_x', gain: 1 } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.literalClip.message('set_clip_gain')}`);
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'set_clip_gain', args: { gain: 1 } }])])))).toMatch(/^invalid_args: set_clip_gain: a step names/);
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'add_person', args: { name: 'x' } }])])))).toBe(`forbidden_op: ${LESSON_REFUSALS.notStepOp.message('add_person')}`);
    expect(code(() => validateLessonArgs(ok([part('effect', 'e', [{ op: 'remove_effect', args: { clipId: slot, effectId: { $ref: 'x', out: 'effectId' } } }])])))).toMatch(/^forbidden_op/);
    expect(code(() => validateLessonArgs(ok([part('look', 'g', [{ op: 'set_clip_gain', args: { clipId: slot, gain: 1 } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.wrongPart.message('set_clip_gain', 'look')}`);
    expect(code(() => validateLessonArgs(ok([part('title', 't', [{ op: 'update_text', args: { clipId: slot, text: 'נועה' } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.neverCarried.message('update_text', 'text')}`);
    expect(code(() => validateLessonArgs(ok([part('effect', 'e', [{ op: 'add_effect', args: { clipId: slot, type: 'blur.gaussian', index: 0 } }])])))).toMatch(/never carried/);
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'set_clip_gain', args: { clipId: slot, gain: 1, extra: 1 } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.unknownArg.message('set_clip_gain', 'extra')}`);
    expect(code(() => validateLessonArgs(ok([part('stabilise', 's', [{ op: 'set_clip_stabilise', args: { clipId: slot, stabilise: { strength: 50, zoomPm: 1100 } } }])])))).toMatch(/stabilise.zoomPm is never carried/);
  });
  it('refuses every $-key except at its own kind, and each binding in its exact shape', () => {
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'set_clip_gain', args: { clipId: slot, gain: { $dur: f(1) } } }])])))).toMatch(/"\$dur" is not a binding/);
    expect(code(() => validateLessonArgs(ok([part('gain', 'g', [{ op: 'set_clip_gain', args: { clipId: slot, $edge: 'start' } }])])))).toMatch(/"\$edge" is not a binding/);
    expect(code(() => validateLessonArgs(ok([part('transform', 't', [{ op: 'set_clip_transform', args: { clipId: slot, transform: { x: { $frames: 1, rate: R30 } } } }])])))).toMatch(/"\$frames" is not a binding/);
    expect(code(() => validateLessonArgs(ok([part('trim', 't', [{ op: 'trim_clip', args: { clipId: slot, edge: 'start', to: f(10) } }])])))).toMatch(/to must be/);
    expect(code(() => validateLessonArgs(ok([part('trim', 't', [{ op: 'trim_clip', args: { clipId: slot, edge: 'end', to: { $edge: 'start', by: f(1) } } }])])))).toMatch(/equal to the step's own edge/);
    expect(code(() => validateLessonArgs(ok([part('trim', 't', [{ op: 'trim_clip', args: { clipId: slot, edge: 'start', to: { $edge: 'start', by: f(1), x: 1 } } }])])))).toMatch(/to must be/);
    expect(code(() => validateLessonArgs(ok([part('transition', 't', [{ op: 'set_transition', args: { clipId: slot, type: 'dissolve', frames: 12 } }])])))).toMatch(/frames must be/);
    expect(code(() => validateLessonArgs(ok([part('effect', 'e', [{ op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx9', out: 'effectId' }, enabled: false } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.unboundRef.message('update_effect', 'fx9')}`);
    expect(code(() => validateLessonArgs(ok([part('effect', 'e', [{ op: 'update_effect', args: { clipId: slot, effectId: 'fx_literal', enabled: false } }])])))).toMatch(/effectId must be/);
  });
  it('C5, C6: effect params by the catalogue — frames as $frames, no asset id, no typed date, no measured profile, catalogue fonts only', () => {
    const add = (type: string, params: Record<string, unknown>, kind: LessonPart['kind'] = 'effect', op = 'add_effect') => () => validateLessonArgs(ok([part(kind, 'e', [{ op, args: { clipId: slot, type, params } }])]));
    expect(code(add('time.echo', { delay: 3 }))).toMatch(/params.delay must be/);
    expect(code(add('color.lut', { lut: 'ast_x', intensity: 1 }))).toMatch(/params.lut is never carried/);
    expect(code(add('stylize.date-stamp', { text: "'05 7 14" }))).toMatch(/params.text is never carried/);
    expect(code(add('stylize.date-stamp', { source: 'capture', corner: 'top-left', color: '#FFFFFF' }))).toBe('ok');
    expect(code(add('cleanup.denoise', { profile: 'x' }, 'soundFx', 'add_audio_effect'))).toMatch(/params.profile is never carried/);
    expect(code(add('cleanup.denoise', { source: 'ast_x' }, 'soundFx', 'add_audio_effect'))).toMatch(/params.source is never carried/);
    expect(code(add('space.reverb', { room: 'hall' }, 'soundFx', 'add_audio_effect'))).toBe('ok');
    expect(code(() => validateLessonArgs(ok([part('title', 't', [{ op: 'update_text', args: { clipId: slot, style: { fontFamily: 'Noa Handwriting' } } }])])))).toBe(`invalid_args: ${LESSON_REFUSALS.fontNotInCatalogue.message('Noa Handwriting')}`);
  });
  it('limits: 64 steps, targets × steps ≤ 2,000, unique part keys, the source is not a target', () => {
    const one = (k: number): LessonPart => part('gain', `g${k}`, [{ op: 'set_clip_gain', args: { clipId: slot, gain: 1 } }]);
    const many = (n: number, k: number) => Array.from({ length: n }, (_, i) => part('gain', `p${i}`, Array.from({ length: k }, () => ({ op: 'set_clip_gain', args: { clipId: slot, gain: 1 } }))));
    expect(code(() => validateLessonArgs(ok(many(5, 13))))).toBe(`out_of_bounds: ${LESSON_REFUSALS.tooManySteps.message(65)}`);
    expect(code(() => validateLessonArgs(ok(many(1, 11), Array.from({ length: 182 }, (_, i) => `clp_${i}`))))).toBe(`out_of_bounds: ${LESSON_REFUSALS.tooBig.message(2002)}`);
    expect(code(() => validateLessonArgs(ok(many(1, 10), Array.from({ length: 200 }, (_, i) => `clp_${i}`))))).toBe('ok');
    expect(code(() => validateLessonArgs(ok([one(1), one(1)])))).toBe(`invalid_args: ${LESSON_REFUSALS.duplicatePart.message('g1')}`);
    expect(code(() => validateLessonArgs(ok([one(1)], ['clp_a'])))).toBe(`invalid_args: ${LESSON_REFUSALS.sourceIsTarget.message('clp_a')}`);
    expect(LESSON_LIMITS.opRuns).toBe(2000);
  });
});

describe('apply_lesson (the op)', () => {
  it('is registered and public; after its validation it refuses not-built while lesson.ts is not built, and changes nothing', () => {
    expect(getOp('apply_lesson')?.internal).toBeFalsy();
    const doc = createProject({ id: 'prj_t', name: 't' });
    const add = applyTransaction(doc, [{ op: 'add_text', args: { text: 'a', start: f(0), duration: f(30) } }, { op: 'add_text', args: { text: 'b', start: f(30), duration: f(30) } }], { idSeed: 's', actor: 'user:local' });
    const [a, b] = add.results.map((r) => r.output!.clipId as string) as [string, string];
    const args = { sourceClipId: a, targets: [b], parts: [part('transform', 'transform', [{ op: 'set_clip_transform', args: { clipId: slot, transform: { scale: 1.2 } } }])] };
    const run = (x: unknown) => code(() => applyTransaction(add.doc, [{ op: 'apply_lesson', args: x as Record<string, unknown> }], { idSeed: 's2', actor: 'user:local' }));
    expect(run({ ...args, targets: ['clp_none'] })).toBe(`not_found: ${LESSON_REFUSALS.targetNotFound.message('clp_none')}`);
    expect(run({ ...args, targets: [a] })).toMatch(/^invalid_args: the clip the lesson was learned from/);
    expect(run({ ...args, parts: [part('gain', 'g', [{ op: 'add_person', args: { name: 'x' } }])] })).toMatch(/^forbidden_op/);
    if (!LESSON_OPS_BUILT) expect(run(args)).toBe(`unknown_op: ${LESSON_REFUSALS.notBuilt.message()}`);
  });
});

describe('the fixed order shared with paste attributes (pairRun.ts, C10, C16)', () => {
  it('inFixedOrder keeps the order list, whatever order the caller ticks; paste attributes walks PASTE_ORDER with it', () => {
    expect(inFixedOrder(PASTE_ORDER, ['sound', 'colour', 'transform'])).toEqual(['colour', 'transform', 'sound']);
    expect(inFixedOrder(LESSON_PART_ORDER, ['fades', 'trim', 'look', 'gain', 'trim'])).toEqual(['trim', 'look', 'gain', 'fades']);
  });
});


// ---------- W1 (lesson.ts) ----------
/** A synthetic project log (no media): commits as the store does, one LessonTxRow per transaction, undo and redo as compensating rows. */
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const videoAsset = (rate: { num: number; den: number }) => ({ kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'1'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: rate, codec: 'h264', rotation: 0, frameCount: 8 * rate.num / rate.den }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });
const STILL = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'3'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 800, height: 600, codec: 'png', hasAlpha: false }, provenance: prov };
interface Log { doc: ProjectDocument; rows: LessonTxRow[]; rev: number }
const OWNER = 'user:local';
const ANIM_OTHER = ((getOp('animate_clip')!.args as unknown as { shape: { in: { unwrap(): { options: string[] } } } }).shape.in.unwrap().options).find((m) => m !== 'none' && m !== 'fade')!;
function commit(l: Log, ops: OpCall[], o: { actor?: string; requestId?: string; kind?: string; undoes?: string } = {}) {
  const r = applyTransaction(l.doc, ops, { idSeed: `lg${l.rev}_`, actor: o.actor ?? OWNER, allowInternal: true });
  const changes = diffEntities(l.doc, r.doc);
  l.rev++;
  const row: LessonTxRow = { id: `tx_${l.rev}`, revision: l.rev, actor: o.actor ?? OWNER, kind: o.kind ?? 'edit', label: null, requestId: o.requestId ?? null, undoes: o.undoes ?? null, undoneBy: null,
    ops: ops.map((x) => ({ op: x.op, args: structuredClone(x.args) as Record<string, unknown> })), results: r.results.map((x) => ({ op: x.op, ...(x.output ? { output: structuredClone(x.output) } : {}) })), changes: structuredClone(changes) };
  if (o.undoes) l.rows.find((x) => x.id === o.undoes)!.undoneBy = row.id;
  l.rows.unshift(row);
  l.doc = r.doc;
  return r;
}
/** Undo (a row's changes put back) or redo (an undo's changes put back), as apps/server/src/store.ts undo() does. */
const reverse = (l: Log, txId: string, kind: 'undo' | 'redo') => {
  const t = l.rows.find((x) => x.id === txId)!;
  return commit(l, [{ op: 'restore_entities', args: { targets: t.changes.map((c) => ({ id: c.id, state: c.before })) } }], { kind, undoes: txId });
};
const lastTx = (l: Log) => l.rows[0]!.id;
const outOf = (r: { results: { output?: Record<string, unknown> }[] }) => r.results[r.results.length - 1]!.output!;
const clipAt = (doc: ProjectDocument, id: string) => findClip(doc, id)!.clip;
const media = (doc: ProjectDocument, id: string) => clipAt(doc, id) as Extract<Clip, { type: 'media' }>;

/** V1: A [0,60) B [100,160) C [200,260) of one video with linked sound on A1, a still S [300,360); a title T [0,60) on its own track. */
function film(rate = R30) {
  const fr = (n: number) => T.frameTime(n, rate);
  const l: Log = { doc: createProject({ id: 'prj_teach', name: 'Teach', width: 640, height: 360, frameRate: rate }), rows: [], rev: 0 };
  commit(l, [{ op: 'import_asset', args: { asset: videoAsset(rate) } }, { op: 'import_asset', args: { asset: STILL } }]);
  const [vid, still] = Object.keys(l.doc.assets) as [string, string];
  const shots: { clipId: string; audioClipId: string; trackId: string }[] = [];
  for (const at of [0, 100, 200]) {
    const first = shots[0];
    shots.push(outOf(commit(l, [{ op: 'add_clip', args: { assetId: vid, start: fr(at), sourceIn: fr(30), duration: fr(60), withLinkedAudio: true, ...(first ? { trackId: first.trackId, audioTrackId: findClip(l.doc, first.audioClipId)!.track.id } : {}) } }])) as never);
  }
  const S = outOf(commit(l, [{ op: 'add_clip', args: { assetId: still, start: fr(300), duration: fr(60), trackId: shots[0]!.trackId } }])).clipId as string;
  const Tt = outOf(commit(l, [{ op: 'add_text', args: { text: 'כותרת', start: fr(0), duration: fr(60) } }])).clipId as string;
  const [A, B, C] = shots.map((s) => s.clipId) as [string, string, string];
  const [As, Bs, Cs] = shots.map((s) => s.audioClipId) as [string, string, string];
  return { l, fr, vid, A, B, C, As, Bs, Cs, S, T: Tt, v1: shots[0]!.trackId, a1: findClip(l.doc, As)!.track.id };
}
const own = (l: Log, ...ops: OpCall[]) => commit(l, ops);
const allKeys = (lesson: { parts: { key: string }[] }) => lesson.parts.map((p) => p.key);
const lessonOp = (l: Log, args: unknown) => applyTransaction(l.doc, [{ op: 'apply_lesson', args: args as Record<string, unknown> }], { idSeed: 'ls_', actor: OWNER });
/** The proof's example (plan §5 check 2 as the verifier corrected it): trim, look, gain on the sound, a sound fade-in, a move. */
function example() {
  const fx = film();
  const { l, fr, A, As, T: title } = fx;
  own(l, { op: 'trim_clip', args: { clipId: A, edge: 'start', to: fr(10) } });
  own(l, { op: 'apply_look', args: { clipId: A, lookId: 'warm-sun' } });
  own(l, { op: 'set_clip_gain', args: { clipId: As, gain: 0.7 } });
  own(l, { op: 'set_clip_fades', args: { clipId: As, fadeIn: fr(15) } });
  own(l, { op: 'move_clip', args: { clipId: A, start: fr(5) } }, { op: 'update_text', args: { clipId: title, text: 'נועה' } });
  return { ...fx, lesson: deriveLesson(l.doc, l.rows, A) };
}

describe('W1: derive and apply (plan §5 checks as corrected by teach-verify)', () => {
  it('check 2: trim A start 10 frames, look, gain 0.7 and a 0.5 s fade-in on its sound, a move → 4 parts trim-start, look, gain, fades in LESSON_PART_ORDER; the move `placement`; the planted word appears nowhere in the answer', () => {
    const { lesson, B, As } = example();
    expect(allKeys(lesson)).toEqual(['trim-start', 'look', 'gain', 'fades']);
    expect(lesson.parts.map((p) => p.kind)).toEqual(['trim', 'look', 'gain', 'fades']);
    expect(lesson.parts[0]!.detail).toMatchObject({ edge: 'start', frames: 10, seconds: '0.333' });
    expect(lesson.parts[2]!.steps).toEqual([{ op: 'set_clip_gain', args: { clipId: { $slot: 'sound' }, gain: 0.7 }, fromTx: [expect.any(String)] }]);
    expect(lesson.parts.map((p) => p.sound)).toEqual([false, false, true, true]);
    expect(lesson.notLearned.map((n) => [n.op, n.reason])).toEqual([['move_clip', 'placement'], ['update_text', 'other_clip']]);
    expect(lesson.window).toMatchObject({ stop: 'created', learningRows: 5 });
    expect(lesson.method).toBe(LESSON_METHOD);
    const json = JSON.stringify(lesson);
    for (const planted of ['נועה', 'כותרת', As]) expect(json).not.toContain(planted);
    expect(() => validateLessonArgs(lessonArgsOf(lesson, allKeys(lesson), [B]))).not.toThrow();
  });
  it('check 2 (title source): words typed on the source are listed `words` and never carried; the style beside them is', () => {
    const { l, T: title, A } = film();
    own(l, { op: 'update_text', args: { clipId: title, text: 'נועה' } });
    own(l, { op: 'update_text', args: { clipId: title, text: 'יום הולדת', style: { color: '#FF0000', fontFamily: 'Noa Handwriting' } } });
    const lesson = deriveLesson(l.doc, l.rows, title);
    expect(lesson.parts).toHaveLength(1);
    expect(lesson.parts[0]!.steps.map((s) => s.args)).toEqual([{ clipId: { $slot: 'clip' }, style: { color: '#FF0000' } }]);
    expect(lesson.notLearned.map((n) => n.reason).sort()).toEqual(['font_not_in_catalogue', 'words', 'words']);
    const json = JSON.stringify(lesson);
    for (const w of ['נועה', 'יום הולדת', 'Noa Handwriting']) expect(json).not.toContain(w);
    expect(() => validateLessonArgs(lessonArgsOf(lesson, allKeys(lesson), [A]))).not.toThrow();
  });
  it('check 3: applied to B, C and a still in one transaction: starts exactly 10 frames later, source in-points advanced equally; the grade equals A\'s; gain 0.7 and fadeIn 0.5 s on the sound clips; the still skips gain and fades `no_sound` and takes the look', () => {
    const { l, lesson, fr, A, B, C, Bs, Cs, S } = example();
    const r = lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C, S]));
    expect(r.results).toHaveLength(1);
    for (const [id, at] of [[B, 100], [C, 200]] as const) {
      for (const x of [id, id === B ? Bs : Cs]) {
        expect(media(r.doc, x).start, x).toEqual(fr(at + 10));
        expect(media(r.doc, x).sourceIn, x).toEqual(fr(40));
        expect(media(r.doc, x).duration, x).toEqual(fr(50));
      }
      const grade = (doc: ProjectDocument, c: string) => clipAt(doc, c).effects!.find((e) => e.type === 'color.grade')!.params;
      expect(grade(r.doc, id)).toEqual(grade(l.doc, A));
    }
    for (const s of [Bs, Cs]) { expect(media(r.doc, s).gain).toBe(0.7); expect(media(r.doc, s).fadeIn).toEqual(fr(15)); }
    const out = r.results[0]!.output as unknown as ApplyLessonOutput;
    expect(out.skipped).toEqual([
      { clipId: S, part: 'gain', code: 'no_sound', message: 'this clip has no linked sound, so the sound steps were skipped' },
      { clipId: S, part: 'fades', code: 'no_sound', message: 'this clip has no linked sound, so the sound steps were skipped' },
    ]);
    expect(out.applied.filter((p) => p.clipId === S).map((p) => p.part)).toEqual(['trim-start', 'look']);
    expect(clipAt(r.doc, S).effects!.map((e) => e.type)).toEqual(['color.grade']);
    expect(out.rounded).toEqual([]);
  });
  it('check 4: planApplyLesson rows equal the commit\'s applied + skipped + rounded, field for field (and the plan changes nothing)', () => {
    const { l, lesson, B, C, S } = example();
    const args = lessonArgsOf(lesson, allKeys(lesson), [S, C, B]);
    const before = canonical(l.doc);
    const plan = planApplyLesson(l.doc, args);
    expect(canonical(l.doc)).toBe(before);
    expect(plan).toEqual(lessonOp(l, args).results[0]!.output);
    // timeline order whatever order the targets were named in
    expect([...new Set(plan.applied.map((p) => p.clipId))]).toEqual([B, C, S]);
  });
  it('check 5: undo returns the canonical document byte-equal; redo equals the apply; replay from the op log equals the stored document', () => {
    const { l, lesson, B, C } = example();
    const before = l.doc;
    const args = lessonArgsOf(lesson, allKeys(lesson), [B, C]);
    commit(l, [{ op: 'apply_lesson', args }]);
    const applied = l.doc;
    reverse(l, lastTx(l), 'undo');
    expect(canonical(l.doc)).toBe(canonical(before));
    reverse(l, lastTx(l), 'redo');
    expect(canonical(l.doc)).toBe(canonical(applied));
    const row = l.rows.find((x) => x.ops[0]!.op === 'apply_lesson')!;
    expect(canonical(applyTransaction(before, row.ops, { idSeed: `lg${row.revision - 1}_`, actor: OWNER }).doc)).toBe(canonical(applied));
  });
  it('check 7 (C15 fixed): two start trims of 3 frames at 30 fps fold to by = 1/5 s; in a 25 fps project the start moves exactly 5 frames (1/5 s is whole there: no `rounded` row; unmerged it would be 3 + 3 = 6)', () => {
    const src = film(R30);
    own(src.l, { op: 'trim_clip', args: { clipId: src.A, edge: 'start', to: src.fr(3) } });
    own(src.l, { op: 'trim_clip', args: { clipId: src.A, edge: 'start', to: src.fr(6) } });
    const lesson = deriveLesson(src.l.doc, src.l.rows, src.A);
    const step = lesson.parts[0]!.steps;
    expect(step).toHaveLength(1);
    expect(T.eq((step[0]!.args.to as { by: T.RationalTime }).by, T.rt(1, 5))).toBe(true);
    const R25 = { num: 25, den: 1 };
    const dst = film(R25);
    const r = lessonOp(dst.l, lessonArgsOf(lesson, allKeys(lesson), [dst.B]));
    expect(media(r.doc, dst.B).start).toEqual(dst.fr(105));
    expect((r.results[0]!.output as unknown as ApplyLessonOutput).rounded).toEqual([]);
    expect(2 * T.nearestFrameIndex(T.frameTime(3, R30), R25)).toBe(6);
    // one trim of 1 frame at 30 fps is 5/6 of a frame at 25: rounded once, half up, and said
    const one = film(R30);
    own(one.l, { op: 'trim_clip', args: { clipId: one.A, edge: 'start', to: one.fr(1) } });
    const l1 = deriveLesson(one.l.doc, one.l.rows, one.A);
    const r1 = lessonOp(dst.l, lessonArgsOf(l1, allKeys(l1), [dst.B]));
    expect(media(r1.doc, dst.B).start).toEqual(dst.fr(101));
    expect((r1.results[0]!.output as unknown as ApplyLessonOutput).rounded).toEqual([{ clipId: dst.B, part: 'trim-start', by: T.rt(1, 30), frames: 1 }]);
  });
  it('check 9: a target whose sound is on a locked track has the parts that change the sound skipped track_locked, the others applied; with every track locked the whole op refuses `nothing` and changes nothing', () => {
    const { l, lesson, B, C, a1, v1 } = example();
    own(l, { op: 'update_track', args: { trackId: a1, locked: true } });
    const out = lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C])).results[0]!.output as unknown as ApplyLessonOutput;
    for (const id of [B, C]) {
      expect(out.applied.filter((p) => p.clipId === id).map((p) => p.part), id).toEqual(['look']);
      expect(out.skipped.filter((p) => p.clipId === id).map((p) => [p.part, p.code]), id).toEqual([['trim-start', 'track_locked'], ['gain', 'track_locked'], ['fades', 'track_locked']]);
    }
    own(l, { op: 'update_track', args: { trackId: v1, locked: true } });
    const before = canonical(l.doc);
    expect(code(() => lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C])))).toBe(`incompatible: ${LESSON_REFUSALS.nothing.message()}`);
    expect(canonical(l.doc)).toBe(before);
  });
  it('check 10 (a crafted lesson, labelled: no log can hold it): a strobe at rate 4 is refused per pair by the effect\'s own schema and the pair is put back exactly', () => {
    const { l, B } = film();
    const args = { sourceClipId: 'clp_crafted', targets: [B], parts: [
      part('transform', 'transform', [{ op: 'set_clip_transform', args: { clipId: slot, transform: { scale: 1.2 } } }]),
      part('effect', 'effect-1', [{ op: 'add_effect', args: { clipId: slot, type: 'light.strobe', params: { rate: 4 } }, bind: 'fx' }, { op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, enabled: false } }]),
    ] };
    const r = lessonOp(l, args);
    const out = r.results[0]!.output as unknown as ApplyLessonOutput;
    expect(out.skipped.map((s) => [s.part, s.code])).toEqual([['effect-1', 'invalid_args']]);
    const byHand = applyTransaction(l.doc, [{ op: 'set_clip_transform', args: { clipId: B, transform: { scale: 1.2 } } }], { idSeed: 'h_', actor: OWNER }).doc;
    expect(canonical(clipAt(r.doc, B))).toBe(canonical(clipAt(byHand, B)));
  });
  it('C1, C2 window stops: a version restore, paste_attributes, apply_lesson, an internal op, an accepted proposal and the clip\'s creation each end the window; nothing at or before them is learned', () => {
    const stops: [string, (f: ReturnType<typeof film>) => void][] = [
      ['restored', ({ l, A }) => commit(l, [{ op: 'restore_entities', args: { targets: [{ id: A, state: l.rows.find((r) => r.ops[0]!.op === 'set_clip_blend')!.changes.find((c) => c.id === A)!.before }] } }])],
      ['pasted', ({ l, A, B }) => { own(l, { op: 'set_clip_transform', args: { clipId: B, transform: { scale: 1.4 } } }); own(l, { op: 'paste_attributes', args: { fromClipId: B, toClipIds: [A], groups: ['transform'] } }); }],
      ['lesson', ({ l, A, B }) => own(l, { op: 'apply_lesson', args: { sourceClipId: B, targets: [A], parts: [part('transform', 'transform', [{ op: 'set_clip_transform', args: { clipId: slot, transform: { scale: 1.1 } } }])] } })],
      ['proposal', ({ l, A }) => commit(l, [{ op: 'set_clip_transform', args: { clipId: A, transform: { x: 0.2 } } }], { requestId: 'prp_1' })],
      ['template', ({ l, A }) => { // a crafted row: a template run that rewrote the clip (any internal op stops the window)
        const r = own(l, { op: 'set_clip_transform', args: { clipId: A, transform: { y: 0.1 } } });
        l.rows[0]!.ops = [{ op: 'apply_template', args: { templateId: 'x' } }]; l.rows[0]!.results = [{ op: 'apply_template' }]; void r;
      }],
    ];
    for (const [stop, make] of stops) {
      const fx = film();
      own(fx.l, { op: 'set_clip_blend', args: { clipId: fx.A, mode: 'screen' } });
      make(fx);
      own(fx.l, { op: 'set_clip_gain', args: { clipId: fx.As, gain: 0.5 } });
      const lesson = deriveLesson(fx.l.doc, fx.l.rows, fx.A);
      expect([stop, allKeys(lesson), lesson.window.stop, lesson.window.learningRows]).toEqual([stop, ['gain'], stop, 1]);
    }
    const fx = film();
    const lesson = deriveLesson(fx.l.doc, fx.l.rows, fx.A);
    expect([lesson.parts, lesson.window.stop, lesson.window.learningRows]).toEqual([[], 'created', 0]);
  });
  it('integration: a row that MADE the clip and is also a template run, an accepted proposal or a restore says which (`template`, `proposal`, `restored`), not only `created`', () => {
    const cases: [string, (r: LessonTxRow) => void][] = [
      ['template', (r) => { r.ops = [{ op: 'apply_template', args: { templateId: 'x' } }]; }],
      ['proposal', (r) => { r.requestId = 'prp_1'; }],
      ['restored', (r) => { r.ops = [{ op: 'restore_entities', args: { targets: [] } }]; }],
      ['created', () => {}],
    ];
    for (const [stop, craft] of cases) {
      const fx = film();
      const made = fx.l.rows.find((r) => r.changes.some((c) => c.id === fx.A && c.before == null))!;
      craft(made);
      own(fx.l, { op: 'set_clip_gain', args: { clipId: fx.As, gain: 0.5 } });
      const lesson = deriveLesson(fx.l.doc, fx.l.rows, fx.A);
      expect([stop, lesson.window.stop, allKeys(lesson)]).toEqual([stop, stop, ['gain']]);
    }
  });
  it('integration: animate_clip folds per side (`sides`): an entrance and an exit fold into one step; an entrance set again starts a new step', () => {
    const { l, A } = film();
    own(l, { op: 'animate_clip', args: { clipId: A, in: 'fade' } });
    own(l, { op: 'animate_clip', args: { clipId: A, out: 'fade' } });
    const one = deriveLesson(l.doc, l.rows, A).parts.find((p) => p.kind === 'motion')!;
    expect(one.steps.map((s) => [s.args.in, s.args.out])).toEqual([['fade', 'fade']]);
    own(l, { op: 'animate_clip', args: { clipId: A, in: ANIM_OTHER } });
    const two = deriveLesson(l.doc, l.rows, A).parts.find((p) => p.kind === 'motion')!;
    expect(two.steps.map((s) => [s.args.in, s.args.out])).toEqual([['fade', 'fade'], [ANIM_OTHER, undefined]]);
  });
  it('integration: when the rows it is given run out the deriver says `history_start` (only the route knows it cut the scan and says `scan_limit`)', () => {
    const fx = film();
    own(fx.l, { op: 'set_clip_gain', args: { clipId: fx.As, gain: 0.5 } });
    const rows = fx.l.rows.slice(0, 1); // the route's pre-filter handed over only the newest row (revision > 1)
    expect(rows[0]!.revision).toBeGreaterThan(1);
    const lesson = deriveLesson(fx.l.doc, rows, fx.A);
    expect([lesson.window.stop, allKeys(lesson)]).toEqual(['history_start', ['gain']]);
  });
  it('C2: undone rows are never learned; a redo learns the original row; an undone redo does not; other actors\' rows are not learned', () => {
    const { l, A, As } = film();
    own(l, { op: 'set_clip_gain', args: { clipId: As, gain: 0.3 } });
    const g = lastTx(l);
    reverse(l, g, 'undo');
    expect(allKeys(deriveLesson(l.doc, l.rows, A))).toEqual([]);
    reverse(l, lastTx(l), 'redo');
    const redone = deriveLesson(l.doc, l.rows, A);
    expect(redone.parts.map((p) => [p.key, p.steps[0]!.fromTx])).toEqual([['gain', [g]]]);
    reverse(l, lastTx(l), 'undo');
    expect(allKeys(deriveLesson(l.doc, l.rows, A))).toEqual([]);
    commit(l, [{ op: 'set_clip_blend', args: { clipId: A, mode: 'screen' } }], { actor: 'agent:helper' });
    expect(allKeys(deriveLesson(l.doc, l.rows, A))).toEqual([]);
    expect(deriveLesson(l.doc, l.rows, A, 'agent:helper').parts.map((p) => p.key)).toEqual(['blend']);
  });
  it('C4 folds: two partial colour-grade merges give one step with both; a replace resets; a look then a merge; transform, text animation, transition options, fades and title style folded key by key', () => {
    const { l, fr, A, As, T: title } = film();
    own(l, { op: 'set_colour_grade', args: { clipId: A, params: { exposure: 0.2 }, mode: 'merge' } });
    own(l, { op: 'set_colour_grade', args: { clipId: A, params: { contrast: 1.2 }, mode: 'merge' } });
    const grade = (id = A) => deriveLesson(l.doc, l.rows, id).parts.find((p) => p.key === 'look')!.steps.map((s) => [s.op, s.args]);
    expect(grade()).toEqual([['set_colour_grade', { clipId: slot, params: { exposure: 0.2, contrast: 1.2 }, mode: 'merge' }]]);
    own(l, { op: 'set_colour_grade', args: { clipId: A, params: { saturation: 1.1 } } });
    own(l, { op: 'set_colour_grade', args: { clipId: A, params: { fade: 0.1 }, mode: 'merge' } });
    expect(grade()).toEqual([['set_colour_grade', { clipId: slot, params: { saturation: 1.1, fade: 0.1 }, mode: 'replace' }]]);
    const look = own(l, { op: 'apply_look', args: { clipId: A, lookId: 'warm-sun' } });
    // the Look panel's own slider on the look's grade (update_effect) folds into the look as a merge
    own(l, { op: 'update_effect', args: { clipId: A, effectId: outOf(look).effectId, params: { tint: 0.05 } } });
    expect(grade()).toEqual([['apply_look', { clipId: slot, lookId: 'warm-sun' }], ['set_colour_grade', { clipId: slot, params: { tint: 0.05 }, mode: 'merge' }]]);
    own(l, { op: 'set_clip_transform', args: { clipId: A, transform: { scale: 1.2 } } });
    own(l, { op: 'set_clip_transform', args: { clipId: A, transform: { x: 0.1, scale: 1.3 } } });
    own(l, { op: 'set_transition', args: { clipId: A, type: 'dissolve', frames: 10 } });
    own(l, { op: 'set_transition_options', args: { clipId: A, sync: 'beat' } });
    own(l, { op: 'set_transition_options', args: { clipId: A, velocity: 2 } });
    own(l, { op: 'set_clip_fades', args: { clipId: As, fadeIn: fr(6) } });
    own(l, { op: 'set_clip_fades', args: { clipId: As, fadeOut: fr(9) } });
    const lesson = deriveLesson(l.doc, l.rows, A);
    const steps = (k: string) => lesson.parts.find((p) => p.key === k)!.steps.map((s) => s.args);
    expect(steps('transform')).toEqual([{ clipId: slot, transform: { scale: 1.3, x: 0.1 } }]);
    expect(steps('transition')).toEqual([{ clipId: slot, type: 'dissolve', frames: { $frames: 10, rate: R30 } }, { clipId: slot, sync: 'beat', velocity: 2 }]);
    expect(steps('fades')).toEqual([{ clipId: { $slot: 'sound' }, fadeIn: { $dur: fr(6) }, fadeOut: { $dur: fr(9) } }]);
    expect(lesson.parts.find((p) => p.key === 'fades')!.detail).toEqual({ fadeIn: '0.200', fadeOut: '0.300' });
    own(l, { op: 'update_text', args: { clipId: title, style: { color: '#FF0000' } } });
    own(l, { op: 'set_text_animation', args: { clipId: title, animation: { in: 'fade', inFrames: 8 } } });
    own(l, { op: 'update_text', args: { clipId: title, style: { fontWeight: 700 } } });
    own(l, { op: 'set_text_animation', args: { clipId: title, animation: { by: 'word' } } });
    const t = deriveLesson(l.doc, l.rows, title).parts;
    expect(t.map((p) => p.key)).toEqual(['title']);
    expect(t[0]!.steps.map((s) => s.args)).toEqual([{ clipId: slot, style: { color: '#FF0000', fontWeight: 700 } }, { clipId: slot, animation: { in: 'fade', inFrames: { $frames: 8, rate: R30 }, by: 'word' } }]);
    own(l, { op: 'set_text_animation', args: { clipId: title, animation: null } });
    own(l, { op: 'set_text_animation', args: { clipId: title, animation: { out: 'sink' } } });
    expect(deriveLesson(l.doc, l.rows, title).parts[0]!.steps.slice(1).map((s) => s.args.animation)).toEqual([null, { out: 'sink' }]);
    for (const id of [A, title]) { const ls = deriveLesson(l.doc, l.rows, id); expect(() => validateLessonArgs(lessonArgsOf(ls, allKeys(ls), ['clp_other']))).not.toThrow(); }
  });
  it('C9 effect lives: add + update + modulator fold into one upsert; add then remove is `cancelled`; an edit of an effect from before the window is `made_before`; a target with one effect of the type has it replaced, not doubled; sound effects too', () => {
    const { l, A, As, B, Bs, C, Cs } = film();
    const old = outOf(own(l, { op: 'add_effect', args: { clipId: B, type: 'blur.gaussian', params: { radius: 0.15 } } })).effectId as string;
    own(l, { op: 'add_audio_effect', args: { clipId: Bs, type: 'space.reverb', params: { room: 'cave' } } });
    const pre = outOf(own(l, { op: 'add_effect', args: { clipId: A, type: 'color.adjust' } })).effectId as string;
    // the window starts after A's own colour adjust was made (an accepted proposal stops it)
    commit(l, [{ op: 'set_clip_blend', args: { clipId: A, mode: 'screen' } }], { requestId: 'prp_1' });
    const fx = outOf(own(l, { op: 'add_effect', args: { clipId: A, type: 'blur.gaussian', params: { radius: 0.05 } } })).effectId as string;
    own(l, { op: 'update_effect', args: { clipId: A, effectId: fx, params: { radius: 0.08 } } });
    own(l, { op: 'set_effect_modulator', args: { clipId: A, effectId: fx, param: 'radius', modulator: { depth: 0.02 } } });
    const gone = outOf(own(l, { op: 'add_effect', args: { clipId: A, type: 'distort.wave' } })).effectId as string;
    own(l, { op: 'remove_effect', args: { clipId: A, effectId: gone } });
    own(l, { op: 'update_effect', args: { clipId: A, effectId: pre, enabled: false } });
    const sfx = outOf(own(l, { op: 'add_audio_effect', args: { clipId: As, type: 'space.reverb', params: { room: 'hall' } } })) as { effects: { effectId: string }[] };
    own(l, { op: 'update_audio_effect', args: { clipId: As, effectId: sfx.effects[0]!.effectId, params: { amount: 0.4 } } });
    const lesson = deriveLesson(l.doc, l.rows, A);
    expect(allKeys(lesson)).toEqual(['effect-1', 'soundfx']);
    const e = lesson.parts[0]!;
    expect(e.steps.map((s) => s.op)).toEqual(['add_effect', 'set_effect_modulator']);
    expect(e.steps[0]!.args).toEqual({ clipId: slot, type: 'blur.gaussian', params: { radius: 0.08 } });
    expect(e.steps[1]!.args).toEqual({ clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, param: 'radius', modulator: { depth: 0.02 } });
    expect(lesson.notLearned.map((n) => [n.op, n.reason])).toEqual(expect.arrayContaining([['add_effect', 'cancelled'], ['remove_effect', 'cancelled'], ['update_effect', 'made_before']]));
    const s = lesson.parts[1]!.steps;
    expect(s).toHaveLength(1);
    expect(s[0]!.op).toBe('add_audio_effect');
    expect(s[0]!.args).toMatchObject({ clipId: { $slot: 'sound' }, type: 'space.reverb', params: { room: 'hall', amount: 0.4 } });
    const r = lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C]));
    const blur = (id: string) => clipAt(r.doc, id).effects!.filter((x) => x.type === 'blur.gaussian');
    expect(blur(B).map((x) => [x.id, x.params.radius, Object.keys(x.modulate ?? {})])).toEqual([[old, 0.08, ['radius']]]);
    expect(blur(C).map((x) => [x.params.radius, Object.keys(x.modulate ?? {})])).toEqual([[0.08, ['radius']]]);
    for (const id of [Bs, Cs]) expect(media(r.doc, id).audioFx!.filter((x) => x.type === 'space.reverb').map((x) => [x.params.room, x.params.amount]), id).toEqual([['hall', 0.4]]);
  });
  it('integration (C9 upsert rule, as built): the FIRST life of a type replaces the target\'s one effect of that type; a later life of the same type is added beside it', () => {
    const { l, A, B, C } = film();
    const old = outOf(own(l, { op: 'add_effect', args: { clipId: B, type: 'blur.gaussian', params: { radius: 0.15 } } })).effectId as string;
    own(l, { op: 'add_effect', args: { clipId: A, type: 'blur.gaussian', params: { radius: 0.05 } } });
    own(l, { op: 'add_effect', args: { clipId: A, type: 'blur.gaussian', params: { radius: 0.1 } } });
    const lesson = deriveLesson(l.doc, l.rows, A);
    expect(allKeys(lesson)).toEqual(['effect-1', 'effect-2']);
    const r = lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C]));
    const blur = (id: string) => clipAt(r.doc, id).effects!.filter((x) => x.type === 'blur.gaussian');
    expect(blur(B).map((x) => [x.id === old, x.params.radius])).toEqual([[true, 0.05], [false, 0.1]]);
    expect(blur(C).map((x) => x.params.radius)).toEqual([0.05, 0.1]);
  });
  it('C5: a typed date-stamp text is dropped (`param_words`), a LUT table id or a measured noise profile leaves the whole effect out', () => {
    const { l, A, As } = film();
    own(l, { op: 'add_effect', args: { clipId: A, type: 'stylize.date-stamp', params: { text: "'05 7 14", corner: 'top-left' } } });
    own(l, { op: 'add_audio_effect', args: { clipId: As, type: 'cleanup.denoise', params: {} } });
    const lesson = deriveLesson(l.doc, l.rows, A);
    expect(allKeys(lesson)).toEqual(['effect-1']);
    expect(lesson.parts[0]!.steps[0]!.args.params).not.toHaveProperty('text');
    expect(lesson.notLearned.map((n) => n.reason).sort()).toEqual(['param_measured', 'param_words']);
    expect(JSON.stringify(lesson)).not.toContain("'05 7 14");
  });
  it('C11: in a row with two trims of one clip each op\'s Δ is taken from its own before state; too short → out_of_bounds skip; at 2× speed Δ is timeline frames; reversed and still targets', () => {
    const { l, fr, A, B, C, S } = film();
    own(l, { op: 'trim_clip', args: { clipId: A, edge: 'start', to: fr(5) } }, { op: 'trim_clip', args: { clipId: A, edge: 'start', to: fr(8) } });
    const lesson = deriveLesson(l.doc, l.rows, A);
    expect(T.eq((lesson.parts[0]!.steps[0]!.args.to as { by: T.RationalTime }).by, fr(8))).toBe(true);
    own(l, { op: 'set_clip_speed', args: { clipId: B, speed: 2 } });
    own(l, { op: 'set_clip_reverse', args: { clipId: C, reverse: true } });
    const r = lessonOp(l, lessonArgsOf(lesson, allKeys(lesson), [B, C, S]));
    expect(media(r.doc, B).start).toEqual(fr(108));
    expect(media(r.doc, B).sourceIn).toEqual(fr(30 + 16)); // 8 timeline frames at 2× are 16 frames of source
    expect([media(r.doc, C).start, media(r.doc, C).sourceIn, media(r.doc, C).duration]).toEqual([fr(208), fr(30), fr(52)]);
    expect(media(r.doc, S).start).toEqual(fr(308));
    const far = { sourceClipId: A, targets: [B], parts: [part('trim', 'trim-end', [{ op: 'trim_clip', args: { clipId: slot, edge: 'end', to: { $edge: 'end', by: fr(-200) } } }])] };
    expect(code(() => lessonOp(l, far))).toMatch(/^incompatible/);
    expect(planApplyLesson(l.doc, far).skipped.map((s) => [s.part, s.code])).toEqual([['trim-end', 'out_of_bounds']]);
  });
  it('C14 caps: at most 40 learning rows, 16 steps a part, 16 parts and 64 steps; the window says which stop ended it', () => {
    const { l, A, As } = film();
    for (let i = 0; i < 45; i++) own(l, { op: 'set_clip_gain', args: { clipId: As, gain: (i % 9) / 4 } });
    const g = deriveLesson(l.doc, l.rows, A);
    expect([g.window.stop, g.window.learningRows, g.parts[0]!.steps.length]).toEqual(['cap', 40, 1]);
    const m = film();
    for (let i = 0; i < 18; i++) own(m.l, { op: 'apply_motion_preset', args: { clipId: m.A, presetId: i % 2 ? 'motion.in.fade' : 'motion.in.pop' } });
    for (let i = 0; i < 16; i++) {
      const id = `fx_lg${m.l.rev}_0`; // the id the add of this row makes (makeIdSource)
      own(m.l, { op: 'add_effect', args: { clipId: m.A, type: 'distort.bulge' } }, { op: 'update_effect', args: { clipId: m.A, effectId: id, enabled: false } }, { op: 'set_effect_modulator', args: { clipId: m.A, effectId: id, param: 'amount', modulator: { depth: 0.1 } } }, { op: 'set_effect_modulator', args: { clipId: m.A, effectId: id, param: 'radius', modulator: { depth: 0.1 } } });
    }
    const c = deriveLesson(m.l.doc, m.l.rows, m.A);
    expect([c.window.stop, c.window.learningRows]).toEqual(['created', 34]);
    expect(c.parts[0]!.key).toBe('motion');
    expect(c.parts[0]!.steps).toHaveLength(16);
    expect(c.parts.length).toBe(13);
    expect(c.parts.reduce((n, p) => n + p.steps.length, 0)).toBe(64);
    // 2 oldest presets; 4 effect parts of add, update and (one row each) the two modulators
    expect(c.notLearned.filter((n) => n.reason === 'cap')).toHaveLength(2 + 4 * 3);
    expect(() => validateLessonArgs(lessonArgsOf(c, allKeys(c), ['clp_x']))).not.toThrow();
  });
  it('twin test and touches: lessonTwin.test.ts (derive → apply against the same ops by hand over seeded logs; every step op changes only the target and its linked partners)', () => {
    expect(LESSON_OPS_BUILT).toBe(true);
  });
});
