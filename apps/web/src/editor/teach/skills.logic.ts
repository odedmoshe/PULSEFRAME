/**
 * The pure parts of «מיומנויות» (wave 8 skills, W3): the part words, the suggested name, the selector words, a row's state, which
 * clips a run is asked for, the dry run's per-clip rows, and the three calls the dialogs make (plan, apply, save) over an injectable
 * `SkillsApiLike` (the product passes skillsApi; a test passes a LABELLED stand-in). No React and no network here. Nothing is called
 * right or matched: a run repeats steps, and nobody has looked at the result on the new clips (`needsNotChecked`).
 */
import { LESSON_PART_ORDER, SKILL_LIMITS, cleanSkillName, skillPartKinds, type LessonPartKind, type SkillFull, type SkillListAnswer, type SkillRunAnswer, type SkillRunBody, type SkillSaveAnswer, type SkillSaveBody, type SkillSelector, type SkillSummary, type SkillWarningRow, type SkillDeleteAnswer, type LessonSkip } from '@pulseframe/core';
import { translateRefusal, type Lang } from '@pulseframe/i18n';
import { ApiFailure } from '../../api.ts';
import { isolate, sk } from './skills.strings.ts';
import { teachStrings } from './teach.strings.ts';

export interface SkillsApiLike {
  list(full?: boolean): Promise<SkillListAnswer>;
  save(body: SkillSaveBody): Promise<SkillSaveAnswer>;
  remove(skillId: string): Promise<SkillDeleteAnswer>;
  run(projectId: string, skillId: string, body: SkillRunBody): Promise<SkillRunAnswer>;
}

/** The word of one part kind, as the teach dialog says it. */
export const partWord = (lang: Lang, kind: LessonPartKind): string => teachStrings(lang).part[kind];
/** A skill's parts as words, in the lesson's own order, each kind once. */
export const partWords = (lang: Lang, parts: readonly Pick<SkillSummary['parts'][number], 'kind'>[]): string[] => skillPartKinds(parts).map((k) => partWord(lang, k));
/** True when a look or an effect is in the parts: «לא נבדק» is said beside the run (nobody has seen the look on the new clips). */
export const needsNotChecked = (parts: readonly { kind: LessonPartKind }[]): boolean => parts.some((p) => p.kind === 'look' || p.kind === 'effect');

/** «על מה להפעיל»: the selector in words. */
export function selectorText(lang: Lang, s: SkillSelector): string {
  return s.by === 'chosen' ? sk(lang, 'selector.chosen') : s.kinds.map((k) => sk(lang, `selector.${k}`)).join(' · ');
}

/** The name the save field starts with: the ticked parts' words joined « · », cleaned, at most the name limit. Empty when nothing is ticked. */
export function suggestedName(words: readonly string[]): string {
  const seen: string[] = [];
  for (const w of words) if (w && !seen.includes(w)) seen.push(w);
  return cleanSkillName(seen.join(' · ')).name;
}
/** The words of the ticked parts of a derived lesson, in the lesson's order (a part kind may repeat; suggestedName drops the repeats). */
export function tickedWords(lang: Lang, parts: readonly { key: string; kind: LessonPartKind }[], ticked: readonly string[]): string[] {
  const order = (k: LessonPartKind) => LESSON_PART_ORDER.indexOf(k);
  return parts.filter((p) => ticked.includes(p.key)).sort((a, b) => order(a.kind) - order(b.kind)).map((p) => partWord(lang, p.kind));
}

export type RowKind = 'ok' | 'unavailable' | 'op-changed';
/** A list row's state: unavailable skills are never run; one whose step was checked again is marked, and still runs. */
/** Whether «החלה» may run: a picked skill that is available, a dry run that planned at least one clip, and no run in flight. An unavailable skill is never run (it is picked only to be deleted). */
export const canRun = (skill: Pick<SkillSummary, 'available'> | null, planned: { targets: number } | null, busy: boolean): boolean => !!skill && skill.available && !!planned && planned.targets > 0 && !busy;
export const rowState = (s: Pick<SkillSummary, 'available' | 'opChanged'>): RowKind => (!s.available ? 'unavailable' : s.opChanged.length > 0 ? 'op-changed' : 'ok');

/** What a run is asked for. `needClips`: the skill is saved for chosen clips and none are selected (the run would be refused). */
export type TargetsAnswer = { kind: 'explicit'; targets: string[] } | { kind: 'selector' } | { kind: 'needClips' };
/** The targets = the selection; with nothing selected, the skill's own selector decides (the server answers which clips). */
export function targetsFor(skill: Pick<SkillSummary, 'selector'> | null, selection: readonly string[], unticked: ReadonlySet<string> = new Set()): TargetsAnswer {
  const ids = [...new Set(selection)].filter((id) => !unticked.has(id));
  if (selection.length > 0) return ids.length ? { kind: 'explicit', targets: ids } : { kind: 'needClips' };
  return skill && skill.selector.by === 'kind' ? { kind: 'selector' } : { kind: 'needClips' };
}

/** One row of the dry run: a clip, what the skill would do there (counted from the skipped rows, never guessed past them). */
export interface RunRow { clipId: string; state: 'applies' | 'partly' | 'skipped'; skips: { part: string; code: string; message: string }[] }
/**
 * The per-clip rows. With explicit targets every target has a row (no skipped row = applies). With the selector only the clips
 * that had a skipped row are known by id, so only those get a row (the totals are in the answer). A clip skipped for as many
 * steps as the skill has is 'skipped'. The answer holds at most SKILL_LIMITS.skippedRows rows: `more` says some were left out.
 */
