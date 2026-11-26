/**
 * The own branch of the template planner (wave 8 owntemplate; verifier C3, C4, C11, C12). templatePlan.ts planTemplate calls it
 * ONLY when `d.own`, BEFORE any span is scaled (a ticks or frames span never reaches scaleSpan); everything after slot placement is
 * the shared code. Built-in templates never reach this file (templateParity.golden.json and templateParity2.golden.json).
 * - beats axis: the position of each cut is lead + Σ ticks from the axis origin (a bar start). Tempo half / double scale
 *   position − lead (×2 / ÷2), never the lead itself, so the bar phase stays (C12). The time of a position P is
 *   at + time(P) − time(lead) on the grid: the first picture starts AT the anchor (C3). With a music file its sourceIn moves by
 *   time(lead) on the file's clock (speed 1, so timeline and file seconds are the same); built-in music keeps only the phase within
 *   one beat in version 1: its sourceIn is time(lead mod 192) into the made track (C3). Without music the grid is steady.
 * - frames axis: at + P·own.rate.den/own.rate.num seconds (P scaled by the tempo option).
 * - Times are exact (T.add / T.sub / T.rt through Grid.timeAt); the shared code snaps each absolute boundary ONCE.
 * - Items with `on`: [time(from), time(to)) with from and to clamped on the axis to the used slots; an item whose slot was
 *   dropped, or that has nothing left inside the used slots, is absent (warning items_dropped in the planner).
 * The step builders below are shared by the planner and ownTemplateOpCount (C8), so the count at save is the plan's count.
 */
import * as T from '@pulseframe/time';
import { TICKS_PER_BEAT, type TemplateDef, type TemplateInput, type TemplateStep } from './templateContract.ts';
import type { Grid } from './templatePlan.ts';
import { TEXT_LOOK_FIELDS } from './schema.ts';
import { titleFieldUse } from './titleFields.ts';

type RT = T.RationalTime;
type SlotDef = TemplateDef['slots'][number];
type TextDef = TemplateDef['texts'][number];
export type OwnTemplateDef = TemplateDef & { own: NonNullable<TemplateDef['own']> };
export interface OwnSlotPlacement {
  /** The used slots in order with their exact grid times (snapped by the shared code after this). */
  raw: { def: TemplateDef['slots'][number]; index: number; start: RT; end: RT }[];
  /** Keys of slots past the music's last usable beat (warning slots_dropped). */
  dropped: string[];
  /** Exact [from, to) of every text and look with `on`, before snapping; absent key = dropped (warning items_dropped). */
  items: Map<string, readonly [RT, RT]>;
  /** The music clip's sourceIn shift on the file's clock (C3), or null without a music file. */
  musicSourceIn: RT | null;
  basis: string[];
}
/** Where the beats of the plan come from: a placed music file, built-in music made to measure, or nothing (a steady grid). */
export type OwnGridSource = { kind: 'file'; sourceIn: RT } | { kind: 'builtin' } | { kind: 'none' };

/** A tempo folded by octaves (×2 / ÷2) into 60–180 beats a minute (verifier C11: never clamped, so the rhythm keeps its feel). */
export function foldBpm(bpm: number): number {
  let b = bpm;
  while (b < 60) b *= 2;
  while (b > 180) b /= 2;
  return b;
}
/** The tempo option as a factor on position − lead: half = ×2, double = ÷2. */
const tempoFactor = (tempo: TemplateInput['tempo']): [bigint, bigint] => (tempo === 'half' ? [2n, 1n] : tempo === 'double' ? [1n, 2n] : [1n, 1n]);

