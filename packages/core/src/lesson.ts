/**
 * «למדו אותי פעם אחת» — the bodies (wave 8 teach; lessonContract.ts is the contract, its header states the rules this file follows).
 * BUILDER W1: deriveLesson (the window, C1, C2, C11, C14; the folds, C4, C9; the effect and font rules, C5–C7) and the apply routine
 * with its plan (bindings, the fixed part order through pairRun.ts inFixedOrder, the per-pair rollback through pairRun.ts
 * saveTarget / restoreTarget, the effect upsert of C9, rounding once per step, ADR-0003).
 *
 * DERIVE, in short (pure; the server hands the rows newest first):
 * - P = the clip and its linked partners in the current document; slot 'clip' for the clip, 'sound' for a partner on a sound track.
 *   A partner on another kind of track has no slot: an edit of it is `other_clip`.
 * - A row is LIVE when nothing undid it, or its undo was itself undone by a live redo (followed over undoneBy). Only live rows of kind
 *   'edit' count; undo and redo rows are never learned (a redo makes its original row live again, and that row is learned).
 * - Walking newest first, a live edit row that touches P (a change of a P id, or an op whose clipId is a P id) STOPS the window when
 *   it made the clip (`created`), was an accepted proposal (request id `prp_…`, `proposal`), restored entities (`restored`), pasted
 *   attributes (`pasted`), applied a lesson (`lesson`) or ran an internal op (`template`) — whoever its actor; nothing at or before a
 *   stop is learned. Rows of other actors are otherwise passed over. At most LESSON_LIMITS.windowRows of the owner's rows are read
 *   (`cap`); rows that run out stop it at `history_start` (the server's route says `scan_limit` instead when it cut its scan).
 *   A row that made the clip AND is one of the kinds above says that kind (a template run says `template`, not `created`).
 * - Calls are then folded oldest first, per part, as the header's fold rules say. Inside a part a `replay` call (a motion preset, a
 *   title preset) closes the folds opened before it, so a later edit of the same kind is folded after it, as it was made.
 * - Effects: one part `effect-<n>` per effect made in the window by add_effect, folded to its final state from the ops' own outputs
 *   (full parameters); an edit of an effect the window did not make is `made_before`, except params of the colour grade a look of the
 *   window made, which fold into the look. Sound effects: one part `soundfx` (a preset, then one upserted add per sound-effect life).
 * - Every value is carried by its LEARN kind (slot → $slot, length → $dur, frame count → $frames, trim → $edge with by from the op's
 *   own before state, C11); words, positions, measurements, project file ids and non-catalogue fonts never enter a step.
 * - Caps (C14): 16 steps per part (the newest kept), 16 parts and 64 steps (the first in the part order kept); the rest `cap`.
 *
 * APPLY: targets in timeline order; parts in LESSON_PART_ORDER (inFixedOrder), the lesson's order inside one kind; each (target,
 * part) is saved with saveTarget, its steps resolved for that target (slot, edge, lengths and frames rounded ONCE to the project rate,
 * a `rounded` row when the time is not whole), $ref through resolveBindings with one bound map per pair, run through the registry;
 * an OpError (or no sound for a sound step) puts the pair back with restoreTarget and lists it skipped with the op's own code.
 * Effect upsert (C9): the first life of a type replaces the target's one effect of that type when the target had exactly one before
 * the lesson, else it is added; a sound effect replaces the same type on each sound clip it reaches (add_audio_effect refuses a second).
 */
import * as T from '@pulseframe/time';
import type { Clip, MediaClip, ProjectDocument, Track } from './schema.ts';
import { findClip, getOp, makeIdSource, OpError, partnersOf, applyTransaction, type OpContext, type OpResult } from './ops.ts';
import { cloneDocument } from './clone.ts';
import { findFont } from './fonts.ts';
import { restoreEntities, type EntityState } from './entities.ts';
import { resolveBindings } from './templateOps.ts';
import { inFixedOrder, restoreTarget, runRegisteredOp, saveTarget } from './pairRun.ts';
import { validateLessonArgs } from './lessonValidate.ts';
import {
  isFrameParam, learnRow, LESSON_LIMITS, LESSON_METHOD, LESSON_PART_ORDER, lessonRefusal, SOUND_PART_KINDS, stringParamClass,
  type ApplyLessonArgs, type ApplyLessonOutput, type ArgClass, type DerivedLesson, type DerivedPart, type LearnYes, type LessonPart,
  type LessonPartKind, type LessonPlan, type LessonRounded, type LessonSkipCode, type LessonStep, type LessonTxRow, type NotLearnedReason,
  type NotLearnedRow, type WindowStop,
} from './lessonContract.ts';

/** True once W1 has built derive and apply (lessonOps.ts, the fuzz row and the web gate read it). */
export const LESSON_OPS_BUILT: boolean = true;

type Obj = Record<string, unknown>;
type Slot = 'clip' | 'sound';
type Detail = Record<string, string | number | boolean | null>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
const DROP = Symbol('drop');
const clipEnd = (c: Clip) => T.add(c.start, c.duration);
const secs = (t: T.RationalTime) => T.toSeconds(t).toFixed(3);

// ================================================================== derive

/** One op call of a window row. */
interface Call { tx: string; op: string; args: Obj; output: Obj | undefined; row: LessonTxRow; index: number }
interface Source { transactionId: string; op: string }
/** One fold unit (or one replayed call) inside a part; `emit` gives its steps, null when it carries nothing. */
interface Emitted { steps: LessonStep[]; dropped: NotLearnedReason[]; detail: Detail; /** reasons that belong to one call only */ extra?: [Source, NotLearnedReason][] }
interface Entry { from: Source[]; emit(): Emitted | null }
interface PartB { key: string; kind: LessonPartKind; entries: Entry[]; open: Map<string, Entry>; sound: boolean; cancelled?: boolean }