export function runRows(answer: Pick<SkillRunAnswer, 'skipped' | 'skippedByCode'>, partCount: number, targets: readonly string[] | null): { rows: RunRow[]; more: boolean } {
  const by = new Map<string, LessonSkip[]>();
  for (const s of answer.skipped) by.set(s.clipId, [...(by.get(s.clipId) ?? []), s]);
  const ids = targets ?? [...by.keys()];
  const rows = ids.map((clipId): RunRow => {
    const skips = (by.get(clipId) ?? []).map((s) => ({ part: s.part, code: s.code, message: s.message }));
    return { clipId, skips, state: skips.length === 0 ? 'applies' : skips.length >= partCount ? 'skipped' : 'partly' };
  });
  const counted = Object.values(answer.skippedByCode).reduce((a, b) => a + b, 0);
  return { rows, more: counted > answer.skipped.length };
}
export const countSkipped = (a: Pick<SkillRunAnswer, 'skippedByCode'>): number => Object.values(a.skippedByCode).reduce((x, y) => x + y, 0);

/** A refusal in the interface language, the server's own words when there is no translation (never hidden). */
export function failureText(lang: Lang, e: unknown): string {
  const raw = e instanceof ApiFailure ? e.message : e instanceof Error ? e.message : String(e);
  return translateRefusal(lang, raw) ?? raw;
}
/** A warning row in words (`skills.warn.<code>`), the core's English when a code is new. */
export const warningLine = (lang: Lang, w: Pick<SkillWarningRow, 'code' | 'message'>): string => { const k = `warn.${w.code}`; const t = sk(lang, k); return t === k ? w.message : t; };
const isStale = (e: unknown): boolean => e instanceof ApiFailure && e.status === 409 && /stale/.test(e.code);

export type PlanResult =
  | { kind: 'planned'; answer: SkillRunAnswer }
  | { kind: 'nothing_matched'; answer: SkillRunAnswer }
  | { kind: 'failed'; message: string };
/** The dry run: what the skill would do on these targets (or on its selector's clips) at this revision. */
export async function planSkill(api: Pick<SkillsApiLike, 'run'>, lang: Lang, a: { projectId: string; skillId: string; targets: string[] | null; revision: number }): Promise<PlanResult> {
  try {
    const answer = await api.run(a.projectId, a.skillId, { ...(a.targets ? { targets: a.targets } : {}), dryRun: true, expectedRevision: a.revision });
    return answer.outcome === 'nothing_matched' ? { kind: 'nothing_matched', answer } : { kind: 'planned', answer };
  } catch (e) { return { kind: 'failed', message: failureText(lang, e) }; }
}
export type ApplyResult =
  | { kind: 'applied'; answer: SkillRunAnswer; transactionId: string | null }
  | { kind: 'nothing_matched' }
  | { kind: 'stale' }
  | { kind: 'failed'; message: string };
/** The commit: one apply_lesson transaction on the server; a 409 stale revision answers `stale` (the dialog plans again). */
export async function applySkill(api: Pick<SkillsApiLike, 'run'>, lang: Lang, a: { projectId: string; skillId: string; targets: string[] | null; revision: number; idempotencyKey: string }): Promise<ApplyResult> {
  try {
    const answer = await api.run(a.projectId, a.skillId, { ...(a.targets ? { targets: a.targets } : {}), expectedRevision: a.revision, idempotencyKey: a.idempotencyKey });
    if (answer.outcome === 'nothing_matched') return { kind: 'nothing_matched' };
    return { kind: 'applied', answer, transactionId: answer.transactionId };
  } catch (e) { return isStale(e) ? { kind: 'stale' } : { kind: 'failed', message: failureText(lang, e) }; }
}
export type SaveResult = { kind: 'saved'; name: string; skillId: string | null; warnings: string[] } | { kind: 'failed'; message: string };
/** Save from a clip: the server derives the parts from the owner's own edits (edits default 'owner'); the ticked part keys only. */
export async function saveSkill(api: Pick<SkillsApiLike, 'save'>, lang: Lang, a: { projectId: string; clipId: string; name: string; partKeys: string[] }): Promise<SaveResult> {
  const clean = cleanSkillName(a.name);
  if (!clean.name) return { kind: 'failed', message: sk(lang, 'nameField') };
  try {
    const r = await api.save({ projectId: a.projectId, clipId: a.clipId, name: a.name.slice(0, SKILL_LIMITS.nameChars * 4), ...(a.partKeys.length ? { partKeys: a.partKeys } : {}) });
    return { kind: 'saved', name: r.skill.name, skillId: r.skillId, warnings: r.warnings.map((w) => warningLine(lang, w)) };
  } catch (e) { return { kind: 'failed', message: failureText(lang, e) }; }
}
/** The toast of a save: the name isolated (the string form of <bdi>). */
export const savedTitle = (lang: Lang, name: string): string => sk(lang, 'saved', { name: isolate(name) });
/** The toast of a delete: it says the deletion cannot be undone. */
export const deletedTitle = (lang: Lang, name: string): string => sk(lang, 'deleted', { name: isolate(name) });

/** The history words of a skill run's label `Skill skl_…`: «מיומנות skl_…» (the id, never a name); any other label is returned as it is. */
export function historyLabelWords(lang: Lang, label: string | null): string | null {
  const m = label ? /^Skill (skl_[A-Za-z0-9]{8,24})$/.exec(label) : null;
  return m ? `${sk(lang, 'history')} ${m[1]}` : label;
}
/** The history words of a skill run as plain text with the id, or null when the label is not a skill run's. The history views draw the name instead (SkillRunLabel.tsx). */
export function skillRunWords(lang: Lang, label: string | null | undefined): string | null {
  return label && /^Skill skl_[A-Za-z0-9]{8,24}$/.test(label) ? historyLabelWords(lang, label) : null;
}
