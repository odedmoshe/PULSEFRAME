/**
 * The twin test and the touches check of «למדו אותי פעם אחת» (wave 8 teach, W1; teach-verify "Most likely to go wrong" 2 and 3).
 * TWIN: seeded logs of every learnable step op on a clip A (its linked sound As, and a title TA) are committed as the store commits
 * them; the SAME ops are made by hand on a twin B (ids and times mapped); the lesson derived from A is applied to a fresh twin C.
 * C, its sound and its title must then equal B's, clip-local (ids, start, link id and effect order aside: a lesson never carries an
 * effect's position, C7). The logs are drawn kind by kind in LESSON_PART_ORDER (edits interleave freely INSIDE a kind): a lesson
 * applies its parts in that fixed order whatever the order of the edits (C10), so an edit order across kinds is a different film by
 * design and is not what this test compares. Not drawn (each said why): set_clip_stabilise here (the touches check below runs it on a
 * measured file); a date-stamp's typed text (words, never carried: lessonContracts.test.ts C5); edits of effects the window did not
 * make (made_before). Known and kept (the lead's `last` rule): a speed changed twice is learned as its last value; by hand, at a rate
 * where the first speed's length is not a whole number of frames, the in-between rounding can leave the clip a frame shorter than the
 * lesson's single change does. The menu's speeds on 60 frames never round, so this test does not meet it.
 * TOUCHES: every lesson commit of the twin run, and every step op on its own, changes only the target and its linked partners
 * (diffEntities), so saveTarget / restoreTarget put a refused pair back exactly; plan = commit; undo restores the document.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, AUDIO_PRESETS, canonical, createProject, creativeProjection, deriveLesson, diffEntities, findClip, LESSON_PART_ORDER, LESSON_STEP_OPS,
  lessonArgsOf, MOTION_PRESETS, OpError, partnersOf, planApplyLesson, restoreEntities, SST, TextAnimationSchema, validateLessonArgs,
  type Clip, type LessonPartKind, type LessonTxRow, type OpCall, type ProjectDocument, getOp,
} from './index.ts';

const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const OWNER = 'user:local';
const OFFSET = 300; // B starts 300 frames after A, C 600

function rng(seed: number) {
  let a = seed >>> 0;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { rnd, int: (n: number) => Math.floor(rnd() * n), pick: <X>(xs: readonly X[]): X => xs[Math.floor(rnd() * xs.length)]! };
}

interface Log { doc: ProjectDocument; rows: LessonTxRow[]; rev: number }
function commit(l: Log, ops: OpCall[], allowInternal = false) {
  const r = applyTransaction(l.doc, ops, { idSeed: `tw${l.rev}_`, actor: OWNER, allowInternal });
  const changes = diffEntities(l.doc, r.doc);
  l.rev++;
  l.rows.unshift({ id: `tx_${l.rev}`, revision: l.rev, actor: OWNER, kind: 'edit', label: null, requestId: null, undoes: null, undoneBy: null,
    ops: ops.map((x) => ({ op: x.op, args: structuredClone(x.args) as Record<string, unknown> })), results: r.results.map((x) => ({ op: x.op, ...(x.output ? { output: structuredClone(x.output) } : {}) })), changes: structuredClone(changes) });
  l.doc = r.doc;
  return r;
}
const out = (r: { results: { output?: Record<string, unknown> }[] }) => r.results[r.results.length - 1]!.output!;

function twins(rate: T.Rate) {
  const fr = (n: number) => T.frameTime(n, rate);
  const l: Log = { doc: createProject({ id: 'prj_twin', name: 'Twin', width: 640, height: 360, frameRate: rate }), rows: [], rev: 0 };
  const frames = Math.round((8 * rate.num) / rate.den);
  const asset = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'1'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: rate, codec: 'h264', rotation: 0, frameCount: frames }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov };
  commit(l, [{ op: 'import_asset', args: { asset } }], true);
  const vid = Object.keys(l.doc.assets)[0]!;
  const clips: { clipId: string; audioClipId: string; trackId: string }[] = [];
  const titles: string[] = [];
  for (const k of [0, 1, 2]) {
    const first = clips[0];
    clips.push(out(commit(l, [{ op: 'add_clip', args: { assetId: vid, start: fr(30 + k * OFFSET), sourceIn: fr(60), duration: fr(60), withLinkedAudio: true, ...(first ? { trackId: first.trackId, audioTrackId: findClip(l.doc, first.audioClipId)!.track.id } : {}) } }])) as never);
    const tt = findClip(l.doc, titles[0] ?? '')?.track.id;
    titles.push(out(commit(l, [{ op: 'add_text', args: { text: 'כותרת', start: fr(30 + k * OFFSET), duration: fr(60), ...(tt ? { trackId: tt } : {}) } }])).clipId as string);
  }
  return { l, fr, vid, A: clips[0]!, B: clips[1]!, C: clips[2]!, TA: titles[0]!, TB: titles[1]!, TC: titles[2]! };
}

/** The menu of learnable step ops, by part kind. `a` is A's ids; the generator reads A's current state. */
const ANIMATE_IN = ((getOp('animate_clip')!.args as unknown as { shape: { in: { unwrap(): { options: string[] } } } }).shape.in.unwrap().options).filter((m) => m !== 'none');
const TEXT_IN = (TextAnimationSchema.shape.in.unwrap() as unknown as { options: string[] }).options;
const TEXT_OUT = (TextAnimationSchema.shape.out.unwrap() as unknown as { options: string[] }).options;
const PRESETS = MOTION_PRESETS.filter((m) => m.kind === 'in' || m.kind === 'out' || m.kind === 'move').map((m) => ({ id: m.id, kind: m.kind }));
interface Ids { A: string; As: string; TA: string; fx: string[]; afx: string[]; grade: string[] }
type Gen = (doc: ProjectDocument, ids: Ids, g: ReturnType<typeof rng>, fr: (n: number) => T.RationalTime) => OpCall;
const MENU: Record<LessonPartKind, Gen[]> = {
  speed: [
    (_d, i, g) => ({ op: 'set_clip_speed', args: { clipId: i.A, speed: g.pick([0.5, 0.75, 1, 1.5, 2]) } }),
    (_d, i, g) => ({ op: 'set_clip_reverse', args: { clipId: i.A, reverse: g.rnd() < 0.6 } }),
    (_d, i, g) => ({ op: 'set_clip_pitch', args: { clipId: g.rnd() < 0.5 ? i.A : i.As, keepPitch: g.rnd() < 0.6 } }),
  ],
  trim: [(d, i, g, fr) => {
    const c = findClip(d, i.A)!.clip, edge = g.pick(['start', 'end'] as const);
    const at = edge === 'start' ? c.start : T.add(c.start, c.duration);
    return { op: 'trim_clip', args: { clipId: g.rnd() < 0.8 ? i.A : i.As, edge, to: T.add(at, fr(g.pick([-5, -2, -1, 1, 3, 4, 7]))) } };
  }],
  transform: [(_d, i, g) => ({ op: 'set_clip_transform', args: { clipId: i.A, transform: Object.fromEntries([['x', g.pick([-0.2, 0, 0.1])], ['scale', g.pick([0.8, 1, 1.3])], ['rotation', g.pick([0, 5, -10])], ['opacity', g.pick([0.5, 1])]].filter(() => g.rnd() < 0.5)) } })],
  motion: [
    (_d, i, g) => { const p = g.pick(PRESETS); return { op: 'apply_motion_preset', args: { clipId: i.A, presetId: p.id, ...(p.kind !== 'move' && g.rnd() < 0.5 ? { frames: 4 + g.int(12) } : {}) } }; },
    (_d, i, g) => { const side = g.pick(['in', 'out', 'both'] as const); return { op: 'animate_clip', args: { clipId: i.A, ...(side !== 'out' ? { in: g.pick(ANIMATE_IN), ...(g.rnd() < 0.5 ? { inFrames: 3 + g.int(10) } : {}) } : {}), ...(side !== 'in' ? { out: g.pick(ANIMATE_IN), ...(g.rnd() < 0.5 ? { outFrames: 3 + g.int(10) } : {}) } : {}) } }; },
  ],
  look: [
    (_d, i, g) => ({ op: 'apply_look', args: { clipId: i.A, lookId: g.pick(['warm-sun', 'ice', 'vintage']) } }),
    (_d, i, g) => ({ op: 'set_colour_grade', args: { clipId: i.A, mode: g.pick(['merge', 'replace']), params: Object.fromEntries([['exposure', g.pick([-0.5, 0.3])], ['contrast', g.pick([0.8, 1.2])], ['saturation', g.pick([0.5, 1.3])]].filter(() => g.rnd() < 0.6)) } }),
    (_d, i, g) => (i.grade.length ? { op: 'update_effect', args: { clipId: i.A, effectId: g.pick(i.grade), params: { tint: g.pick([-0.1, 0.1]) } } } : { op: 'apply_look', args: { clipId: i.A, lookId: 'ice' } }),
  ],
  effect: [
    (_d, i, g) => { const type = g.pick(['blur.gaussian', 'distort.bulge', 'color.adjust', 'distort.wave']); return { op: 'add_effect', args: { clipId: i.A, type, ...(g.rnd() < 0.5 ? { params: type === 'blur.gaussian' ? { radius: g.pick([0.02, 0.1]) } : type === 'color.adjust' ? { saturation: g.pick([0.5, 1.5]) } : {} } : {}) } }; },
    (d, i, g) => { const live = i.fx.filter((id) => findClip(d, i.A)!.clip.effects?.some((e) => e.id === id)); if (!live.length) return { op: 'set_clip_blend', args: { clipId: i.A, mode: 'screen' } }; const id = g.pick(live); const t = findClip(d, i.A)!.clip.effects!.find((e) => e.id === id)!.type; return g.rnd() < 0.5 ? { op: 'update_effect', args: { clipId: i.A, effectId: id, enabled: g.rnd() < 0.5 } } : { op: 'update_effect', args: { clipId: i.A, effectId: id, params: t === 'blur.gaussian' ? { radius: 0.05 } : t === 'distort.bulge' ? { amount: 0.4 } : {} } }; },
    (d, i, g) => { const live = i.fx.filter((id) => findClip(d, i.A)!.clip.effects?.some((e) => e.id === id && ['blur.gaussian', 'distort.bulge', 'distort.wave'].includes(e.type))); if (!live.length) return { op: 'set_clip_blend', args: { clipId: i.A, mode: 'multiply' } }; const id = g.pick(live); const t = findClip(d, i.A)!.clip.effects!.find((e) => e.id === id)!.type; return { op: 'set_effect_modulator', args: { clipId: i.A, effectId: id, param: t === 'blur.gaussian' ? 'radius' : t === 'distort.wave' ? 'amplitude' : 'amount', modulator: g.rnd() < 0.2 ? null : { depth: g.pick([0.01, 0.05]), ...(g.rnd() < 0.5 ? { every: 1 + g.int(4) } : {}) } } }; },
    (d, i, g) => { const live = i.fx.filter((id) => findClip(d, i.A)!.clip.effects?.some((e) => e.id === id)); return live.length && g.rnd() < 0.5 ? { op: 'remove_effect', args: { clipId: i.A, effectId: g.pick(live) } } : { op: 'set_clip_blend', args: { clipId: i.A, mode: g.pick(['normal', 'screen', 'overlay']) } }; },
  ],
  title: [
    (_d, i, g) => ({ op: 'apply_text_preset', args: { clipId: i.TA, presetId: g.pick(['clean-white', 'classic-outline', 'bold-shadow']) } }),
    (_d, i, g) => ({ op: 'update_text', args: { clipId: i.TA, style: Object.fromEntries([['color', g.pick(['#FF0000', '#00FF00'])], ['fontWeight', g.pick([400, 700])], ['fontFamily', 'Heebo']].filter(() => g.rnd() < 0.6)) } }),
    (_d, i, g) => ({ op: 'set_text_animation', args: { clipId: i.TA, animation: g.rnd() < 0.15 ? null : Object.fromEntries([['in', g.pick(TEXT_IN)], ['out', g.pick(TEXT_OUT)], ['by', g.pick(['letter', 'word'])], ['inFrames', 5 + g.int(10)]].filter(() => g.rnd() < 0.6)) } }),
  ],
  gain: [(_d, i, g) => ({ op: 'set_clip_gain', args: { clipId: g.rnd() < 0.5 ? i.A : i.As, gain: g.pick([0, 0.5, 0.7, 1.5]) } })],
  fades: [(_d, i, g, fr) => ({ op: 'set_clip_fades', args: { clipId: i.As, ...(g.rnd() < 0.7 ? { fadeIn: fr(g.int(12)) } : {}), ...(g.rnd() < 0.6 ? { fadeOut: fr(g.int(12)) } : {}) } })],
  soundFx: [
    (_d, i, g) => ({ op: 'add_audio_effect', args: { clipId: g.rnd() < 0.5 ? i.A : i.As, type: g.pick(['space.reverb', 'voice.telephone', 'tone.bassboost', 'space.echo']), ...(g.rnd() < 0.5 ? { params: { amount: g.pick([0.3, 0.8]) } } : {}) } }),
    (d, i, g) => { const live = i.afx.filter((id) => (findClip(d, i.As)!.clip as Extract<Clip, { type: 'media' }>).audioFx?.some((x) => x.id === id)); if (!live.length) return { op: 'apply_audio_preset', args: { clipId: i.As, presetId: g.pick(AUDIO_PRESETS.map((p) => p.id)) } }; const r = g.rnd(); return r < 0.4 ? { op: 'remove_audio_effect', args: { clipId: i.As, effectId: g.pick(live) } } : { op: 'update_audio_effect', args: { clipId: i.As, effectId: g.pick(live), ...(r < 0.7 ? { params: { amount: 0.6 } } : { enabled: g.rnd() < 0.5 }) } }; },
    (_d, i, g) => ({ op: 'apply_audio_preset', args: { clipId: i.As, presetId: g.pick([...AUDIO_PRESETS.map((p) => p.id), null]) } }),
  ],
  transition: [
    (_d, i, g) => ({ op: 'set_transition', args: { clipId: i.A, type: g.rnd() < 0.15 ? null : g.pick(['dissolve', 'wipe-left', 'dip-black']), ...(g.rnd() < 0.6 ? { frames: 3 + g.int(12) } : {}) } }),
    (_d, i, g) => ({ op: 'set_transition_options', args: { clipId: i.A, sync: g.rnd() < 0.7 ? 'beat' : null } }),
  ],
  stabilise: [],
};