/** Whether a row is live: not undone, or undone by an undo that a live redo undid in turn. */
function liveness(rows: readonly LessonTxRow[]): (r: LessonTxRow) => boolean {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const memo = new Map<string, boolean>();
  const alive = (r: LessonTxRow, depth = 0): boolean => {
    if (!r.undoneBy) return true;
    if (memo.has(r.id)) return memo.get(r.id)!;
    const by = byId.get(r.undoneBy);
    // the row that undid it is newer, so it is among the rows read; when it is not, the row counts as undone (never learned)
    const v = by && depth < 400 ? !alive(by, depth + 1) : false;
    memo.set(r.id, v);
    return v;
  };
  return (r) => alive(r);
}

const clipOf = (s: unknown): Clip | null => (isObj(s) && s.kind === 'clip' && isObj(s.clip) ? (s.clip as unknown as Clip) : null);

/**
 * The lesson of one clip from the owner's own rows (pure; Node only, the server reads the rows).
 * `rows`: newest first, at most LESSON_LIMITS.scanRows, already pre-filtered by the server on the ops column (C-cost); `owner` is the
 * owner's actor (rows of any other actor are never learned). The window, folds and reasons are lessonContract.ts's header.
 */
export function deriveLesson(doc: ProjectDocument, rows: readonly LessonTxRow[], clipId: string, owner = 'user:local'): DerivedLesson {
  const found = findClip(doc, clipId);
  if (!found) throw new OpError('not_found', `clip ${clipId} not found`, { clipId }, 'get_timeline lists the clips.');
  const rate = doc.settings.frameRate;
  // P: the clip and its partners; the slot each one has in a step
  const slots = new Map<string, Slot | null>([[clipId, 'clip']]);
  for (const p of partnersOf(doc, found.clip)) slots.set(p.clip.id, p.track.kind === 'audio' ? 'sound' : null);
  const sorted = [...rows].sort((a, b) => b.revision - a.revision);
  const alive = liveness(sorted);

  // ---- the window (newest first)
  const touches = (r: LessonTxRow) => r.changes.some((c) => slots.has(c.id)) || r.ops.some((o) => typeof o.args?.clipId === 'string' && slots.has(o.args.clipId));
  const window: LessonTxRow[] = [];
  let stop: WindowStop | null = null;
  for (const r of sorted) {
    if (r.kind !== 'edit' || !touches(r) || !alive(r)) continue;
    // the row's own kind first: a clip made by a template run, an accepted proposal or a restore says which; `created` otherwise
    const s: WindowStop | null =
      r.requestId?.startsWith('prp_') ? 'proposal'
      : r.ops.some((o) => o.op === 'restore_entities') ? 'restored'
      : r.ops.some((o) => o.op === 'paste_attributes') ? 'pasted'
      : r.ops.some((o) => o.op === 'apply_lesson') ? 'lesson'
      : r.ops.some((o) => getOp(o.op)?.internal) ? 'template'
      : r.changes.some((c) => c.id === clipId && c.before == null) ? 'created'
      : null;
    if (s) { stop = s; break; }
    if (r.actor !== owner) continue;
    window.push(r);
    if (window.length >= LESSON_LIMITS.windowRows) { stop = 'cap'; break; }
  }
  // the rows given ran out: core cannot know whether the server cut its scan (lessons/routes.ts turns this into `scan_limit` when it did)
  if (!stop) stop = 'history_start';

  // ---- the folds (oldest first)
  const notLearned: NotLearnedRow[] = [];
  const nl = (s: Source, reason: NotLearnedReason) => { if (!notLearned.some((n) => n.transactionId === s.transactionId && n.op === s.op && n.reason === reason)) notLearned.push({ ...s, reason }); };
  const parts = new Map<string, PartB>();
  const partOf = (key: string, kind: LessonPartKind): PartB => {
    let p = parts.get(key);
    if (!p) { p = { key, kind, entries: [], open: new Map(), sound: SOUND_PART_KINDS.includes(kind) }; parts.set(key, p); }
    return p;
  };
  /** The open fold unit `unit` of a part, or a new one made by `make`. */
  const unitOf = <E extends Entry>(p: PartB, unit: string, make: () => E): E => {
    let e = p.open.get(unit) as E | undefined;
    if (!e) { e = make(); p.entries.push(e); p.open.set(unit, e); }
    return e;
  };
  const replay = (p: PartB, e: Entry) => { p.open.clear(); p.entries.push(e); };
  const fxLives = new Map<string, FxLife>(); // effect id → its life (effects made in the window)
  const afxLives = new Map<string, AfxLife>();
  const gradeIds = new Map<string, GradeUnit>(); // colour-grade effect ids made by a look of the window
  let effectN = 0;
  const cx: CarryCtx = { rate };

  for (const r of window.reverse()) {
    for (let i = 0; i < r.ops.length; i++) {
      const call: Call = { tx: r.id, op: r.ops[i]!.op, args: isObj(r.ops[i]!.args) ? r.ops[i]!.args : {}, output: r.results[i]?.output, row: r, index: i };
      const src: Source = { transactionId: r.id, op: call.op };
      const row = learnRow(call.op);
      const named = typeof call.args.clipId === 'string' ? call.args.clipId : null;
      if (named !== null && !slots.has(named)) { nl(src, 'other_clip'); continue; }
      if (!row) { nl(src, 'internal'); continue; }
      if (row.learn === 'no') { nl(src, row.why); continue; }
      const slot = named === null ? null : slots.get(named)!;
      if (slot === null) { nl(src, 'other_clip'); continue; }
      learnCall(call, src, slot, row);
    }
  }

  function learnCall(c: Call, src: Source, slot: Slot, row: LearnYes) {
    const a = c.args;
    switch (c.op) {
      case 'trim_clip': {
        const edge = a.edge === 'end' ? 'end' : 'start';
        const before = edgeBefore(doc, c, a.clipId as string, edge);
        if (!before || !T.isRationalTime(a.to)) { nl(src, 'empty'); return; }
        const p = partOf(`trim-${edge}`, 'trim');
        const u = unitOf(p, `${slot}:${edge}:${a.includeLinked === false ? 0 : 1}`, () => new TrimUnit(slot, edge, a.includeLinked === false ? false : undefined, rate));
        u.add(T.sub(a.to as T.RationalTime, before), src);
        return;
      }
      case 'set_clip_speed': case 'set_clip_reverse': case 'set_clip_pitch': case 'set_clip_gain': case 'set_clip_blend':
      case 'set_transition': case 'set_clip_stabilise': {
        const key = { set_clip_speed: 'speed', set_clip_reverse: 'reverse', set_clip_pitch: 'pitch', set_clip_gain: 'gain', set_clip_blend: 'blend', set_transition: 'transition', set_clip_stabilise: 'stabilise' }[c.op]!;
        const p = partOf(key, row.part);
        unitOf(p, `${c.op}:${slot}`, () => new LastUnit(c.op, row, slot, cx)).set(a, src);
        // a removed transition takes its options with it: the options set before the removal are not repeated
        if (c.op === 'set_transition' && a.type === null) for (const e of p.entries) if (e instanceof KeysUnit && !e.cancelled) { e.cancel(nl); p.open.delete(`set_transition_options:${slot}`); }
        return;
      }
      case 'set_clip_transform': case 'set_transition_options': case 'set_clip_fades': case 'update_text': {
        const key = { set_clip_transform: 'transform', set_transition_options: 'transition', set_clip_fades: 'fades', update_text: 'title' }[c.op]!;
        const p = partOf(key, row.part);
        unitOf(p, `${c.op}:${slot}`, () => new KeysUnit(c.op, row, slot, cx)).add(a, src);
        return;
      }
      case 'set_text_animation': {
        unitOf(partOf('title', 'title'), `${c.op}:${slot}`, () => new AnimationUnit(row, slot, cx)).add(a.animation, src);
        return;
      }
      case 'animate_clip': {
        // the two sides fold; a side set again starts a new step (an entrance replaces the previous entrance on the properties THAT
        // one used, so a chain of entrances is not the same as its last one: the twin test showed it)
        const p = partOf('motion', 'motion');
        const open = p.open.get(`${c.op}:${slot}`) as SidesUnit | undefined;
        if (open?.clashes(a)) p.open.delete(`${c.op}:${slot}`);
        unitOf(p, `${c.op}:${slot}`, () => new SidesUnit(row, slot, cx)).add(a, src);
        return;
      }
      case 'apply_motion_preset': case 'apply_text_preset': {
        const p = partOf(c.op === 'apply_text_preset' ? 'title' : 'motion', row.part);
        const u = new LastUnit(c.op, row, slot, cx);
        u.set(a, src);
        replay(p, u);
        return;
      }
      case 'apply_look': case 'set_colour_grade': {
        const u = unitOf(partOf('look', 'look'), `grade:${slot}`, () => new GradeUnit(slot));
        u.add(c.op, a, src);
        const id = c.output?.effectId;
        if (typeof id === 'string') gradeIds.set(id, u);
        return;
      }
      case 'add_effect': {
        const id = c.output?.effectId;
        const params = isObj(c.output?.params) ? c.output!.params as Obj : isObj(a.params) ? a.params : {};
        const key = `effect-${++effectN}`;
        const p = partOf(key, 'effect');
        const life = new FxLife(String(a.type), params, slot, rate, isObj(a.params) ? Object.keys(a.params) : []);
        life.from.push(src);
        p.entries.push(life);
        if (typeof id === 'string') { fxLives.set(id, life); life.part = p; }
        return;
      }
      case 'update_effect': case 'set_effect_modulator': case 'remove_effect': {
        const id = String(a.effectId);
        const life = fxLives.get(id);
        if (!life) {
          const g = gradeIds.get(id);
          // the colour grade a look of the window made: its values fold into the look (the Look panel edits them with update_effect)
          if (g && c.op === 'update_effect' && a.enabled !== false && isObj(a.params)) { g.add('set_colour_grade', { params: a.params, mode: 'merge' }, src); return; }
          nl(src, 'made_before');
          return;
        }
        life.from.push(src);
        if (c.op === 'remove_effect') { life.cancelled = true; for (const s of life.from) nl(s, 'cancelled'); if (life.part) life.part.cancelled = true; fxLives.delete(id); return; }
        if (c.op === 'update_effect') {
          if (isObj(c.output?.params)) life.params = c.output!.params as Obj;
          else if (isObj(a.params)) life.params = { ...life.params, ...a.params };
          if (isObj(a.params)) for (const k of Object.keys(a.params)) life.given.add(k);
          if (typeof a.enabled === 'boolean') life.enabled = a.enabled;
          return;
        }
        life.modulate.set(String(a.param), isObj(a.modulator) ? a.modulator : null);
        return;
      }
      case 'add_audio_effect': {
        const made = Array.isArray(c.output?.effects) ? (c.output!.effects as Obj[]) : [];
        const params = isObj(made[0]?.params) ? made[0]!.params as Obj : isObj(a.params) ? a.params : {};
        const p = partOf('soundfx', 'soundFx');
        const life = new AfxLife(String(a.type), params, slot, typeof a.enabled === 'boolean' ? a.enabled : true, a.includeLinked === false ? false : undefined, isObj(a.params) ? Object.keys(a.params) : []);
        life.from.push(src);
        p.entries.push(life);
        for (const m of made) if (typeof m.effectId === 'string') afxLives.set(m.effectId, life);
        return;
      }
      case 'update_audio_effect': case 'remove_audio_effect': {
        const life = afxLives.get(String(a.effectId));
        if (!life || life.cancelled) { nl(src, 'made_before'); return; }
        life.from.push(src);
        if (c.op === 'remove_audio_effect') { life.cancelled = true; for (const s of life.from) nl(s, 'cancelled'); return; }
        const made = Array.isArray(c.output?.effects) ? (c.output!.effects as Obj[]) : [];
        if (isObj(made[0]?.params)) life.params = made[0]!.params as Obj;
        else if (isObj(a.params)) life.params = { ...life.params, ...a.params };
        if (isObj(a.params)) for (const k of Object.keys(a.params)) life.given.add(k);
        if (typeof a.enabled === 'boolean') life.enabled = a.enabled;
        return;
      }
      case 'apply_audio_preset': {
        const p = partOf('soundfx', 'soundFx');
        // the preset replaces the whole list: the sound-effect lives and the preset before it in the window are replaced
        for (const e of p.entries) {
          if (e instanceof AfxLife && !e.cancelled) { e.cancelled = true; for (const s of e.from) nl(s, 'cancelled'); }
        }
        p.entries = p.entries.filter((e) => !(e instanceof AfxLife) && !(e instanceof LastUnit));
        p.open.clear();
        const u = new LastUnit(c.op, row, slot, cx);
        u.set(a, src);
        p.entries.unshift(u);
        return;
      }
      default:
        nl(src, 'empty'); // a learnable op this routine does not know: never silently learned
    }
  }

  // ---- parts out
  const PART_KEY_ORDER = ['speed', 'reverse', 'pitch', 'trim-start', 'trim-end', 'transform', 'motion', 'look', 'blend', 'title', 'gain', 'fades', 'soundfx', 'transition', 'stabilise'];
  const keyRank = (k: string) => (k.startsWith('effect-') ? 100 + Number(k.slice(7)) : PART_KEY_ORDER.indexOf(k) + (k === 'blend' ? 1000 : 0));
  const built: (DerivedPart & { calls: Source[] })[] = [];
  for (const p of parts.values()) {
    const steps: (LessonStep & { fromTx: string[]; calls: Source[] })[] = [];
    let detail: Detail = {};
    let sound = p.sound;
    for (const e of p.entries) {
      if ((e as { cancelled?: boolean }).cancelled) continue;
      const out = e.emit();
      if (!out) continue;
      for (const d of out.dropped) for (const s of e.from) nl(s, d);
      for (const [s, d] of out.extra ?? []) nl(s, d);
      if (!out.steps.length) continue;
      const fromTx = [...new Set(e.from.map((s) => s.transactionId))];
      for (const st of out.steps) { steps.push({ ...st, fromTx, calls: e.from }); if (isObj(st.args.clipId) && st.args.clipId.$slot === 'sound') sound = true; }
      if (!Object.keys(detail).length) detail = out.detail;
    }
    if (!steps.length) continue;
    let kept = steps;
    if (steps.length > LESSON_LIMITS.stepsPerPart) {
      kept = steps.slice(steps.length - LESSON_LIMITS.stepsPerPart);
      for (const st of steps.slice(0, steps.length - LESSON_LIMITS.stepsPerPart)) for (const s of st.calls) if (!kept.some((k) => k.calls.includes(s))) nl(s, 'cap');
    }
    built.push({ key: p.key, kind: p.kind, steps: kept.map(({ calls: _c, ...st }) => st), detail, sound, calls: kept.flatMap((s) => s.calls) });
  }
  const ordered = inFixedOrder(LESSON_PART_ORDER, built.map((b) => b.kind)).flatMap((k) => built.filter((b) => b.kind === k).sort((x, y) => keyRank(x.key) - keyRank(y.key)));
  const out: DerivedPart[] = [];
  let steps = 0;
  for (const b of ordered) {
    if (out.length >= LESSON_LIMITS.parts || steps + b.steps.length > LESSON_LIMITS.steps) { for (const s of b.calls) nl(s, 'cap'); continue; }
    steps += b.steps.length;
    const { calls: _c, ...part } = b;
    out.push(part);
  }
  return {
    clipId, revision: sorted[0]?.revision ?? 0, parts: out, notLearned,
    window: { stop, learningRows: window.length, scannedRows: rows.length },
    method: LESSON_METHOD,
  };
}

