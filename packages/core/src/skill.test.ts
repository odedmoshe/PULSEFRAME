/**
 * «מיומנויות» core (wave 8 skills, W1): validation per part (C8), the rehearsal, target selection with one clip per link group (C3),
 * the run's args (C11), ids and definitions. The W1 todo rows of skillContracts.test.ts are made real here and in
 * skill.property.test.ts. Documents are synthetic, built in memory with metadata only.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, AUDIO_PRESETS, canonical, createProject, findClip, getOp, LEARN, learnRow, LESSON_LIMITS, LESSON_STEP_OPS, modulatableParams, MOTION_PRESETS,
  planApplyLesson, readSkillEntry, rehearsalDocument, rehearsalIds, rehearseSkillPart, selectSkillTargets, foldLinkGroups, skillFromLesson, skillIdOf, skillLessonArgs,
  skillOpVersions, SKILL_LIMITS, SKILLS_CORE_BUILT, TEXT_PRESETS, TextAnimationSchema, TRANSITION_IDS, validateSkillParts, EFFECTS,
  type DerivedPart, type LessonPart, type LessonPartKind, type LessonStep, type OpCall, type ProjectDocument, type SkillSelector, type ValidSkillDef,
} from './index.ts';

const R30 = { num: 30, den: 1 };
const clip = { $slot: 'clip' } as const;
const sound = { $slot: 'sound' } as const;
const part = (key: string, kind: LessonPartKind, steps: LessonStep[]): LessonPart => ({ key, kind, steps });
const look = part('look', 'look', [{ op: 'apply_look', args: { clipId: clip, lookId: 'warm-sun' } }]);
const gain = part('gain', 'gain', [{ op: 'set_clip_gain', args: { clipId: sound, gain: 0.8 } }]);
const fades = part('fades', 'fades', [{ op: 'set_clip_fades', args: { clipId: sound, fadeIn: { $dur: T.rt(1, 2) }, fadeOut: { $dur: T.rt(1, 2) } } }]);
const versionsOf = (ps: LessonPart[]) => skillOpVersions(ps);

describe('validateSkillParts (C8): each part alone, then together', () => {
  it('a part with a retired kind, an unknown op or a LEARN `no` op is dropped alone; the other parts are kept', () => {
    const retired = { key: 'gone', kind: 'retired_kind', steps: [{ op: 'apply_look', args: { clipId: clip, lookId: 'warm-sun' } }] };
    const unknown = part('mystery', 'look', [{ op: 'no_such_op', args: { clipId: clip } }]);
    const placement = part('place', 'trim', [{ op: 'add_clip', args: { clipId: clip } }]);
    const v = validateSkillParts([look, retired, unknown, placement, gain], versionsOf([look, gain]), { rehearse: false });
    expect(v.parts.map((p) => p.key)).toEqual(['look', 'gain']);
    expect(v.dropped).toEqual([
      { index: 1, key: 'gone', code: 'part_shape', path: 'kind' },
      { index: 2, key: 'mystery', code: 'lesson_rule', path: 'steps[0].op', opCode: 'forbidden_op' },
      { index: 3, key: 'place', code: 'lesson_rule', path: 'steps[0].op', opCode: 'forbidden_op' },
    ]);
    expect(v.opChanged).toEqual([]);
  });
  it('an op-version mismatch rehearses the part: kept and listed in opChanged when it passes, dropped `rehearsal` when not', () => {
    const badPreset = part('motion', 'motion', [{ op: 'apply_motion_preset', args: { clipId: clip, presetId: 'no-such-preset' } }]);
    const v = validateSkillParts([look, badPreset, gain], { apply_look: 0, apply_motion_preset: 0, set_clip_gain: getOp('set_clip_gain')!.version }, { rehearse: false });
    expect(v.parts.map((p) => p.key)).toEqual(['look', 'gain']);
    expect(v.opChanged).toEqual(['look']);
    expect(v.dropped).toEqual([{ index: 1, key: 'motion', code: 'rehearsal', path: 'steps', opCode: 'invalid_args' }]);
    // the same bad preset with matching versions is not rehearsed on a read; rehearse:true (save, import) drops it
    const sameVersions = versionsOf([look, badPreset]);
    expect(validateSkillParts([look, badPreset], sameVersions, { rehearse: false }).parts.map((p) => p.key)).toEqual(['look', 'motion']);
    expect(validateSkillParts([look, badPreset], sameVersions, { rehearse: true }).dropped.map((d) => d.code)).toEqual(['rehearsal']);
    // a missing version counts as a mismatch (rehearsed, kept)
    expect(validateSkillParts([look], {}, { rehearse: false }).opChanged).toEqual(['look']);
  });
  it('refuses every LEARN `no` op as a step, a literal clip id, $assetHash, update_text.text, a font outside the catalogue, add_clip (proof check 9 a–e)', () => {
    for (const [op, row] of Object.entries(LEARN)) {
      if (row.learn === 'yes' && row.step) continue;
      const kind: LessonPartKind = row.learn === 'yes' ? row.part : 'look';
      const v = validateSkillParts([part('p', kind, [{ op, args: { clipId: clip } }])], {}, { rehearse: false });
      expect(v.parts, op).toEqual([]);
      expect(v.dropped[0]!.code, op).toBe('lesson_rule');
    }
    const cases: [string, LessonPart, string][] = [
      ['literal clip', part('a', 'look', [{ op: 'apply_look', args: { clipId: 'clp_owner123', lookId: 'warm-sun' } }]), 'steps[0].args.clipId'],
      ['$assetHash', part('b', 'effect', [{ op: 'add_effect', args: { clipId: clip, type: 'color.lut', params: { lut: { $assetHash: 'sha256:00' } } } }]), 'steps[0].args.params.lut'],
      ['words', part('c', 'title', [{ op: 'update_text', args: { clipId: clip, text: 'שלום לכולם' } }]), 'steps[0].args.text'],
      ['font', part('d', 'title', [{ op: 'update_text', args: { clipId: clip, style: { fontFamily: 'My Secret Handwriting' } } }]), 'steps[0]'],
      ['add_clip', part('e', 'trim', [{ op: 'add_clip', args: { clipId: clip, assetId: 'ast_1' } }]), 'steps[0].op'],
    ];
    for (const [name, p, path] of cases) {
      const v = validateSkillParts([look, p], versionsOf([look]), { rehearse: false });
      expect(v.parts.map((x) => x.key), name).toEqual(['look']);
      expect(v.dropped, name).toHaveLength(1);
      expect(v.dropped[0]!.code, name).toBe('lesson_rule');
      expect(v.dropped[0]!.path, name).toBe(path);
      // paths only, never values
      expect(JSON.stringify(v.dropped), name).not.toMatch(/clp_owner123|sha256|שלום|Secret|ast_1/);
    }
  });
  it('a string leaf longer than 200 characters drops the part `too_long` with its path, never the value', () => {
    const long = part('tint', 'effect', [{ op: 'add_effect', args: { clipId: clip, type: 'color.tint', params: { color: `#${'f'.repeat(300)}` } } }]);
    const v = validateSkillParts([long, look], versionsOf([look]), { rehearse: false });
    expect(v.dropped).toEqual([{ index: 0, key: 'tint', code: 'too_long', path: 'steps[0].args.params.color' }]);
    expect(v.parts.map((p) => p.key)).toEqual(['look']);
  });
  it('together: a key named twice drops the later part; past the step limit the trailing parts are dropped `limits`', () => {
    const lookAgain = part('look', 'look', [{ op: 'apply_look', args: { clipId: clip, lookId: 'ice' } }]);
    const v = validateSkillParts([look, gain, lookAgain], versionsOf([look, gain]), { rehearse: false });
    expect(v.parts).toEqual([look, gain]);
    expect(v.dropped).toEqual([{ index: 2, key: 'look', code: 'lesson_rule', path: 'key', opCode: 'invalid_args' }]);
    const big = (n: number) => part(`t${n}`, 'transform', Array.from({ length: 16 }, (_, i) => ({ op: 'set_clip_transform', args: { clipId: clip, transform: { scale: 1 + i / 100 } } })));
    const five = [big(1), big(2), big(3), big(4), big(5)];
    const w = validateSkillParts(five, versionsOf(five), { rehearse: false });
    expect(w.parts.map((p) => p.key)).toEqual(['t1', 't2', 't3', 't4']);
    expect(w.dropped).toEqual([{ index: 4, key: 't5', code: 'limits', path: 'steps' }]);
    expect(w.parts.reduce((n, p) => n + p.steps.length, 0)).toBe(LESSON_LIMITS.steps);
  });
});

describe('readSkillEntry', () => {
  const def = { format: 1, id: 'skl_abcdef123456', name: 'חם ורך', from: 'owner', selector: { by: 'chosen' }, parts: [look, gain], opVersions: versionsOf([look, gain]) };
  it('reads a definition and keeps the parts that pass; a bad part is dropped, not the skill', () => {
    const r = readSkillEntry({ ...def, parts: [look, { key: 'x', kind: 'retired', steps: [] }, gain] });
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.def.parts).toEqual([look, gain]); expect(r.validation.dropped.map((d) => d.index)).toEqual([1]); }
  });
  it('future_format, unreadable (with the id when it reads), too_large, no_parts_left', () => {
    expect(readSkillEntry({ ...def, format: 2 })).toEqual({ ok: false, id: 'skl_abcdef123456', reason: 'future_format', def: null });
    expect(readSkillEntry({ ...def, extra: 1 })).toMatchObject({ ok: false, id: 'skl_abcdef123456', reason: 'unreadable', def: null });
    expect(readSkillEntry('not a skill')).toMatchObject({ ok: false, id: null, reason: 'unreadable' });
    expect(readSkillEntry({ ...def, id: 'nope' })).toMatchObject({ ok: false, id: null, reason: 'unreadable' });
    const huge = { ...def, opVersions: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [`op_${'x'.repeat(20)}_${i}`, 1])) };
    expect(readSkillEntry(huge)).toMatchObject({ ok: false, id: 'skl_abcdef123456', reason: 'too_large' });
    const r = readSkillEntry({ ...def, parts: [{ key: 'x', kind: 'retired', steps: [] }] });
    expect(r).toMatchObject({ ok: false, id: 'skl_abcdef123456', reason: 'no_parts_left' });
  });
});

// ------------------------------------------------------------------ rehearsal
const TEXT_IN = (TextAnimationSchema.shape.in.unwrap() as unknown as { options: string[] }).options;
const ANIMATE_IN = ((getOp('animate_clip')!.args as unknown as { shape: { in: { unwrap(): { options: string[] } } } }).shape.in.unwrap().options).filter((m) => m !== 'none');
const MOD_TYPE = EFFECTS.map((e) => e.id).find((t) => modulatableParams(t).length > 0)!;
const fx = (type: string, params: Record<string, unknown>): LessonStep => ({ op: 'add_effect', args: { clipId: clip, type, params }, bind: 'fx' });
const ref = { $ref: 'fx', out: 'effectId' };
/** One valid step (with the steps it needs before it) for every LESSON_STEP_OPS op. */
const VALID: Record<string, LessonStep[]> = {
  apply_text_preset: [{ op: 'apply_text_preset', args: { clipId: clip, presetId: TEXT_PRESETS[0]!.id } }],
  update_text: [{ op: 'update_text', args: { clipId: clip, style: { sizeFrac: 0.1 } } }],
  set_text_animation: [{ op: 'set_text_animation', args: { clipId: clip, animation: { in: TEXT_IN.find((x) => x !== 'none')!, inFrames: { $frames: 10, rate: R30 } } } }],
  set_clip_transform: [{ op: 'set_clip_transform', args: { clipId: clip, transform: { scale: 1.1 } } }],
  set_clip_speed: [{ op: 'set_clip_speed', args: { clipId: clip, speed: 2 } }],
  set_clip_gain: [{ op: 'set_clip_gain', args: { clipId: sound, gain: 0.8 } }],
  trim_clip: [{ op: 'trim_clip', args: { clipId: clip, edge: 'start', to: { $edge: 'start', by: T.frameTime(3, R30) } } }],
  set_clip_pitch: [{ op: 'set_clip_pitch', args: { clipId: sound, keepPitch: true } }],
  set_clip_reverse: [{ op: 'set_clip_reverse', args: { clipId: clip, reverse: true } }],
  animate_clip: [{ op: 'animate_clip', args: { clipId: clip, in: ANIMATE_IN[0]!, inFrames: { $frames: 10, rate: R30 } } }],
  apply_motion_preset: [{ op: 'apply_motion_preset', args: { clipId: clip, presetId: MOTION_PRESETS[0]!.id } }],
  set_clip_fades: [{ op: 'set_clip_fades', args: { clipId: sound, fadeIn: { $dur: T.rt(1, 2) } } }],
  add_audio_effect: [{ op: 'add_audio_effect', args: { clipId: sound, type: 'space.reverb', params: {} } }],
  apply_audio_preset: [{ op: 'apply_audio_preset', args: { clipId: sound, presetId: AUDIO_PRESETS[0]!.id } }],
  apply_look: [{ op: 'apply_look', args: { clipId: clip, lookId: 'warm-sun' } }],
  set_colour_grade: [{ op: 'set_colour_grade', args: { clipId: clip, params: { exposure: 0.1 } } }],
  add_effect: [fx('color.sepia', { amount: 0.5 })],
  update_effect: [fx('color.sepia', { amount: 0.5 }), { op: 'update_effect', args: { clipId: clip, effectId: ref, enabled: false } }],
  set_effect_modulator: [fx(MOD_TYPE, {}), { op: 'set_effect_modulator', args: { clipId: clip, effectId: ref, param: modulatableParams(MOD_TYPE)[0]!, modulator: { depth: 0.01 } } }],
  set_clip_blend: [{ op: 'set_clip_blend', args: { clipId: clip, mode: 'multiply' } }],
  set_transition: [{ op: 'set_transition', args: { clipId: clip, type: TRANSITION_IDS[0], frames: { $frames: 10, rate: R30 } } }],
  set_transition_options: [{ op: 'set_transition', args: { clipId: clip, type: TRANSITION_IDS[0], frames: { $frames: 10, rate: R30 } } }, { op: 'set_transition_options', args: { clipId: clip, sync: 'beat' } }],
  set_clip_stabilise: [{ op: 'set_clip_stabilise', args: { clipId: clip, stabilise: { strength: 50 } } }],
};
const partFor = (op: string): LessonPart => part('p', (learnRow(op) as { part: LessonPartKind }).part, VALID[op]!);

