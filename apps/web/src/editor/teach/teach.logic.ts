/**
 * The pure parts of «למדו אותי פעם אחת» (wave 8 teach; W3): who may see the chip, when a revision event concerns the chip's clip, which
 * clips the dialog offers, the per-clip rows made from core planApplyLesson, the honest lines and the failure wording. No React and no
 * network here, so teach.logic.test.ts runs it without a browser. `planApplyLesson` is taken as a parameter (default: core's) so a test
 * can pass a labelled stand-in while the lesson routine is not merged; the product always passes core's.
 */
import { propertyPair } from '@pulseframe/i18n';
import * as T from '@pulseframe/time';
import { EFFECTS, findClip, LESSON_LIMITS, lessonArgsOf, planApplyLesson, type ApplyLessonArgs, type DerivedLesson, type LessonPlan, type ProjectDocument } from '@pulseframe/core';
import { translateRefusal } from '@pulseframe/i18n';
import { ApiFailure } from '../../api.ts';

export type Lang = 'he' | 'en';

/** The chip's clip: the owner's own session, exactly one selected clip, the main version (no format viewed). Null otherwise. */
export function chipClipId(s: { actor: string | null; selection: readonly string[]; viewVariantId: string | null }): string | null {
  return s.actor === 'user:local' && s.selection.length === 1 && !s.viewVariantId ? s.selection[0]! : null;
}
/**
 * The clip whose lesson the chip asks for: chipClipId, and only while the current document still holds that clip. A selection can
 * name a clip an undo has just removed (the undo's own revision event names the clip, which used to ask the server again and log a
 * 404 in the browser console — final audit F3a); a clip the document no longer holds is never asked for.
 */
export function lessonClipId(s: { actor: string | null; selection: readonly string[]; viewVariantId: string | null; doc: ProjectDocument | null }): string | null {
  const id = chipClipId(s);
  return id && s.doc && findClip(s.doc, id) ? id : null;
}
/** The clip and the clips linked to it (its sound or picture partner): a revision that names one of them can change its lesson. */
export function clipAndPartners(doc: ProjectDocument | null, clipId: string): string[] {
  const ids = new Set([clipId]);
  if (!doc) return [...ids];
  let group: string | null = null;
  for (const seq of Object.values(doc.sequences)) for (const tr of seq.tracks) for (const c of tr.clips) if (c.id === clipId && 'linkGroupId' in c) group = (c.linkGroupId as string | null) ?? null;
  if (group) for (const seq of Object.values(doc.sequences)) for (const tr of seq.tracks) for (const c of tr.clips) if ('linkGroupId' in c && c.linkGroupId === group) ids.add(c.id);
  return [...ids];
}
export const eventNamesAny = (ev: { affectedIds?: readonly string[] } | null | undefined, ids: readonly string[]): boolean => !!ev?.affectedIds?.some((id) => ids.includes(id));

export interface TargetClip { id: string; trackId: string; trackIndex: number }
/** The clips of the source's sequence other than the source, in timeline order (track, then start); `all` is the whole count before the cap. */
export function offeredClips(doc: ProjectDocument, sourceId: string): { clips: TargetClip[]; all: number; sameTrack: string[] } {
  let seq = null as ProjectDocument['sequences'][string] | null;
  for (const s of Object.values(doc.sequences)) if (s.tracks.some((t) => t.clips.some((c) => c.id === sourceId))) seq = s;
  if (!seq) return { clips: [], all: 0, sameTrack: [] };
  const list: { t: TargetClip; start: T.RationalTime }[] = [];
  let sameTrack: string[] = [];
  seq.tracks.forEach((tr, trackIndex) => {
    if (tr.clips.some((c) => c.id === sourceId)) sameTrack = [...tr.clips].filter((c) => c.id !== sourceId).sort((a, b) => (T.lt(a.start, b.start) ? -1 : T.lt(b.start, a.start) ? 1 : 0)).map((c) => c.id).slice(0, LESSON_LIMITS.targets);
    for (const c of tr.clips) if (c.id !== sourceId) list.push({ t: { id: c.id, trackId: tr.id, trackIndex }, start: c.start });
  });
  list.sort((a, b) => a.t.trackIndex - b.t.trackIndex || (T.lt(a.start, b.start) ? -1 : T.lt(b.start, a.start) ? 1 : 0));
  return { clips: list.slice(0, LESSON_LIMITS.targets).map((x) => x.t), all: list.length, sameTrack };
}