/**
 * The trimmed edge of `clipId` just before the op `c` ran (C11): from the row's own before state when it is the row's first op,
 * else by replaying the row's earlier ops on a copy put back to the row's before state; when that replay is not possible (later
 * edits in the way), from the `to` of the row's latest earlier trim of that edge, else the before state.
 */
function edgeBefore(doc: ProjectDocument, c: Call, clipId: string, edge: 'start' | 'end'): T.RationalTime | null {
  const at = (clip: Clip | null | undefined) => (clip ? (edge === 'start' ? clip.start : clipEnd(clip)) : null);
  const fromChanges = () => at(clipOf(c.row.changes.find((x) => x.id === clipId)?.before));
  if (c.index === 0) return fromChanges();
  try {
    const copy = cloneDocument(doc);
    restoreEntities(copy, c.row.changes.map((x) => ({ id: x.id, state: (x.before ?? null) as EntityState | null })));
    const r = applyTransaction(copy, c.row.ops.slice(0, c.index), { idSeed: 'lsnreplay_', actor: c.row.actor, allowInternal: true });
    const e = at(findClip(r.doc, clipId)?.clip);
    if (e) return e;
  } catch { /* the fallback below */ }
  for (let j = c.index - 1; j >= 0; j--) {
    const o = c.row.ops[j]!;
    if (o.op === 'trim_clip' && o.args.edge === edge && T.isRationalTime(o.args.to) && (o.args.clipId === clipId)) return o.args.to as T.RationalTime;
  }
  return fromChanges();
}