/** Map A's ids, times and made effects to B's (by hand on the twin). */
function toTwin(call: OpCall, map: Map<string, string>, fr: (n: number) => T.RationalTime): OpCall {
  const args = structuredClone(call.args) as Record<string, unknown>;
  for (const k of ['clipId', 'effectId']) if (typeof args[k] === 'string' && map.has(args[k] as string)) args[k] = map.get(args[k] as string);
  if (call.op === 'trim_clip') args.to = T.add(args.to as T.RationalTime, fr(OFFSET));
  return { op: call.op, args };
}
/** Made effect ids of a call's output, in order (picture effect, sound effects, a look's grade). */
const madeIds = (op: string, o: Record<string, unknown> | undefined): string[] => {
  if (!o) return [];
  if (['add_effect', 'apply_look', 'set_colour_grade'].includes(op) && typeof o.effectId === 'string') return [o.effectId];
  if (['add_audio_effect', 'apply_audio_preset'].includes(op) && Array.isArray(o.effects)) return (o.effects as { effectId: string }[]).map((e) => e.effectId);
  return [];
};
/** A clip clip-locally: no id, start relative to `origin`, no link id, effects without ids in a fixed order. */
function local(c: Clip, origin: T.RationalTime): string {
  const x = structuredClone(c) as Record<string, unknown>;
  delete x.id; delete x.linkGroupId;
  x.start = T.normalize(T.sub(c.start, origin));
  if (Array.isArray(x.effects)) x.effects = (x.effects as Record<string, unknown>[]).map(({ id: _i, ...e }) => e).sort((a, b) => (canonical(a) < canonical(b) ? -1 : 1));
  if (Array.isArray(x.audioFx)) x.audioFx = (x.audioFx as Record<string, unknown>[]).map(({ id: _i, ...e }) => e);
  return canonical(x);
}
const ownIds = (doc: ProjectDocument, id: string) => { const f = findClip(doc, id)!; return new Set([id, ...partnersOf(doc, f.clip).map((p) => p.clip.id)]); };

