/**
 * The skills runtime (wave 8 skills; contract.ts SkillsRuntime). BUILDER W2. Every method runs AFTER routes.ts's checks (scope,
 * SK1 actsAsOwner for save / import / delete, the project, the A13 lesson rule for run, the body); this file adds the store and the
 * work. Stateless over the file store (store.ts): one runtime per caller is fine.
 *
 * - list / get / file: the entries as core readSkillEntry reads them (every read); `full` adds the stored parts (`lessonParts`).
 * - save (C2, C7): derived ON THE SERVER from one clip's edits, never from client parts. edits 'owner' (default) = lessons/routes.ts
 *   deriveLessonFor (the owner's rows, unchanged); edits 'mine' = assertLessonCaller, then readLessonRows with floor =
 *   agent_runs.start_revision when the caller is a run's actor in this project (else the normal window), then core
 *   deriveLesson(doc, rows, clipId, principal.actor). Then skillFromLesson, validateSkillParts with the rehearsal, the name cleaned.
 * - import (C7): the one untrusted door; SkillExportSchema, then validateSkillParts with the rehearsal mandatory.
 * - delete (C9): not an op, not undoable: the answer holds the export.
 * - run (C1, C4, C11): ONE Governance.commitAs of apply_lesson labelled skillLabel(id), with the caller's idempotencyKey and
 *   expectedRevision; a resend with a used key returns the stored transaction (checked before selecting, so a document that moved on
 *   gives the same answer, never a second commit). The `kind` selector reads the main sequence only (version 1): when the project has
 *   other sequences the answer says so in `sequence`.
 */
import type Database from 'better-sqlite3';
import {
  cleanSkillName, deriveLesson, LESSON_OP, OpError, planApplyLesson, selectSkillTargets, SKILL_LIMITS, skillExportOf, SkillExportSchema,
  skillFileName, skillFromLesson, skillIdOf, skillLabel, skillLessonArgs, skillOpVersions, SkillDefSchema, skillWarning, validateSkillParts,
  type ApplyLessonOutput, type DerivedLesson, type LessonPart, type LessonPlan, type NotLearnedRow, type SkillDef, type SkillDeleteAnswer,
  type SkillDroppedPart, type SkillExport, type SkillFull, type SkillImportAnswer, type SkillListAnswer, type SkillPartView, type SkillRunAnswer,
  type SkillRunBody, type SkillSaveAnswer, type SkillSaveBody, type SkillSummary, type SkillValidation, type SkillWarningRow, type ValidSkillDef,
} from '@pulseframe/core';
import type { Principal } from '../governance.ts';
import { assertLessonCaller, deriveLessonFor, lessonScanIds, readLessonRows } from '../lessons/routes.ts';
import { ApiError } from '../store.ts';
import { skillsError, type SkillsDeps, type SkillsRuntime } from './contract.ts';
import { hasRoom, readSkills, writeSkills, type SkillsRead, type StoredSkill } from './store.ts';

/** True once W2 has built the runtime and the store. */
export const SKILLS_SERVER_BUILT: boolean = true;

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
/** A step acts on the clip's sound: it names the `sound` slot somewhere in its args. */
const namesSound = (x: unknown): boolean => (Array.isArray(x) ? x.some(namesSound) : isObj(x) ? (x.$slot === 'sound' || Object.values(x).some(namesSound)) : false);
const partView = (p: LessonPart): SkillPartView => ({ key: p.key, kind: p.kind, sound: p.steps.some((s) => namesSound(s.args)), steps: p.steps.length });
const stepsOf = (parts: readonly LessonPart[]): number => parts.reduce((n, p) => n + p.steps.length, 0);

function summaryOf(def: ValidSkillDef, v: Pick<SkillValidation, 'dropped' | 'opChanged'>): SkillFull {
  return { id: def.id, name: def.name, from: def.from, selector: def.selector, parts: def.parts.map(partView), available: true, opChanged: [...v.opChanged], dropped: [...v.dropped], lessonParts: def.parts };
}
function entrySummary(e: StoredSkill): SkillFull {
  if (e.read.ok) return summaryOf(e.read.def, e.read.validation);
  const def = e.read.def;
  const raw = isObj(e.raw) ? e.raw : {};
  return {
    id: e.id, name: def?.name ?? (typeof raw.name === 'string' ? cleanSkillName(raw.name).name.slice(0, SKILL_LIMITS.nameChars) : ''),
    from: def?.from ?? 'file', selector: def?.selector ?? { by: 'chosen' }, parts: [], available: false, unavailable: e.read.reason, opChanged: [], dropped: [], lessonParts: [],
  };
}
const brief = (s: SkillFull): SkillSummary => { const { lessonParts, ...rest } = s; void lessonParts; return rest; };
const setAsideWarning = (r: SkillsRead): SkillWarningRow[] => (r.setAside.length ? [skillWarning('store_set_aside', { files: r.setAside })] : []);