// ---------------------------------------------------------------- carrying values by their LEARN kind
interface CarryCtx { rate: T.Rate }
/** A value carried into a step by its kind, or DROP; `dropped` collects the reasons the owner is shown. */
function carry(cls: ArgClass, x: unknown, cx: CarryCtx, dropped: NotLearnedReason[]): unknown {
  if (typeof cls === 'object') {
    if (x === null) return null;
    if (!isObj(x)) return structuredClone(x);
    const o: Obj = {};
    for (const [k, v] of Object.entries(x)) {
      if (!Object.hasOwn(cls.sub, k) || v === undefined) continue;
      const w = carry(cls.sub[k]!, v, cx, dropped);
      if (w !== DROP) o[k] = w;
    }
    return cls.kind === 'merge' && !Object.keys(o).length ? DROP : o;
  }
  switch (cls) {
    case 'value': return structuredClone(x);
    case 'duration': return T.isRationalTime(x) ? { $dur: T.normalize(x) } : DROP;
    case 'frames': return typeof x === 'number' && Number.isInteger(x) ? { $frames: x, rate: { ...cx.rate } } : DROP;
    case 'font': if (typeof x === 'string' && !findFont(x)) { dropped.push('font_not_in_catalogue'); return DROP; } return structuredClone(x);
    case 'words': dropped.push('words'); return DROP;
    default: return DROP; // position, measured; slot, edgeTime, ownRef and effectParams are written by their units
  }
}
/** A step's arguments carried from an op call: the slot, then every other key by its kind. */
function carryArgs(row: LearnYes, a: Obj, slot: Slot, cx: CarryCtx, dropped: NotLearnedReason[]): Obj {
  const out: Obj = { clipId: { $slot: slot } };
  for (const [k, v] of Object.entries(a)) {
    if (k === 'clipId' || v === undefined || !Object.hasOwn(row.args, k)) continue;
    const w = carry(row.args[k]!, v, cx, dropped);
    if (w !== DROP) out[k] = w;
  }
  return out;
}
const onlySlot = (a: Obj) => Object.keys(a).every((k) => k === 'clipId');
/** The steps of a unit, or the `empty` / `words` row when nothing but the slot is left. */
const stepOrEmpty = (op: string, args: Obj, dropped: NotLearnedReason[], detail: Detail) =>
  onlySlot(args) ? { steps: [], dropped: dropped.length ? dropped : (['empty'] as NotLearnedReason[]), detail } : { steps: [{ op, args }], dropped, detail };