/** A part's effect type, from its steps or its detail: what the light warning looks up. */
function effectTypeOf(part: DerivedLesson['parts'][number]): string | null {
  for (const s of part.steps) { const t = (s.args as Record<string, unknown>).type; if (typeof t === 'string') return t; }
  return typeof part.detail.type === 'string' ? part.detail.type : null;
}
export interface HonestLines { lookNoPreview: boolean; lookNoAdapter: boolean; sameSteps: boolean; absolute: boolean; light: boolean;
  /** a ticked speed part folded from two or more speed changes (fold `last`): at 29.97 fps the length can differ by one frame from the chain */
  speedApprox: boolean }
/** Which honest lines apply to the ticked parts. `gpu`: null while the editor is still asking, else whether an adapter is there. */
export function honestLines(lesson: Pick<DerivedLesson, 'parts'>, ticked: readonly string[], gpuAvailable: boolean | null): HonestLines {
  const on = lesson.parts.filter((p) => ticked.includes(p.key));
  const looks = on.some((p) => p.kind === 'look' || p.kind === 'effect');
  const light = on.some((p) => p.kind === 'effect' && ((t) => !!t && !!EFFECTS.find((e) => e.id === t)?.stir.startsWith('light'))(effectTypeOf(p)));
  const speedApprox = on.some((p) => p.kind === 'speed' && p.steps.some((st) => st.fromTx.length >= 2));
  return { lookNoPreview: looks, lookNoAdapter: looks && gpuAvailable === false, sameSteps: looks, absolute: on.length > 0, light, speedApprox };
}

export type RowState = 'applies' | 'partly' | 'skipped';
export interface ClipRow { clipId: string; state: RowState; applied: string[]; skips: { part: string; code: string; message: string }[]; rounded: { part: string; frames: number }[] }
/** One row per target clip, in the plan's own words: what the commit would apply and skip. */
export function clipRows(plan: LessonPlan, targets: readonly string[]): ClipRow[] {
  return targets.map((clipId) => {
    const applied = plan.applied.filter((a) => a.clipId === clipId).map((a) => a.part);
    const skips = plan.skipped.filter((s) => s.clipId === clipId).map((s) => ({ part: s.part, code: s.code, message: s.message }));
    const rounded = plan.rounded.filter((r) => r.clipId === clipId).map((r) => ({ part: r.part, frames: r.frames }));
    return { clipId, state: applied.length === 0 ? 'skipped' : skips.length ? 'partly' : 'applies', applied, skips, rounded };
  });
}
export type PlanAnswer = { ok: true; plan: LessonPlan; args: ApplyLessonArgs } | { ok: false; message: string } | { ok: 'nothing' };
/** The plan of the ticked parts on the ticked clips (nothing to plan without both); a thrown refusal becomes words, never a crash. */
export function planOf(doc: ProjectDocument, lesson: DerivedLesson, ticked: readonly string[], targets: readonly string[], lang: Lang, plan: (d: ProjectDocument, a: ApplyLessonArgs) => LessonPlan = planApplyLesson): PlanAnswer {
  if (!ticked.length || !targets.length) return { ok: 'nothing' };
  if (targets.length > LESSON_LIMITS.targets) return { ok: false, message: `${targets.length} > ${LESSON_LIMITS.targets}` };
  const args = lessonArgsOf(lesson, ticked, targets);
  if (!args.parts.length) return { ok: 'nothing' };
  try { return { ok: true, plan: plan(doc, args), args }; } catch (e) { return { ok: false, message: failureText(lang, e) }; }
}
/** A refusal in the interface language, with the server's or the op's own words when there is no translation (never hidden). */
export function failureText(lang: Lang, e: unknown): string {
  const raw = e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : String(e);
  return translateRefusal(lang, raw) ?? raw;
}
/** A stable short hash for the idempotency key of one apply. */
export const hash = (s: string): string => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
/** The details of a part as «key value» pairs for the dialog (machine values only; at most 4). */
/**
 * Up to four «name value» pairs of a learned part's detail, the names from the shared property dictionary (@pulseframe/i18n
 * propertyNames.ts, round 2 V5 of the visual audit: "scale 1.25" and "color #ffcc00" reached the dialog as raw keys); a key without a name
 * is left out, so no raw key reaches the person.
 */
export function detailPairs(detail: Readonly<Record<string, string | number | boolean | null>>, lang: 'he' | 'en' = 'en'): string[] {
  return Object.entries(detail).map(([k, v]) => propertyPair(lang, k, typeof v === 'boolean' ? (k === 'off' ? (v ? 'true' : 'false') : String(v)) : v)).filter((x): x is string => x !== null).slice(0, 4);
}