function run(seed: number, rate: T.Rate, seen: Set<string>) {
  const g = rng(seed);
  const tw = twins(rate);
  const { l, fr } = tw;
  const ids: Ids = { A: tw.A.clipId, As: tw.A.audioClipId, TA: tw.TA, fx: [], afx: [], grade: [] };
  const map = new Map<string, string>([[tw.A.clipId, tw.B.clipId], [tw.A.audioClipId, tw.B.audioClipId], [tw.TA, tw.TB]]);
  let hand = l.doc; // B by hand (the same document: B is far from A, and every op of the menu changes only its own clip and partners)
  let n = 0, accepted = 0;
  for (const kind of LESSON_PART_ORDER) {
    if (!MENU[kind].length || g.rnd() < 0.35) continue;
    for (let k = 1 + g.int(4); k > 0; k--) {
      const call = g.pick(MENU[kind])(l.doc, ids, g, fr);
      let r;
      try { r = commit(l, [call]); } catch (e) { if (e instanceof OpError) continue; throw e; }
      accepted++;
      const twin = toTwin(call, map, fr);
      const h = applyTransaction(hand, [twin], { idSeed: `hand${n++}_`, actor: OWNER });
      hand = h.doc;
      const a = madeIds(call.op, r.results[0]!.output), b = madeIds(call.op, h.results[0]!.output);
      expect(b.length, `${seed}: ${call.op} made as many effects by hand`).toBe(a.length);
      a.forEach((id, j) => map.set(id, b[j]!));
      if (call.op === 'add_effect') ids.fx.push(...a);
      else if (call.op === 'add_audio_effect') ids.afx.push(...a);
      else if (call.op === 'apply_look' || call.op === 'set_colour_grade') ids.grade.push(...a);
    }
  }
  // the edits by hand landed on B (and its sound, TB) only, so the twin document is l.doc with B's state from `hand`
  const where = (x: string) => `seed ${seed} ${rate.num}/${rate.den}: ${x}`;
  let doc = l.doc;
  for (const [src, target] of [[ids.A, tw.C.clipId], [ids.TA, tw.TC]] as const) {
    const lesson = deriveLesson(l.doc, l.rows, src);
    if (!lesson.parts.length) continue;
    const args = lessonArgsOf(lesson, lesson.parts.map((p) => p.key), [target]);
    expect(() => validateLessonArgs(args), where('valid')).not.toThrow();
    for (const p of lesson.parts) for (const s of p.steps) seen.add(s.op);
    const plan = planApplyLesson(doc, args);
    let r;
    try { r = applyTransaction(doc, [{ op: 'apply_lesson', args }], { idSeed: `apply${seed}_`, actor: OWNER }); } catch (e) {
      // nothing applied anywhere: every part was refused for C as it would have been for B (the plan says so)
      expect(e, where('nothing')).toBeInstanceOf(OpError);
      expect(plan.applied, where('plan of nothing')).toEqual([]);
      continue;
    }
    expect(r.results[0]!.output, where('plan = commit')).toEqual(plan);
    const changed = diffEntities(doc, r.doc).map((c) => c.id);
    const mine = ownIds(doc, target);
    expect(changed.filter((id) => !mine.has(id)), where('touches only the target and its partners')).toEqual([]);
    const back = structuredClone(r.doc);
    restoreEntities(back, diffEntities(doc, r.doc).map((c) => ({ id: c.id, state: c.before })));
    expect(creativeProjection(back), where('undo')).toBe(creativeProjection(doc));
    doc = r.doc;
  }
  const pairs: [string, string, number][] = [[tw.B.clipId, tw.C.clipId, OFFSET], [tw.B.audioClipId, tw.C.audioClipId, OFFSET], [tw.TB, tw.TC, OFFSET]];
  for (const [b, c] of pairs) {
    const cb = findClip(hand, b)!.clip, cc = findClip(doc, c)!.clip;
    expect(local(cc, fr(30 + 2 * OFFSET)), where(`${c} equals ${b} by hand`)).toBe(local(cb, fr(30 + OFFSET)));
  }
  return accepted;
}