const flat = (o: Obj, into: Detail = {}): Detail => {
  for (const [k, v] of Object.entries(o)) if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) into[k] = v as string | number | boolean | null;
  return into;
};

class TrimUnit implements Entry {
  from: Source[] = [];
  by: T.RationalTime = T.ZERO;
  constructor(readonly slot: Slot, readonly edge: 'start' | 'end', readonly includeLinked: false | undefined, readonly rate: T.Rate) {}
  add(d: T.RationalTime, s: Source) { this.by = T.add(this.by, d); this.from.push(s); }
  emit() {
    const by = T.normalize(this.by);
    const detail: Detail = { edge: this.edge, frames: T.nearestFrameIndex(by, this.rate), seconds: secs(by) };
    if (T.isZero(by)) return { steps: [], dropped: ['empty' as NotLearnedReason], detail };
    return { steps: [{ op: 'trim_clip', args: { clipId: { $slot: this.slot }, edge: this.edge, to: { $edge: this.edge, by }, ...(this.includeLinked === false ? { includeLinked: false } : {}) } }], dropped: [] as NotLearnedReason[], detail };
  }
}
/** `last`: only the last call counts (and a replayed call is one of these on its own). */
class LastUnit implements Entry {
  from: Source[] = [];
  args: Obj = {};
  constructor(readonly op: string, readonly row: LearnYes, readonly slot: Slot, readonly cx: CarryCtx) {}
  set(a: Obj, s: Source) { this.args = a; this.from.push(s); }
  emit() {
    const dropped: NotLearnedReason[] = [];
    const args = carryArgs(this.row, this.args, this.slot, this.cx, dropped);
    const detail = flat(this.args);
    delete detail.clipId;
    if (this.op === 'set_clip_stabilise') { const st = this.args.stabilise; Object.assign(detail, isObj(st) ? flat({ strength: st.strength ?? null, maxCrop: st.maxCrop ?? null }) : { off: true }); }
    if (isObj(args.frames)) detail.frames = this.args.frames as number;
    return stepOrEmpty(this.op, args, dropped, detail);
  }
}
/** `keys`: calls folded key by key, later keys winning (the merged object of update_text / set_clip_transform, or the top level). */
class KeysUnit implements Entry {
  from: Source[] = [];
  merged: Obj = {};
  cancelled = false;
  wordsFrom: Source[] = [];
  /** the call that set the font family the fold ends with (a font left out is listed for that call only) */
  fontFrom: Source | null = null;
  readonly inner: string | null;
  constructor(readonly op: string, readonly row: LearnYes, readonly slot: Slot, readonly cx: CarryCtx) {
    this.inner = op === 'set_clip_transform' ? 'transform' : op === 'update_text' ? 'style' : null;
  }
  add(a: Obj, s: Source) {
    this.from.push(s);
    if (this.inner === null) { for (const [k, v] of Object.entries(a)) if (k !== 'clipId' && v !== undefined) this.merged[k] = v; return; }
    if (this.op === 'update_text' && a.text !== undefined) this.wordsFrom.push(s); // words: never carried, listed for this call
    const o = a[this.inner];
    if (isObj(o)) { this.merged[this.inner] = { ...(isObj(this.merged[this.inner]) ? this.merged[this.inner] as Obj : {}), ...o }; if (o.fontFamily !== undefined) this.fontFrom = s; }
  }
  cancel(nl: (s: Source, r: NotLearnedReason) => void) { this.cancelled = true; for (const s of this.from) nl(s, 'cancelled'); }
  emit() {
    const dropped: NotLearnedReason[] = [];
    const args = carryArgs(this.row, this.merged, this.slot, this.cx, dropped);
    const detail: Detail = {};
    if (this.op === 'set_clip_fades') for (const k of ['fadeIn', 'fadeOut']) { const v = this.merged[k]; if (T.isRationalTime(v)) detail[k] = secs(v); }
    else flat(this.inner ? (isObj(args[this.inner]) ? args[this.inner] as Obj : {}) : this.merged, detail);
    delete detail.clipId;
    const extra = this.wordsFrom.map((s): [Source, NotLearnedReason] => [s, 'words']);
    const font = dropped.includes('font_not_in_catalogue');
    if (font && this.fontFrom) extra.push([this.fontFrom, 'font_not_in_catalogue']);
    const rest = dropped.filter((d) => d !== 'font_not_in_catalogue');
    const r = stepOrEmpty(this.op, args, rest, detail);
    // a unit left with nothing for the reasons already listed per call: no `empty` row besides them
    if (!r.steps.length && extra.length && !rest.length) return { steps: [], dropped: [], detail, extra };
    return { ...r, extra };
  }
}
/** set_text_animation: partial animations merged; a null (removal) resets the fold and is kept as a step before the rest. */
class AnimationUnit implements Entry {
  from: Source[] = [];
  reset = false;
  merged: Obj | null = null;
  constructor(readonly row: LearnYes, readonly slot: Slot, readonly cx: CarryCtx) {}
  add(x: unknown, s: Source) {
    this.from.push(s);
    if (x === null) { this.reset = true; this.merged = null; return; }
    if (isObj(x)) this.merged = { ...(this.merged ?? {}), ...x };
  }
  emit() {
    const dropped: NotLearnedReason[] = [];
    const steps: LessonStep[] = [];
    if (this.reset) steps.push({ op: 'set_text_animation', args: { clipId: { $slot: this.slot }, animation: null } });
    if (this.merged) {
      const w = carry(this.row.args.animation!, this.merged, this.cx, dropped);
      if (w !== DROP) steps.push({ op: 'set_text_animation', args: { clipId: { $slot: this.slot }, animation: w } });
    }
    return { steps, dropped: steps.length ? dropped : ['empty' as NotLearnedReason], detail: this.merged ? flat(this.merged) : { animation: null } };
  }
}
/** animate_clip: an entrance and an exit fold into one step (a side's frames belong to the call that set it); a side set twice is a new step. */
class SidesUnit implements Entry {
  from: Source[] = [];
  sides: Obj = {};
  constructor(readonly row: LearnYes, readonly slot: Slot, readonly cx: CarryCtx) {}
  /** The call sets a side this fold already holds. */
  clashes(a: Obj) { return (['in', 'out'] as const).some((side) => typeof a[side] === 'string' && a[side] !== 'none' && this.sides[side] !== undefined); }
  add(a: Obj, s: Source) {
    this.from.push(s);
    for (const side of ['in', 'out'] as const) {
      const name = a[side];
      if (typeof name !== 'string' || name === 'none') continue;
      const fk = side === 'in' ? 'inFrames' : 'outFrames';
      this.sides[side] = name;
      if (a[fk] !== undefined) this.sides[fk] = a[fk]; else delete this.sides[fk];
    }
  }
  emit() {
    const dropped: NotLearnedReason[] = [];
    return stepOrEmpty('animate_clip', carryArgs(this.row, this.sides, this.slot, this.cx, dropped), dropped, flat(this.sides));
  }
}
/** The colour grade: a look or a replace resets the fold, merges fold key by key (C4). */
class GradeUnit implements Entry {
  from: Source[] = [];
  look: string | null = null;
  base: Obj | null = null; // the params of a replace
  merge: Obj = {};
  dropKeyframes = false;
  constructor(readonly slot: Slot) {}
  add(op: string, a: Obj, s: Source) {
    this.from.push(s);
    if (a.dropKeyframes === true) this.dropKeyframes = true;
    const params = isObj(a.params) ? Object.fromEntries(Object.entries(a.params).filter(([k, v]) => GRADE_KEYS.includes(k) && typeof v === 'number')) : {};
    if (op === 'apply_look') { this.look = String(a.lookId); this.base = null; this.merge = {}; return; }
    if (a.mode === 'merge') { this.merge = { ...this.merge, ...params }; return; }
    this.look = null; this.base = params; this.merge = {};
  }
  emit() {
    const clipId = { $slot: this.slot };
    const drop = this.dropKeyframes ? { dropKeyframes: true } : {};
    const steps: LessonStep[] = [];
    if (this.look !== null) {
      steps.push({ op: 'apply_look', args: { clipId, lookId: this.look } });
      if (Object.keys(this.merge).length) steps.push({ op: 'set_colour_grade', args: { clipId, params: { ...this.merge }, mode: 'merge', ...drop } });
    } else if (this.base !== null) steps.push({ op: 'set_colour_grade', args: { clipId, params: { ...this.base, ...this.merge }, mode: 'replace', ...drop } });
    else if (Object.keys(this.merge).length) steps.push({ op: 'set_colour_grade', args: { clipId, params: { ...this.merge }, mode: 'merge', ...drop } });
    const detail: Detail = { lookId: this.look, ...(this.base ? flat(this.base) : {}), ...flat(this.merge) };
    return { steps, dropped: steps.length ? [] : ['empty' as NotLearnedReason], detail };
  }
}
const GRADE_KEYS = ['exposure', 'temperature', 'tint', 'contrast', 'saturation', 'shadows', 'highlights', 'fade'];