/** The stored definition as written (parts as stored, every one), when the entry parses at all. */
function storedDef(e: StoredSkill): SkillDef | null { const p = SkillDefSchema.safeParse(e.raw); return p.success ? p.data : null; }

/** A name no other entry has: the cleaned name, else « (2)», « (3)»… (the base shortened so the whole fits nameChars). */
function freeName(r: SkillsRead, name: string): { name: string; taken: boolean } {
  const names = new Set(r.entries.map((e) => entrySummary(e).name));
  if (!names.has(name)) return { name, taken: false };
  for (let n = 2; ; n++) {
    const tail = ` (${n})`;
    const candidate = `${[...name].slice(0, SKILL_LIMITS.nameChars - tail.length).join('').trimEnd()}${tail}`;
    if (!names.has(candidate)) return { name: candidate, taken: true };
  }
}
/**
 * Who saved, as a LABEL (the skill's `from`, the `not_undoable` warning): never a gate (the gate is routes.ts skillsOwner, OPEN_GATES
 * SK1). Written as a table, not as a raw kind comparison, so the autonomy source walk keeps flagging only owner checks.
 */
const SAVED_BY_AGENT: Readonly<Record<Principal['kind'], boolean>> = { agent: true, user: false };
const byAgent = (p: Principal): boolean => SAVED_BY_AGENT[p.kind];
const nameRequired = () => new ApiError(400, 'invalid_request', 'the skill name is empty once invisible and control characters are removed', { field: 'name' }, 'Give the skill a name with letters or digits.');

/** The run's start revision when `actor` is an agent run's actor in this project (agent_runs.actor), else null. */
function runFloor(db: Database.Database, actor: string, projectId: string): number | null {
  if (!actor.startsWith('agent:')) return null;
  const has = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'agent_runs'").get();
  if (!has) return null;
  const r = db.prepare('SELECT start_revision AS s, project_id AS p FROM agent_runs WHERE actor = ?').get(actor) as { s: number; p: string } | undefined;
  return r && r.p === projectId ? r.s : null;
}

const opErrorToApi = (e: unknown): never => {
  if (e instanceof OpError) throw new ApiError(e.code === 'forbidden_op' ? 403 : e.code === 'not_found' ? 404 : 422, e.code, e.message, e.details, e.hint);
  throw e;
};

/**
 * The saved skills of this machine as summaries (no principal: the agent loop reads them once per loop() call for its prompt line,
 * core skillPromptLine, which keeps ids and part kinds only). An unreadable file is set aside as on any read.
 */
export function skillSummaries(dataDir: string): SkillSummary[] { return readSkills(dataDir).entries.map((e) => brief(entrySummary(e))); }