describe('the rehearsal (plan §4.3 step 4, risk 5)', () => {
  it('rehearsalDocument: 30 fps, a video clip with its linked sound, a still, a title, an audio-only clip; deterministic', () => {
    const d = rehearsalDocument();
    const ids = rehearsalIds();
    expect(d.settings.frameRate).toEqual(R30);
    const v = findClip(d, ids.video)!, vs = findClip(d, ids.videoSound)!;
    expect(v.track.kind).toBe('video');
    expect(vs.track.kind).toBe('audio');
    expect(v.clip.type === 'media' && vs.clip.type === 'media' && v.clip.linkGroupId && v.clip.linkGroupId === vs.clip.linkGroupId).toBeTruthy();
    expect(d.assets[(findClip(d, ids.still)!.clip as { assetId: string }).assetId]!.kind).toBe('image');
    expect(findClip(d, ids.title)!.clip.type).toBe('text');
    const s = findClip(d, ids.sound)!;
    expect(s.track.kind).toBe('audio');
    expect(d.assets[(s.clip as { assetId: string }).assetId]!.kind).toBe('audio');
    expect(canonical(rehearsalDocument())).toBe(canonical(d));
    d.name = 'changed'; // a copy each time
    expect(rehearsalDocument().name).toBe('rehearsal');
  });
  it('passes for every LESSON_STEP_OPS op with a valid step', () => {
    expect(Object.keys(VALID).sort()).toEqual([...LESSON_STEP_OPS].sort());
    for (const op of LESSON_STEP_OPS) expect(rehearseSkillPart(partFor(op)), op).toEqual({ ok: true });
    // and every step really applies on the synthetic clip, except stabilise, which needs the file's measured camera motion
    const ids = rehearsalIds();
    const skipped = LESSON_STEP_OPS.flatMap((op) => {
      const p = partFor(op);
      return planApplyLesson(rehearsalDocument(), { sourceClipId: 'skl_x', parts: [p], targets: [p.kind === 'title' ? ids.title : ids.video] }).skipped.map((s) => `${op}:${s.code}`);
    });
    expect(skipped).toEqual(['set_clip_stabilise:incompatible']);
  });
  it('fails only on invalid_args / forbidden_op / unknown_op / not_found; a skip that depends on the target passes', () => {
    // stabilise needs the file's measured motion: a target fact, so the rehearsal passes although the plan skips it
    const plan = planApplyLesson(rehearsalDocument(), { sourceClipId: 'skl_x', parts: [partFor('set_clip_stabilise')], targets: [rehearsalIds().video] });
    expect(plan.skipped.map((s) => s.code)).not.toContain('invalid_args');
    expect(rehearseSkillPart(part('g', 'gain', [{ op: 'set_clip_gain', args: { clipId: sound, gain: 99 } }]))).toMatchObject({ ok: false, opCode: 'invalid_args' });
    expect(rehearseSkillPart(part('t', 'transition', [{ op: 'set_transition', args: { clipId: clip, type: 'no-such-transition' } }]))).toMatchObject({ ok: false, opCode: 'invalid_args' });
    expect(rehearseSkillPart(part('x', 'look', [{ op: 'add_clip', args: { clipId: clip } }]))).toMatchObject({ ok: false, opCode: 'forbidden_op' });
    // a look id the catalogue does not hold is refused not_found by the op: a rehearsal failure (lead, after W1: every target of the
    // rehearsal document exists, so not_found can only mean a catalogue id this build does not hold; proof check 9h)
    expect(rehearseSkillPart(part('l', 'look', [{ op: 'apply_look', args: { clipId: clip, lookId: 'no-such-look' } }]))).toMatchObject({ ok: false, opCode: 'not_found' });
    // title parts rehearse on the title, so a title preset is not refused for want of words
    expect(rehearseSkillPart(partFor('apply_text_preset'))).toEqual({ ok: true });
  });
});