/** An effect's params by the catalogue's classes (C5, C6): frame counts → $frames; words dropped; an asset or a measurement → null. */
function carryParams(catalogue: 'effect' | 'audio', type: string, params: Obj, given: ReadonlySet<string>, rate: T.Rate, dropped: NotLearnedReason[]): Obj | null {
  const out: Obj = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    if (catalogue === 'effect' && isFrameParam(type, k)) { if (typeof v === 'number') out[k] = { $frames: Math.round(v), rate: { ...rate } }; continue; }
    const sc = stringParamClass(catalogue, type, k);
    if (sc === 'asset') { dropped.push('param_asset'); return null; }
    if (sc === 'measured') { dropped.push('param_measured'); return null; }
    if (sc === 'words') { if (given.has(k)) dropped.push('param_words'); continue; }
    out[k] = structuredClone(v);
  }
  return out;
}
class FxLife implements Entry {
  from: Source[] = [];
  enabled = true;
  cancelled = false;
  modulate = new Map<string, Obj | null>();
  given: Set<string>;
  part?: PartB;
  constructor(readonly type: string, public params: Obj, readonly slot: Slot, readonly rate: T.Rate, given: string[]) { this.given = new Set(given); }
  emit() {
    const dropped: NotLearnedReason[] = [];
    const params = carryParams('effect', this.type, this.params, this.given, this.rate, dropped);
    const detail: Detail = { type: this.type, enabled: this.enabled };
    if (params === null) return { steps: [], dropped, detail };
    const clipId = { $slot: this.slot };
    const ref = { $ref: 'fx', out: 'effectId' };
    const steps: LessonStep[] = [{ op: 'add_effect', args: { clipId, type: this.type, params }, bind: 'fx' }];
    if (!this.enabled) steps.push({ op: 'update_effect', args: { clipId, effectId: ref, enabled: false } });
    for (const [param, m] of this.modulate) if (m) steps.push({ op: 'set_effect_modulator', args: { clipId, effectId: ref, param, modulator: Object.fromEntries(Object.entries(m).filter(([k]) => ['every', 'depth', 'decay'].includes(k))) } });
    return { steps, dropped, detail };
  }
}
class AfxLife implements Entry {
  from: Source[] = [];
  cancelled = false;
  given: Set<string>;
  constructor(readonly type: string, public params: Obj, readonly slot: Slot, public enabled: boolean, readonly includeLinked: false | undefined, given: string[]) { this.given = new Set(given); }
  emit() {
    const dropped: NotLearnedReason[] = [];
    const params = carryParams('audio', this.type, this.params, this.given, { num: 1, den: 1 }, dropped);
    const detail: Detail = { type: this.type, enabled: this.enabled };
    if (params === null) return { steps: [], dropped, detail };
    return { steps: [{ op: 'add_audio_effect', args: { clipId: { $slot: this.slot }, type: this.type, params, ...(this.enabled ? {} : { enabled: false }), ...(this.includeLinked === false ? { includeLinked: false } : {}) } }], dropped, detail };
  }
}

