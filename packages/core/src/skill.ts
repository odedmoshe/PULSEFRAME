/**
 * «מיומנויות» — the pure functions of saved skills (wave 8 skills; skillContract.ts). BUILDER W1 (opus) owns this file after the
 * pre-pass: every function below is a SIGNATURE that throws SkillsNotBuiltError until W1 builds it, except skillOpVersions (complete).
 * skills-verify.md wins over skills-plan.md; the lead's decisions bind. No server, no I/O, deterministic.
 */
import type { ProjectDocument } from './schema.ts';
import { getOp } from './ops.ts';
import type { ApplyLessonArgs, DerivedLesson, LessonPart } from './lessonContract.ts';
import { SkillsNotBuiltError, type SkillDef, type SkillFrom, type SkillSelector, type SkillTargets, type SkillValidation, type ValidSkillDef } from './skillContract.ts';

/** True once W1 has built every function of this file. */
export const SKILLS_CORE_BUILT: boolean = false;

/** Every step op's registered version in this build (written at save; information only, C8). Complete. */
export function skillOpVersions(parts: readonly LessonPart[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of parts) for (const s of p.steps) out[s.op] = getOp(s.op)?.version ?? 0;
  return out;
}

/**
 * C8: each part ALONE (LessonPartSchema, every string leaf ≤ SKILL_LIMITS.stringChars, then validateLessonArgs({sourceClipId:
 * 'skl_check', parts:[p], targets:['clp_check']})), then the kept parts together (duplicate keys, LESSON_LIMITS.steps: the trailing
 * parts dropped `limits`). A part whose step op version differs from `opVersions` is rehearsed (rehearseSkillPart) and listed in
 * opChanged; dropped `rehearsal` only when the rehearsal fails. With `rehearse: true` every part is rehearsed (save and import).
 */
export function validateSkillParts(parts: readonly unknown[], opVersions: Readonly<Record<string, number>>, opts: { rehearse: boolean }): SkillValidation {
  void parts; void opVersions; void opts;
  throw new SkillsNotBuiltError('validateSkillParts');
}
/** One stored entry: SkillDefSchema, the canonical size ≤ SKILL_LIMITS.fileBytes, then validateSkillParts (no rehearsal unless a version differs). */
export function readSkillEntry(raw: unknown): { ok: true; def: ValidSkillDef; validation: SkillValidation } | { ok: false; id: string | null; reason: 'unreadable' | 'no_parts_left' | 'future_format' | 'too_large'; def: SkillDef | null } {
  void raw;
  throw new SkillsNotBuiltError('readSkillEntry');
}
/**
 * The synthetic document of the rehearsal (plan §4.3 step 4): createProject at 30 fps with one video clip and its linked sound clip,
 * one still, one title and one audio-only clip; asset metadata only, no files. Deterministic ids.
 */
export function rehearsalDocument(): ProjectDocument {
  throw new SkillsNotBuiltError('rehearsalDocument');
}
/**
 * planApplyLesson of one part on a copy of rehearsalDocument() over its fitting clip. Fails only on invalid_args, forbidden_op or
 * unknown_op (a skip that depends on the target — no_sound, needs_analysis, incompatible — is a pass). Table-tested over every
 * LESSON_STEP_OPS op by W1.
 */
export function rehearseSkillPart(part: LessonPart): { ok: true } | { ok: false; opCode: string; message: string } {
  void part;
  throw new SkillsNotBuiltError('rehearseSkillPart');
}
/** C3: one clip per link group (the picture clip of a linked picture/sound pair), in the order given, duplicates removed. */
export function foldLinkGroups(doc: ProjectDocument, ids: readonly string[]): { ids: string[]; folded: string[] } {
  void doc; void ids;
  throw new SkillsNotBuiltError('foldLinkGroups');
}
/**
 * The targets of a run: explicit `targets` (link groups folded, unknown ids kept for the op's own not_found), else the selector over
 * the active sequence in timeline order (sequence, track index, start, id). `chosen` without targets → [] (the server answers
 * needs_targets). `exclude` (learnedFrom.clipId in its own project) is removed. Capped at LESSON_LIMITS.targets and at
 * targets × steps ≤ LESSON_LIMITS.opRuns: the first in timeline order kept, `cap.left` counts the rest (a warning, not a refusal).
 */
export function selectSkillTargets(doc: ProjectDocument, selector: SkillSelector, opts: { targets?: readonly string[]; exclude?: readonly string[]; steps: number }): SkillTargets {
  void doc; void selector; void opts;
  throw new SkillsNotBuiltError('selectSkillTargets');
}
/** apply_lesson args of a validated skill: sourceClipId = learnedFrom.clipId in its own project, else the skill id (C11; not looked up). */
export function skillLessonArgs(def: ValidSkillDef, targets: readonly string[], ctx: { projectId: string }): ApplyLessonArgs {
  void def; void targets; void ctx;
  throw new SkillsNotBuiltError('skillLessonArgs');
}
/** The id of a skill: `skl_` + 12 hex of sha256(canonical({selector, parts})); the same steps give the same id (already_saved). */
export function skillIdOf(def: Pick<SkillDef, 'selector' | 'parts'>): string {
  void def;
  throw new SkillsNotBuiltError('skillIdOf');
}
/**
 * A definition from a derived lesson (the ticked parts; fromTx and detail stripped as lessonArgsOf does). Default selector: `chosen`,
 * unless every part is a title part (then {by:'kind', kinds:['title']}). Name through cleanSkillName. opVersions from skillOpVersions.
 */
export function skillFromLesson(lesson: Pick<DerivedLesson, 'clipId' | 'parts'>, input: { name: string; from: SkillFrom; partKeys?: readonly string[]; selector?: SkillSelector; learnedFrom?: { projectId: string; clipId: string } }): ValidSkillDef {
  void lesson; void input;
  throw new SkillsNotBuiltError('skillFromLesson');
}