// ------------------------------------------------------------------ targets
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const fr = (n: number) => T.frameTime(n, R30);
function timeline() {
  let doc = createProject({ id: 'prj_sel', name: 'sel', width: 1920, height: 1080, frameRate: R30 });
  let seq = 0;
  const run = (ops: OpCall[]) => { const r = applyTransaction(doc, ops, { idSeed: `s${seq++}_`, actor: 'user:local', allowInternal: true }); doc = r.doc; return r.results[0]!.output as Record<string, string>; };
  const asset = (kind: 'video' | 'image' | 'audio' | 'lut', w = 1920, h = 1080, n = 0) => run([{ op: 'import_asset', args: { asset: {
    kind, name: `${kind}${n}`, contentHash: `sha256:${String(n).padStart(2, '0').repeat(32)}`, byteSize: 1, container: 'x', mimeType: 'x/x', duration: kind === 'image' || kind === 'lut' ? T.ZERO : T.rt(20, 1), provenance: prov,
    ...(kind === 'video' ? { video: { width: w, height: h, frameRate: R30, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' } } : {}),
    ...(kind === 'image' ? { image: { width: w, height: h, codec: 'png', hasAlpha: false } } : {}),
    ...(kind === 'audio' ? { audio: { sampleRate: 48000, channels: 2, codec: 'pcm' } } : {}),
    ...(kind === 'lut' ? { lut: { size: 2, title: null } } : {}),
  } } }]).assetId!;
  const land = asset('video', 1920, 1080, 1), port = asset('video', 1080, 1920, 2), img = asset('image', 1000, 1000, 3), aud = asset('audio', 0, 0, 4);
  asset('lut', 0, 0, 5);
  const V1 = run([{ op: 'add_clip', args: { assetId: land, trackId: 'trk_video', audioTrackId: 'trk_audio', start: fr(0), sourceIn: fr(0), duration: fr(60) } }]);
  const V2 = run([{ op: 'add_clip', args: { assetId: port, trackId: 'trk_video', audioTrackId: 'trk_audio', start: fr(60), sourceIn: fr(0), duration: fr(90) } }]);
  const S = run([{ op: 'add_clip', args: { assetId: img, trackId: 'trk_video', start: fr(150), duration: fr(30) } }]);
  const V3 = run([{ op: 'add_clip', args: { assetId: land, trackId: 'trk_video', start: fr(180), sourceIn: fr(0), duration: fr(30), withLinkedAudio: false } }]);
  const TT = run([{ op: 'add_text', args: { text: 'כותרת', trackId: 'trk_text', start: fr(0), duration: fr(30) } }]);
  const A = run([{ op: 'add_clip', args: { assetId: aud, trackId: 'trk_audio', start: fr(300), sourceIn: fr(0), duration: fr(30) } }]);
  // a drawing «ציור חי» on the text track: a drawn clip, never a title target
  const D = run([{ op: 'add_ink', args: { start: fr(60), strokes: [{ brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: [1000, 1100, 1200], y: [-500, -500, -500], t: [0, 20, 40] }] } }]);
  return { D: D.clipId!, doc, V1: V1.clipId!, V1s: V1.audioClipId!, V2: V2.clipId!, V2s: V2.audioClipId!, S: S.clipId!, V3: V3.clipId!, T: TT.clipId!, A: A.clipId! };
}
const kind = (kinds: ('video' | 'picture' | 'title' | 'sound')[], more: Partial<Extract<SkillSelector, { by: 'kind' }>> = {}): SkillSelector => ({ by: 'kind', kinds, ...more });

describe('foldLinkGroups / selectSkillTargets (C3)', () => {
  it('kind: video/picture by asset kind (never lut), title = text clip, sound = audio-track clip with no picture partner; timeline order', () => {
    const t = timeline();
    const sel = (s: SkillSelector) => selectSkillTargets(t.doc, s, { steps: 1 }).targets;
    expect(sel(kind(['video']))).toEqual([t.V1, t.V2, t.V3]);
    expect(sel(kind(['picture']))).toEqual([t.S]);
    expect(findClip(t.doc, t.D)!.clip.type).toBe('drawn');
    expect(findClip(t.doc, t.D)!.track.kind).toBe('text');
    expect(sel(kind(['title']))).toEqual([t.T]);
    expect(sel(kind(['sound']))).toEqual([t.A]); // the linked sounds of V1 and V2 have a picture partner
    expect(sel(kind(['video', 'picture', 'title', 'sound']))).toEqual([t.V1, t.V2, t.S, t.V3, t.T, t.A]); // track index, then start
    const both = selectSkillTargets(t.doc, kind(['video', 'sound']), { steps: 1 });
    expect(both.targets).toEqual([t.V1, t.V2, t.V3, t.A]);
    expect(both.partnersFolded.sort()).toEqual([t.V1s, t.V2s].sort());
  });
  it('withSound, shape, minLength and maxLength read document facts', () => {
    const t = timeline();
    const sel = (s: SkillSelector) => selectSkillTargets(t.doc, s, { steps: 1 }).targets;
    expect(sel(kind(['video'], { withSound: true }))).toEqual([t.V1, t.V2]);
    expect(sel(kind(['video', 'picture'], { withSound: false }))).toEqual([t.S, t.V3]);
    expect(sel(kind(['video', 'picture'], { shape: 'portrait' }))).toEqual([t.V2]);
    expect(sel(kind(['video', 'picture', 'title'], { shape: 'square' }))).toEqual([t.S]); // a title has no shape
    expect(sel(kind(['video', 'picture', 'title', 'sound'], { minLength: T.rt(2, 1) }))).toEqual([t.V1, t.V2]);
    expect(sel(kind(['video'], { minLength: T.rt(2, 1), maxLength: T.rt(2, 1) }))).toEqual([t.V1]); // inclusive, exact
    expect(sel(kind(['video'], { maxLength: T.rt(1, 1) }))).toEqual([t.V3]);
  });
  it('explicit targets: both halves of a pair are one target (the picture clip); unknown ids are kept; chosen without targets is empty', () => {
    const t = timeline();
    const r = selectSkillTargets(t.doc, { by: 'chosen' }, { targets: [t.V1s, t.A, t.V1, 'clp_missing', t.V2s], steps: 3 });
    expect(r.targets).toEqual([t.V1, t.V2s, t.A, 'clp_missing']);
    expect(r.partnersFolded).toEqual([t.V1s]);
    expect(foldLinkGroups(t.doc, [t.V1, t.V1, t.V1s])).toEqual({ ids: [t.V1], folded: [t.V1s] });
    expect(selectSkillTargets(t.doc, { by: 'chosen' }, { steps: 1 })).toEqual({ targets: [], matched: 0, partnersFolded: [] });
    // explicit targets win over a kind selector
    expect(selectSkillTargets(t.doc, kind(['title']), { targets: [t.S], steps: 1 }).targets).toEqual([t.S]);
  });
  it('exclude removes the clip and its link group; the cap keeps the first in timeline order and counts the rest', () => {
    const t = timeline();
    expect(selectSkillTargets(t.doc, kind(['video']), { exclude: [t.V1], steps: 1 }).targets).toEqual([t.V2, t.V3]);
    expect(selectSkillTargets(t.doc, { by: 'chosen' }, { targets: [t.V1s, t.V2], exclude: [t.V1], steps: 1 }).targets).toEqual([t.V2]);
    const capped = selectSkillTargets(t.doc, kind(['video', 'picture', 'title', 'sound']), { steps: 400 }); // 2000 / 400 = 5
    expect(capped.targets).toEqual([t.V1, t.V2, t.S, t.V3, t.T]);
    expect(capped).toMatchObject({ matched: 6, cap: { left: 1 } });
    expect(selectSkillTargets(t.doc, kind(['video']), { steps: 1 }).cap).toBeUndefined();
  });
  it('the cap at LESSON_LIMITS.targets', () => {
    let doc = createProject({ id: 'prj_many', name: 'many', frameRate: R30 });
    const r = applyTransaction(doc, Array.from({ length: 210 }, (_, i) => ({ op: 'add_text', args: { text: 'x', trackId: 'trk_text', start: fr(i * 2), duration: fr(2) } })), { idSeed: 'm_', actor: 'user:local' });
    doc = r.doc;
    const s = selectSkillTargets(doc, kind(['title']), { steps: 1 });
    expect(s.targets).toHaveLength(LESSON_LIMITS.targets);
    expect(s.cap).toEqual({ left: 10 });
  });
});

// ------------------------------------------------------------------ args, ids, definitions
const derivedPart = (p: LessonPart): DerivedPart => ({ key: p.key, kind: p.kind, steps: p.steps.map((s) => ({ ...s, fromTx: ['tx_1', 'tx_2'] })), detail: { gain: 0.8 }, sound: p.kind === 'gain' });

describe('skillLessonArgs (C11), skillIdOf, skillFromLesson', () => {
  const def: ValidSkillDef = { format: 1, id: 'skl_0123456789ab', name: 'n', from: 'owner', selector: { by: 'chosen' }, parts: [look, gain], opVersions: versionsOf([look, gain]), learnedFrom: { projectId: 'prj_a', clipId: 'clp_src' } };
  it('sourceClipId = learnedFrom.clipId in its own project, else the skill id; never among the targets', () => {
    const own = skillLessonArgs(def, ['clp_1', 'clp_src', 'clp_2'], { projectId: 'prj_a' });
    expect(own).toEqual({ sourceClipId: 'clp_src', parts: [look, gain], targets: ['clp_1', 'clp_2'] });
    const other = skillLessonArgs(def, ['clp_1', 'clp_src'], { projectId: 'prj_b' });
    expect(other.sourceClipId).toBe('skl_0123456789ab');
    expect(other.targets).toEqual(['clp_1', 'clp_src']);
    const { learnedFrom: _drop, ...noLearned } = def;
    expect(skillLessonArgs(noLearned, ['skl_0123456789ab', 'clp_1'], { projectId: 'prj_a' }).targets).toEqual(['clp_1']);
  });
  it('a skill run in another project applies through planApplyLesson (one plan, the op not looking the source up)', () => {
    const t = timeline();
    const plan = planApplyLesson(t.doc, skillLessonArgs(def, [t.V1, t.V2], { projectId: 'prj_sel' }));
    expect(plan.applied).toHaveLength(4);
    expect(plan.skipped).toEqual([]);
  });
  it('skillIdOf is deterministic over the canonical {selector, parts}: key order and equal times written differently do not change it', () => {
    const id = skillIdOf({ selector: { by: 'chosen' }, parts: [fades] });
    expect(id).toMatch(/^skl_[0-9a-f]{12}$/);
    const reordered = { steps: [{ args: { fadeOut: { $dur: T.rt(2, 4) }, fadeIn: { $dur: T.rt(1, 2) }, clipId: sound }, op: 'set_clip_fades' }], kind: 'fades', key: 'fades' } as unknown as LessonPart;
    expect(skillIdOf({ parts: [reordered], selector: { by: 'chosen' } })).toBe(id);
    expect(skillIdOf({ selector: kind(['video']), parts: [fades] })).not.toBe(id);
    expect(skillIdOf({ selector: { by: 'chosen' }, parts: [look] })).not.toBe(id);
  });
  it('skillFromLesson strips fromTx and detail, keeps the ticked parts, cleans the name, and picks the title kind only for all-title skills', () => {
    const title = part('title', 'title', [{ op: 'update_text', args: { clipId: clip, style: { sizeFrac: 0.1 } } }]);
    const lesson = { clipId: 'clp_src', parts: [look, gain, title].map(derivedPart) };
    const d = skillFromLesson(lesson, { name: 'חם‮ ורך\n', from: 'owner', partKeys: ['look', 'gain'], learnedFrom: { projectId: 'prj_a', clipId: 'clp_src' } });
    expect(d.parts).toEqual([look, gain]);
    expect(JSON.stringify(d)).not.toMatch(/fromTx|detail/);
    expect(d.selector).toEqual({ by: 'chosen' });
    expect(d.name).toBe('חם ורך');
    expect(d.opVersions).toEqual(skillOpVersions([look, gain]));
    expect(d.id).toBe(skillIdOf({ selector: d.selector, parts: d.parts }));
    expect(d.learnedFrom).toEqual({ projectId: 'prj_a', clipId: 'clp_src' });
    expect(d).toMatchObject({ format: 1, from: 'owner' });
    expect(skillFromLesson(lesson, { name: 'כותרת', from: 'agent', partKeys: ['title'] }).selector).toEqual({ by: 'kind', kinds: ['title'] });
    expect(skillFromLesson(lesson, { name: 'הכול', from: 'owner' }).parts.map((p) => p.key)).toEqual(['look', 'gain', 'title']);
    expect(skillFromLesson(lesson, { name: 'x', from: 'owner', partKeys: ['title'], selector: { by: 'chosen' } }).selector).toEqual({ by: 'chosen' });
    expect('learnedFrom' in skillFromLesson(lesson, { name: 'x', from: 'file' })).toBe(false);
    // what it makes passes the validator unchanged
    expect(validateSkillParts(d.parts, d.opVersions, { rehearse: true })).toEqual({ parts: d.parts, dropped: [], opChanged: [] });
  });
  it('the core is built', () => { expect(SKILLS_CORE_BUILT).toBe(true); expect(SKILL_LIMITS.stringChars).toBe(200); });
});

export type { ProjectDocument };