// ================================================================== apply

/** A pair left out without an op refusal: the target has no sound for a sound step. */
class PairSkip extends Error { constructor(readonly code: LessonSkipCode, message: string) { super(message); } }
const NO_SOUND = 'this clip has no linked sound, so the sound steps were skipped';

/** The target's sound clip: itself on a sound track, else its single linked partner on a sound track. */
function soundOf(d: ProjectDocument, id: string): string | null {
  const f = findClip(d, id)!;
  if (f.track.kind === 'audio') return id;
  const s = partnersOf(d, f.clip).filter((p) => p.track.kind === 'audio');
  return s.length === 1 ? s[0]!.clip.id : null;
}
/** The sound clips add_audio_effect would reach from `id` (ops.ts soundTargets, read only). */
function soundClips(d: ProjectDocument, id: string, includeLinked: boolean | undefined): { track: Track; clip: MediaClip }[] {
  const f = findClip(d, id);
  if (!f) return [];
  const sounding = (t: Track, c: Clip): c is MediaClip => c.type === 'media' && t.kind === 'audio' && !!d.assets[c.assetId]?.audio;
  const out: { track: Track; clip: MediaClip }[] = sounding(f.track, f.clip) ? [{ track: f.track, clip: f.clip }] : [];
  if (includeLinked !== false) for (const p of partnersOf(d, f.clip)) if (sounding(p.track, p.clip)) out.push(p);
  return out;
}

interface PairCtx { d: ProjectDocument; ctx: OpContext; target: string; part: LessonPart; rate: T.Rate; rounded: LessonRounded[]; pre: Map<string, string[]>; usedTypes: Set<string> }

/** Resolve one step's clip-relative bindings for the target ($slot, $edge, $dur, $frames); $ref is left to resolveBindings. */
function resolveStep(step: LessonStep, row: LearnYes, c: PairCtx): Obj {
  const slot = (step.args.clipId as { $slot: Slot }).$slot;
  const clipId = slot === 'clip' ? c.target : soundOf(c.d, c.target);
  if (clipId === null) throw new PairSkip('no_sound', NO_SOUND);
  const note = (by: T.RationalTime, frames: number) => { if (!T.isFrameAligned(by, c.rate)) c.rounded.push({ clipId: c.target, part: c.part.key, by, frames }); };
  const frames = (b: Obj): number => {
    const by = T.frameTime(b.$frames as number, b.rate as T.Rate);
    const n = Math.max(1, T.nearestFrameIndex(by, c.rate));
    note(by, n);
    return n;
  };
  const walk = (cls: ArgClass, x: unknown, key: string): unknown => {
    if (typeof cls === 'object') return isObj(x) ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, Object.hasOwn(cls.sub, k) ? walk(cls.sub[k]!, v, k) : v])) : x;
    if (cls === 'duration' && isObj(x) && T.isRationalTime(x.$dur)) {
      const n = T.nearestFrameIndex(x.$dur, c.rate);
      note(x.$dur, n);
      return T.frameTime(n, c.rate);
    }
    if (cls === 'frames' && isObj(x) && typeof x.$frames === 'number') return frames(x);
    if (cls === 'effectParams' && isObj(x)) return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, isObj(v) && typeof v.$frames === 'number' ? frames(v) : v]));
    if (cls === 'edgeTime' && isObj(x) && T.isRationalTime(x.by)) {
      const clip = findClip(c.d, clipId)!.clip;
      const n = T.nearestFrameIndex(x.by, c.rate);
      note(x.by, n);
      return T.add(x.$edge === 'end' ? clipEnd(clip) : clip.start, T.frameTime(n, c.rate));
    }
    void key;
    return x;
  };
  const out: Obj = {};
  for (const [k, v] of Object.entries(step.args)) out[k] = k === 'clipId' ? clipId : walk(row.args[k]!, v, k);
  return out;
}