describe('twin: derive → apply equals the same ops by hand (seeded logs of every learnable step op)', () => {
  const seen = new Set<string>();
  let accepted = 0;
  for (const rate of [{ num: 30, den: 1 }, { num: 25, den: 1 }, { num: 30000, den: 1001 }]) {
    it(`rate ${rate.num}/${rate.den}: 40 seeds`, () => {
      for (let seed = 1; seed <= 40; seed++) accepted += run(seed * 7 + rate.num, rate, seen);
    });
  }
  it('every step op of the table except set_clip_stabilise was learned and applied in the run (stabilise: the touches test below)', () => {
    expect(accepted).toBeGreaterThan(400);
    expect(LESSON_STEP_OPS.filter((o) => !seen.has(o))).toEqual(['set_clip_stabilise']);
  });
});

describe('touches: each step op on its own changes only the target and its linked partners', () => {
  it('every LESSON_STEP_OPS op, run once as a lesson part on a clip with a linked sound (set_clip_stabilise on a measured file)', () => {
    const tw = twins({ num: 30, den: 1 });
    const { l } = tw;
    const k = 240;
    const col = (m: number, amp: number) => Array.from({ length: k }, (_, i) => ((i * m) % (2 * amp + 1)) - amp);
    commit(l, [{ op: 'attach_camera_motion', args: { assetId: tw.vid, from: 0, dx: col(37, 200), dy: col(53, 150), dr: col(71, 900), dz: col(29, 120), st: Array.from({ length: k }, (_, i) => (i === 0 ? SST.start : SST.ok)), method: 'test', params: { algo: 1, input: 'proxy' }, createdAt: '2026-11-26T00:00:00Z' } }], true);
    const slot = { $slot: 'clip' }, sound = { $slot: 'sound' };
    const R = { num: 30, den: 1 };
    const one: Record<string, { kind: LessonPartKind; steps: { op: string; args: Record<string, unknown>; bind?: string }[]; title?: true }> = {
      set_clip_speed: { kind: 'speed', steps: [{ op: 'set_clip_speed', args: { clipId: slot, speed: 1.5 } }] },
      set_clip_reverse: { kind: 'speed', steps: [{ op: 'set_clip_reverse', args: { clipId: slot, reverse: true } }] },
      set_clip_pitch: { kind: 'speed', steps: [{ op: 'set_clip_pitch', args: { clipId: sound, keepPitch: true } }] },
      trim_clip: { kind: 'trim', steps: [{ op: 'trim_clip', args: { clipId: slot, edge: 'end', to: { $edge: 'end', by: T.frameTime(-4, R) } } }] },
      set_clip_transform: { kind: 'transform', steps: [{ op: 'set_clip_transform', args: { clipId: slot, transform: { scale: 1.2 } } }] },
      animate_clip: { kind: 'motion', steps: [{ op: 'animate_clip', args: { clipId: slot, in: 'fade' } }] },
      apply_motion_preset: { kind: 'motion', steps: [{ op: 'apply_motion_preset', args: { clipId: slot, presetId: 'motion.in.pop' } }] },
      apply_look: { kind: 'look', steps: [{ op: 'apply_look', args: { clipId: slot, lookId: 'ice' } }] },
      set_colour_grade: { kind: 'look', steps: [{ op: 'set_colour_grade', args: { clipId: slot, params: { contrast: 1.1 }, mode: 'merge' } }] },
      add_effect: { kind: 'effect', steps: [{ op: 'add_effect', args: { clipId: slot, type: 'blur.gaussian' }, bind: 'fx' }, { op: 'update_effect', args: { clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, enabled: false } }, { op: 'set_effect_modulator', args: { clipId: slot, effectId: { $ref: 'fx', out: 'effectId' }, param: 'radius', modulator: { depth: 0.02 } } }] },
      set_clip_blend: { kind: 'effect', steps: [{ op: 'set_clip_blend', args: { clipId: slot, mode: 'screen' } }] },
      apply_text_preset: { kind: 'title', title: true, steps: [{ op: 'apply_text_preset', args: { clipId: slot, presetId: 'bold-shadow' } }] },
      update_text: { kind: 'title', title: true, steps: [{ op: 'update_text', args: { clipId: slot, style: { color: '#FF0000' } } }] },
      set_text_animation: { kind: 'title', title: true, steps: [{ op: 'set_text_animation', args: { clipId: slot, animation: { in: 'fade' } } }] },
      set_clip_gain: { kind: 'gain', steps: [{ op: 'set_clip_gain', args: { clipId: sound, gain: 0.5 } }] },
      set_clip_fades: { kind: 'fades', steps: [{ op: 'set_clip_fades', args: { clipId: sound, fadeIn: { $dur: T.frameTime(5, R) } } }] },
      add_audio_effect: { kind: 'soundFx', steps: [{ op: 'add_audio_effect', args: { clipId: slot, type: 'space.reverb' } }] },
      apply_audio_preset: { kind: 'soundFx', steps: [{ op: 'apply_audio_preset', args: { clipId: sound, presetId: 'hall' } }] },
      set_transition: { kind: 'transition', steps: [{ op: 'set_transition', args: { clipId: slot, type: 'dissolve', frames: { $frames: 6, rate: R } } }, { op: 'set_transition_options', args: { clipId: slot, sync: 'beat' } }] },
      set_clip_stabilise: { kind: 'stabilise', steps: [{ op: 'set_clip_stabilise', args: { clipId: slot, stabilise: { strength: 40 } } }] },
    };
    const covered = new Set(Object.values(one).flatMap((p) => p.steps.map((s) => s.op)));
    expect(LESSON_STEP_OPS.filter((o) => !covered.has(o))).toEqual([]);
    for (const [name, p] of Object.entries(one)) {
      const target = p.title ? tw.TB : tw.B.clipId;
      const args = { sourceClipId: p.title ? tw.TA : tw.A.clipId, targets: [target], parts: [{ key: 'p', kind: p.kind, steps: p.steps }] };
      const r = applyTransaction(l.doc, [{ op: 'apply_lesson', args }], { idSeed: 'one_', actor: OWNER });
      const o = r.results[0]!.output as { applied: unknown[]; skipped: unknown[] };
      expect([name, o.skipped]).toEqual([name, []]);
      const changed = diffEntities(l.doc, r.doc).map((c) => c.id);
      const mine = ownIds(l.doc, target);
      expect([name, changed.length > 0, changed.filter((id) => !mine.has(id))]).toEqual([name, true, []]);
    }
  });
  it('a refused pair is put back exactly: the target and its partners equal what they were, the other pairs applied', () => {
    const tw = twins({ num: 30, den: 1 });
    const slot = { $slot: 'clip' };
    // the sound part is refused on the second step (keepPitch already false: invalid_args) after its first step changed the gain
    const args = { sourceClipId: tw.A.clipId, targets: [tw.B.clipId], parts: [
      { key: 'transform', kind: 'transform' as const, steps: [{ op: 'set_clip_transform', args: { clipId: slot, transform: { x: 0.2 } } }] },
      { key: 'gain', kind: 'gain' as const, steps: [{ op: 'set_clip_gain', args: { clipId: { $slot: 'sound' }, gain: 0.2 } }, { op: 'set_clip_gain', args: { clipId: slot, gain: 9 } }] },
    ] };
    const r = applyTransaction(tw.l.doc, [{ op: 'apply_lesson', args }], { idSeed: 'rb_', actor: OWNER });
    const o = r.results[0]!.output as { skipped: { part: string; code: string }[] };
    expect(o.skipped.map((s) => [s.part, s.code])).toEqual([['gain', 'invalid_args']]);
    expect(canonical(findClip(r.doc, tw.B.audioClipId)!.clip)).toBe(canonical(findClip(tw.l.doc, tw.B.audioClipId)!.clip));
    expect((findClip(r.doc, tw.B.clipId)!.clip.transform.x)).toBe(0.2);
  });
});