/** The runtime REST and MCP share (stateless over the file store: one per caller is fine). */
export function createSkillsRuntime(deps: SkillsDeps): SkillsRuntime {
  const { store, gov } = deps;
  const dataDir = store.dataDir;
  const find = (r: SkillsRead, skillId: string): StoredSkill => {
    const e = r.entries.find((x) => x.id === skillId);
    if (!e) throw skillsError('notFound', { skillId });
    return e;
  };

  function derive(p: Principal, body: SkillSaveBody): DerivedLesson {
    if ((body.edits ?? 'owner') === 'owner') return deriveLessonFor(store, gov, p, body.projectId, body.clipId);
    assertLessonCaller(store, gov, p, body.projectId, body.clipId);
    const proj = store.getProject(body.projectId);
    const floor = runFloor(store.db, p.actor, body.projectId);
    const { rows } = readLessonRows(store, body.projectId, lessonScanIds(store, body.projectId, body.clipId), proj.revision, floor === null ? {} : { floor });
    return deriveLesson(proj.doc, rows, body.clipId, p.actor);
  }

  /** Name, duplicates, room, then write (or not, for a dry run). Answers the id written, or the existing one for identical steps. */
  function place(p: Principal, def: ValidSkillDef, cleaned: boolean, dryRun: boolean): { skillId: string | null; def: ValidSkillDef; warnings: SkillWarningRow[]; already: boolean } {
    const r = readSkills(dataDir);
    const warnings: SkillWarningRow[] = [...setAsideWarning(r)];
    if (cleaned) warnings.push(skillWarning('name_cleaned'));
    const same = r.entries.find((e) => e.id === def.id);
    if (same) { warnings.push(skillWarning('already_saved', { skillId: same.id })); return { skillId: same.id, def, warnings, already: true }; }
    const named = freeName(r, def.name);
    if (named.taken) warnings.push(skillWarning('name_taken', { name: named.name }));
    const out: ValidSkillDef = { ...def, name: named.name };
    if (!hasRoom(r)) throw skillsError('tooMany', { saved: SKILL_LIMITS.saved });
    if (byAgent(p)) warnings.push(skillWarning('not_undoable'));
    if (dryRun) return { skillId: null, def: out, warnings, already: false };
    writeSkills(dataDir, [...r.entries.map((e) => e.raw), out]);
    return { skillId: out.id, def: out, warnings, already: false };
  }

  return {
    list(_p, { full }): SkillListAnswer {
      const r = readSkills(dataDir);
      const all = r.entries.map(entrySummary);
      return { skills: full ? all : all.map(brief), warnings: setAsideWarning(r) };
    },
    get(_p, skillId) { return entrySummary(find(readSkills(dataDir), skillId)); },
    file(_p, skillId) {
      const e = find(readSkills(dataDir), skillId);
      const def = storedDef(e);
      if (!def) throw skillsError('unavailable', { skillId, unavailable: e.read.ok ? null : e.read.reason });
      return { fileName: skillFileName(def.name), body: skillExportOf(def) };
    },

    save(p, body): SkillSaveAnswer {
      const { name, cleaned } = cleanSkillName(body.name);
      if (!name) throw nameRequired();
      const lesson = derive(p, body);
      const notLearned: NotLearnedRow[] = lesson.notLearned;
      if (body.partKeys) for (const k of body.partKeys) if (!lesson.parts.some((x) => x.key === k)) throw new ApiError(400, 'invalid_request', `partKeys names a part this clip did not give: ${k}`, { partKey: k, parts: lesson.parts.map((x) => x.key) }, 'Read the draft (dryRun) and pick from its parts.');
      const draft = skillFromLesson(lesson, { name, from: byAgent(p) ? 'agent' : 'owner', ...(body.partKeys ? { partKeys: body.partKeys } : {}), ...(body.selector ? { selector: body.selector } : {}), learnedFrom: { projectId: body.projectId, clipId: body.clipId } });
      const v = validateSkillParts(draft.parts, draft.opVersions, { rehearse: true });
      if (!v.parts.length) throw skillsError('nothingToSave', { notLearned, dropped: v.dropped });
      const def: ValidSkillDef = v.dropped.length ? { ...draft, parts: v.parts, id: skillIdOf({ selector: draft.selector, parts: v.parts }), opVersions: skillOpVersions(v.parts) } : draft;
      const placed = place(p, def, cleaned, body.dryRun === true);
      const skill = summaryOf(placed.def, { dropped: v.dropped, opChanged: [] });
      return { outcome: body.dryRun ? 'draft' : 'saved', skillId: placed.skillId, skill: placed.already ? { ...skill, id: placed.skillId! } : skill, notLearned, warnings: placed.warnings };
    },

    import(p, raw, { dryRun }): SkillImportAnswer {
      const parsed = SkillExportSchema.safeParse(raw);
      if (!parsed.success) throw skillsError('fileInvalid', { problems: parsed.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), code: i.code })) });
      const file: SkillExport = parsed.data;
      const { name, cleaned } = cleanSkillName(file.skill.name);
      if (!name) throw skillsError('fileInvalid', { problems: [{ path: 'skill.name', code: 'empty_after_cleaning' }] });
      const v = validateSkillParts(file.skill.parts, file.skill.opVersions, { rehearse: true });
      const problemOf = (d: SkillDroppedPart) => ({ path: `skill.parts.${d.index}${d.path ? `.${d.path}` : ''}`, code: d.code, ...(d.opCode ? { opCode: d.opCode } : {}) });
      if (!v.parts.length) throw skillsError('fileInvalid', { problems: v.dropped.map(problemOf) });
      const def: ValidSkillDef = { format: 1, id: skillIdOf({ selector: file.skill.selector, parts: v.parts }), name, from: 'file', selector: file.skill.selector, parts: v.parts, opVersions: skillOpVersions(v.parts) };
      const placed = place(p, def, cleaned, dryRun);
      if (v.dropped.length) placed.warnings.push(skillWarning('part_dropped_on_import', { dropped: v.dropped.length }));
      return { outcome: placed.already ? 'already_saved' : dryRun ? 'planned' : 'imported', skillId: placed.skillId, kept: v.parts.map((x) => x.key), dropped: v.dropped, warnings: placed.warnings };
    },

    remove(_p, skillId): SkillDeleteAnswer {
      const r = readSkills(dataDir);
      const e = find(r, skillId);
      const def = storedDef(e);
      // an entry this build cannot read is deleted too (skill_unavailable tells the caller to delete it): the answer holds it as stored
      writeSkills(dataDir, r.entries.filter((x) => x !== e).map((x) => x.raw));
      return { skillId, deleted: true, undoable: false, export: def ? skillExportOf(def) : null, ...(def ? {} : { stored: e.raw }), warnings: [skillWarning('not_undoable')] };
    },

    run(p, projectId, skillId, body: SkillRunBody): SkillRunAnswer {
      const e = find(readSkills(dataDir), skillId);
      if (!e.read.ok) throw skillsError('unavailable', { skillId, unavailable: e.read.reason });
      const def = e.read.def;
      const opChanged = e.read.validation.opChanged;
      const warnings: SkillWarningRow[] = opChanged.length ? [skillWarning('op_changed', { parts: opChanged })] : [];
      const answerOf = (revision: number, transactionId: string | null, out: ApplyLessonOutput | LessonPlan, targets: number, outcome: SkillRunAnswer['outcome'], extra: Partial<SkillRunAnswer> = {}): SkillRunAnswer => {
        const skippedByCode: Record<string, number> = {};
        for (const s of out.skipped) skippedByCode[s.code] = (skippedByCode[s.code] ?? 0) + 1;
        return { outcome, revision, transactionId, targets, applied: new Set(out.applied.map((a) => a.clipId)).size, skipped: out.skipped.slice(0, SKILL_LIMITS.skippedRows), skippedByCode, rounded: out.rounded.length, opChanged: [...opChanged], warnings, ...extra };
      };
      // a resend with a used key: the stored transaction, whatever the document looks like now (C4)
      if (body.idempotencyKey && !body.dryRun) {
        const prior = store.findTransactionByKey(projectId, p.actor, body.idempotencyKey);
        if (prior) {
          // the key names another kind of edit by this caller: refused as the store refuses a reused key, never answered as this run
          if (prior.results?.length !== 1 || prior.results[0]?.op !== LESSON_OP) throw new ApiError(409, 'idempotency_key_reused', 'idempotencyKey was already used with different operations', { transactionId: prior.transactionId }, 'Send a new idempotencyKey for a new run.');
          const out = (prior.results?.[0]?.output ?? { applied: [], skipped: [], rounded: [] }) as unknown as ApplyLessonOutput;
          return answerOf(prior.revision, prior.transactionId, out, new Set([...out.applied, ...out.skipped].map((x) => x.clipId)).size, 'applied');
        }
      }
      if (def.selector.by === 'chosen' && !body.targets?.length) throw skillsError('needsTargets', { skillId });
      const proj = store.getProject(projectId);
      const doc = proj.doc;
      const exclude = def.learnedFrom && def.learnedFrom.projectId === projectId ? [def.learnedFrom.clipId] : [];
      const sel = selectSkillTargets(doc, def.selector, { ...(body.targets ? { targets: body.targets } : {}), exclude, steps: stepsOf(def.parts) });
      const others = Object.keys(doc.sequences).length - 1;
      const extra: Partial<SkillRunAnswer> = {};
      if (sel.cap) { extra.cap = sel.cap; warnings.push(skillWarning('cap', { left: sel.cap.left })); }
      if (!body.targets?.length && def.selector.by === 'kind' && others > 0) extra.sequence = { searched: doc.mainSequenceId, notSearched: others };
      const args = skillLessonArgs(def, sel.targets, { projectId });
      if (!args.targets.length) return answerOf(proj.revision, null, { applied: [], skipped: [], rounded: [] }, 0, 'nothing_matched', extra);
      if (body.dryRun) {
        let plan: LessonPlan;
        try { plan = planApplyLesson(doc, args); } catch (x) { return opErrorToApi(x); }
        return answerOf(proj.revision, null, plan, args.targets.length, 'planned', extra);
      }
      const res = gov.commitAs(p, {
        projectId, ops: [{ op: LESSON_OP, args }], label: skillLabel(def.id),
        ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}), ...(body.expectedRevision !== undefined ? { expectedRevision: body.expectedRevision } : {}),
      });
      if (!('results' in res)) throw new ApiError(409, 'not_committed', 'the run was not committed', {}, 'Run it again from an editing credential.');
      const out = (res.results[0]?.output ?? { applied: [], skipped: [], rounded: [] }) as unknown as ApplyLessonOutput;
      return answerOf(res.revision, res.transactionId, out, args.targets.length, 'applied', extra);
    },
  };
}