/** Run one step on the pair: the effect upserts of C9, every other step through the registry. */
function runStep(step: LessonStep, args: Obj, c: PairCtx): OpResult {
  if (step.op === 'add_effect') {
    const type = String(args.type);
    const pre = c.pre.get(type) ?? [];
    const first = !c.usedTypes.has(type);
    c.usedTypes.add(type);
    const clip = findClip(c.d, String(args.clipId))!.clip;
    if (first && pre.length === 1 && (clip.effects ?? []).some((e) => e.id === pre[0])) {
      const r = runRegisteredOp(c.d, c.ctx, 'update_effect', { clipId: args.clipId, effectId: pre[0], params: args.params ?? {}, enabled: true });
      return { ...r, output: { ...r.output, effectId: pre[0] } };
    }
    return runRegisteredOp(c.d, c.ctx, 'add_effect', args);
  }
  if (step.op === 'add_audio_effect') {
    const reach = soundClips(c.d, String(args.clipId), args.includeLinked as boolean | undefined);
    if (!reach.length) return runRegisteredOp(c.d, c.ctx, 'add_audio_effect', args); // its own refusal (no sound clip)
    let last: OpResult | null = null;
    for (const s of reach) {
      const same = (s.clip.audioFx ?? []).find((x) => x.type === args.type);
      last = same
        ? runRegisteredOp(c.d, c.ctx, 'update_audio_effect', { clipId: s.clip.id, effectId: same.id, params: args.params ?? {}, enabled: args.enabled ?? true })
        : runRegisteredOp(c.d, c.ctx, 'add_audio_effect', { ...args, clipId: s.clip.id, includeLinked: false });
    }
    return last!;
  }
  return runRegisteredOp(c.d, c.ctx, step.op, args);
}

/** Timeline order: sequence, track index, start, id. */
function timelineOrder(d: ProjectDocument, ids: readonly string[]): string[] {
  const seqs = Object.keys(d.sequences);
  const key = (id: string) => { const f = findClip(d, id)!; return [seqs.indexOf(f.seq.id), f.seq.tracks.indexOf(f.track), f.clip.start] as const; };
  return [...ids].sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || T.cmp(x[2], y[2]) || (a < b ? -1 : a > b ? 1 : 0); });
}

/**
 * The routine shared by apply_lesson and its plan, on `draft` (changed in place): targets in timeline order, parts in
 * LESSON_PART_ORDER, every (target, part) applied whole or put back exactly and listed. `args` are validated (validateLessonArgs)
 * and every target exists. Throws only OpErrors of the whole op; never the `nothing` refusal (the op's caller decides).
 */
export function lessonRoutine(draft: ProjectDocument, args: ApplyLessonArgs, ctx: OpContext): ApplyLessonOutput {
  const rate = draft.settings.frameRate;
  const targets = timelineOrder(draft, [...new Set(args.targets)]);
  const parts = inFixedOrder(LESSON_PART_ORDER, args.parts.map((p) => p.kind)).flatMap((k) => args.parts.filter((p) => p.kind === k));
  const out: ApplyLessonOutput = { applied: [], skipped: [], rounded: [] };
  for (const target of targets) {
    const pre = new Map<string, string[]>();
    for (const e of findClip(draft, target)!.clip.effects ?? []) pre.set(e.type, [...(pre.get(e.type) ?? []), e.id]);
    const usedTypes = new Set<string>();
    for (const part of parts) {
      const saved = saveTarget(draft, target);
      const c: PairCtx = { d: draft, ctx, target, part, rate, rounded: [], pre, usedTypes };
      try {
        const bound = new Map<string, Readonly<Record<string, unknown>>>();
        for (const step of part.steps) {
          const row = learnRow(step.op) as LearnYes;
          const resolved = resolveBindings(resolveStep(step, row, c), bound, new Map(), `${part.key}: ${step.op}`) as Obj;
          const r = runStep(step, resolved, c);
          if (step.bind) bound.set(step.bind, r.output ?? {});
        }
        out.applied.push({ clipId: target, part: part.key });
        out.rounded.push(...c.rounded);
      } catch (e) {
        if (!(e instanceof OpError) && !(e instanceof PairSkip)) throw e;
        restoreTarget(saved);
        out.skipped.push({ clipId: target, part: part.key, code: e.code, message: e.message });
      }
    }
  }
  return out;
}

/** The same routine on a copy of `doc` (nothing of `doc` changes): the dialog's rows. Equal to the commit's output (proof check 4). */
export function planApplyLesson(doc: ProjectDocument, args: ApplyLessonArgs): LessonPlan {
  const a = validateLessonArgs(args);
  for (const id of a.targets) if (!findClip(doc, id)) throw lessonRefusal('targetNotFound', { clipId: id }, id);
  return lessonRoutine(cloneDocument(doc), a, { newId: makeIdSource('plan_'), actor: 'plan' });
}