export function placeOwnSlots(d: OwnTemplateDef, o: { grid: Grid; at: RT; tempo: TemplateInput['tempo']; rate: { num: number; den: number }; useCount: number; source?: OwnGridSource }): OwnSlotPlacement {
  const own = d.own, [fn, fd] = tempoFactor(o.tempo), basis: string[] = [];
  const source = o.source ?? { kind: 'none' as const };
  const beats = own.axis === 'beats';
  const lead = BigInt(own.lead);
  let musicSourceIn: RT | null = null;
  /** The exact timeline time of axis position p (ticks or frames from the origin), or null past the grid's last beat. */
  let timeOf: (p: number) => RT | null;
  if (beats) {
    const tpb = BigInt(TICKS_PER_BEAT);
    // position lead + (p − lead)·fn/fd ticks = (lead·fd + (p − lead)·fn) / (fd·192) beats
    const pos = (p: number): [bigint, bigint] => [lead * fd + (BigInt(p) - lead) * fn, fd * tpb];
    const leadAt = o.grid.timeAt(lead, tpb);
    if (!leadAt) return { raw: [], dropped: d.slots.slice(0, o.useCount).map((s) => s.key), items: new Map(), musicSourceIn: null, basis };
    const shift = T.sub(leadAt, o.at); // time(lead) on the grid, measured from the anchor
    timeOf = (p) => { const [n, q] = pos(p); const t = o.grid.timeAt(n, q); return t ? T.sub(t, shift) : null; };
    if (source.kind === 'file') musicSourceIn = T.add(source.sourceIn, shift);
    if (source.kind === 'builtin') {
      // version 1 keeps the phase within one beat only (C3): the made track starts its first beat at the anchor, entered this far in
      const phase = lead % tpb, origin = o.grid.timeAt(0n, 1n)!;
      musicSourceIn = phase ? T.sub(o.grid.timeAt(phase, tpb)!, origin) : null;
    }
    basis.push(`saved from a film: each cut sits at an exact position in 1/${TICKS_PER_BEAT} beats from a bar start; the first picture starts at the anchor${source.kind === 'file' ? ' and the music is entered that much later (its first bar start plus the lead)' : source.kind === 'builtin' ? (musicSourceIn ? ' and the built-in music is entered at the same place within its first beat (version 1 keeps the phase within one beat, not the whole bar)' : '') : ''}`);
    if (source.kind === 'file') basis.push('between two measured beats a cut lies the same fraction of the way between them as in the film it was saved from (a definition, not a measurement of the music)');
  } else {
    const r = own.rate;
    timeOf = (p) => T.add(o.at, T.rt(BigInt(p) * fn * BigInt(r.den), Number(fd * BigInt(r.num))));
    basis.push(`saved from a film without one followable music: each cut sits at its own frame count of the film (${r.num}/${r.den} frames a second)${o.tempo !== 'normal' ? `, ${o.tempo} tempo` : ''}`);
  }
  // ----- slots: cumulative positions; a slot that would end past the grid's last beat is dropped with every slot after it -----
  const raw: OwnSlotPlacement['raw'] = [], dropped: string[] = [];
  const startPos = beats ? own.lead : 0;
  const positions: number[] = [startPos];
  let cursor = startPos, start = timeOf(cursor);
  for (let i = 0; i < o.useCount; i++) {
    const s = d.slots[i]!, len = 'ticks' in s.span ? s.span.ticks : 'frames' in s.span ? s.span.frames : 0;
    const next = cursor + len, end = start ? timeOf(next) : null;
    if (!start || !end) { dropped.push(...d.slots.slice(i, o.useCount).map((x) => x.key)); break; }
    raw.push({ def: s, index: i, start, end });
    positions.push(next);
    cursor = next; start = end;
  }
  // ----- items with `on`: clamped on the axis to the used slots -----
  const items = new Map<string, readonly [RT, RT]>();
  const used = new Set(raw.map((r) => r.def.key));
  const lo = positions[0]!, hi = positions[positions.length - 1]!;
  for (const x of [...d.texts, ...d.adjust]) {
    if (!x.on || !used.has(x.on.slot)) continue;
    const from = Math.max(lo, x.on.from), to = Math.min(hi, x.on.to);
    if (from >= to) continue;
    const a = timeOf(from), b = timeOf(to);
    if (a && b) items.set(x.key, [a, b]);
  }
  return { raw, dropped, items, musicSourceIn, basis };
}

// ---------- the step builders (the planner and ownTemplateOpCount use the same ones, C8) ----------
type ClipArg = string | { $ref: string; out?: string };
/** add_effect for each of a slot's own effects, in order (static params only). */
export function ownSlotEffectSteps(s: SlotDef, clipId: ClipArg): TemplateStep[] {
  return (s.effects ?? []).map((e) => ({ op: 'add_effect', args: { clipId, type: e.type, ...(e.params ? { params: { ...e.params } } : {}) } }));
}
/**
 * update_text with the title's whole kept style, AFTER apply_text_preset (C7): every look field the style does not set is sent as
 * null, so a look the preset brought is removed and the title looks as it did in the film.
 */
export function ownTitleStyleStep(t: TextDef, clipId: ClipArg): TemplateStep | null {
  if (!t.style) return null;
  const style: Record<string, unknown> = { ...t.style };
  for (const k of TEXT_LOOK_FIELDS) if (style[k] === undefined) style[k] = null;
  return { op: 'update_text', args: { clipId, style } };
}
/** set_transition_options after set_transition for the options the planner kept (sync, velocity, color; never seed). */
export function ownTransitionOptionsStep(o: { sync?: 'beat'; velocity?: 2 | 3 | 4; color?: string }, clipId: ClipArg): TemplateStep | null {
  const args: Record<string, unknown> = { clipId };
  if (o.sync !== undefined) args.sync = o.sync;
  if (o.velocity !== undefined) args.velocity = o.velocity;
  if (o.color !== undefined) args.color = o.color;
  return Object.keys(args).length > 1 ? { op: 'set_transition_options', args } : null;
}
/** The opacity keys of a look's fade (the planner's own shape): at most four set_keyframe steps. */
export const OWN_LOOK_FADE_KEYS = 4;

/**
 * The number of ops planTemplate would emit for this definition with one picture per slot and every title (C8): capture refuses
 * above MAX_TEMPLATE_OPS with too_many_operations, so the refusal comes at save, never at apply. Counted as the most the planner can
 * emit: a new picture track, every slot with its effects, transition and options, every look with its fade keys, every title with
 * its preset, style, size, animation and live fields, and the music clip with its ending step.
 */
export function ownTemplateOpCount(d: OwnTemplateDef): number {
  const ref = { $ref: 'x' };
  let n = 1; // add_track for the pictures when no picture track is free
  for (const s of d.slots) {
    n += 1 + ownSlotEffectSteps(s, ref).length;
    if (s.transitionIn) n += 1 + (ownTransitionOptionsStep(s.transitionIn, ref) ? 1 : 0);
  }
  for (const a of d.adjust) n += 1 + (a.fadeSeconds ? OWN_LOOK_FADE_KEYS : 0);
  for (const t of d.texts) {
    const live = [t.default.he, t.default.en].some((text) => titleFieldUse(text).live);
    n += 2 + (ownTitleStyleStep(t, ref) ? 1 : 0) + (t.place.sizeFrac !== undefined ? 1 : 0) + (t.anim ? 1 : 0) + (live ? 1 : 0);
  }
  return n + 2; // the music clip and its ending (fit_music or set_clip_fades)
}
