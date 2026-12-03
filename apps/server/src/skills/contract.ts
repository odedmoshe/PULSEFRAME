/**
 * The server side of «מיומנויות» (wave 8 skills; core skillContract.ts). LEAD-OWNED and frozen after the pre-pass: the route table,
 * the MCP tool names, the runtime interface W2 builds (runtime.ts; routes.ts calls it), the error helper and the not-built runtime.
 *
 * RULES (skills-verify C1–C11, decisions "skills («מיומנויות»)", ADR-0036; no new gate):
 * - read (list, one, file): any credential with observe. save / import / delete: scope edit, then `skillsOwner` (actsAsOwner; OPEN_GATES
 *   SK1): open mode passes every stamped editing agent, guarded mode only the owner's own session (403 owner_required, C10 wording).
 * - run: scope edit, the project (governance 'edit'), then the EXISTING lesson rule up front (lessons/guard.ts assertOwnerAppliesLessons
 *   with an apply_lesson call: open passes, guarded agent 403 lesson_owner_only, a propose credential refused in both modes), so a dry
 *   run answers the same as a commit. The commit itself is Governance.commitAs({ops:[{op:'apply_lesson', args}], label:
 *   skillLabel(id), idempotencyKey, expectedRevision}) — one ordinary transaction, one undo.
 * - save derives ON THE SERVER, never from client parts (C7): edits 'owner' = deriveLessonFor's rows (user:local); edits 'mine' =
 *   lessons/routes.ts readLessonRows(…, {floor: agent_runs.start_revision}) for a run actor (agent:run_…), the normal window for any
 *   other caller, then core deriveLesson(doc, rows, clipId, principal.actor) (C2: one function, no distiller).
 * - import is the one untrusted door (C7): ≤ SKILL_LIMITS.fileBytes, SkillExportSchema, validateSkillParts with the rehearsal mandatory.
 * - deleting is not undoable (not an op): the answer is SkillDeleteAnswer with the export and the `not_undoable` warning (C9).
 * - the store (W2 store.ts): <dataDir>/skills.json (core SKILLS_FILE), set-aside of an unreadable file, fsync, unknown entries kept.
 */
import type { Context, Hono } from 'hono';
import { SKILL_API, type SkillApiKey, type SkillDeleteAnswer, type SkillFull, type SkillImportAnswer, type SkillListAnswer, type SkillRunAnswer, type SkillRunBody, type SkillSaveAnswer, type SkillSaveBody } from '@pulseframe/core';
import type { Scope } from '../auth.ts';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';

/** Every skills route, as Hono registers it (peopleSurfaces.ts classifies each; openapi.ts documents each). */
export const SKILLS_ROUTES = [
  'GET /api/v1/skills',
  'GET /api/v1/skills/:skillId',
  'POST /api/v1/skills',
  'DELETE /api/v1/skills/:skillId',
  'GET /api/v1/skills/:skillId/file',
  'POST /api/v1/skills/import',
  'POST /api/v1/projects/:id/skills/:skillId/run',
] as const;
/** The MCP tools (mcp.ts through routes.ts createSkillsService; core SKILL_MCP_TOOLS). */
export { SKILL_MCP_TOOLS as SKILLS_MCP_TOOLS } from '@pulseframe/core';

/** What W2 builds (runtime.ts). Every method runs AFTER routes.ts's checks; the body is already parsed with the core schemas. */
export interface SkillsRuntime {
  list(p: Principal, opts: { full: boolean }): SkillListAnswer;
  get(p: Principal, skillId: string): SkillFull;
  save(p: Principal, body: SkillSaveBody): SkillSaveAnswer;
  remove(p: Principal, skillId: string): SkillDeleteAnswer;
  /** the export file (SkillExport) and its file name */
  file(p: Principal, skillId: string): { fileName: string; body: unknown };
  /** `raw` is the untrusted file JSON (size already checked against SKILL_LIMITS.fileBytes) */
  import(p: Principal, raw: unknown, opts: { dryRun: boolean }): SkillImportAnswer;
  run(p: Principal, projectId: string, skillId: string, body: SkillRunBody): SkillRunAnswer;
}
export interface SkillsDeps { store: Store; gov: Governance }

export function skillsError(key: SkillApiKey, details: Record<string, unknown> = {}): ApiError {
  const r = SKILL_API[key];
  return new ApiError(r.status, r.code, r.message, details, r.hint);
}
const notBuilt = (): never => { throw skillsError('notBuilt'); };
/** Answers 501 skills_not_built for every method (until W2's runtime.ts replaces it). */
export const notBuiltSkillsRuntime: SkillsRuntime = { list: notBuilt, get: notBuilt, save: notBuilt, remove: notBuilt, file: notBuilt, import: notBuilt, run: notBuilt };

export type SkillsEnv = { Variables: { principal: Principal } };
export type SkillsApp = Hono<SkillsEnv>;
export interface SkillsRouteDeps extends SkillsDeps {
  need: (c: Context<SkillsEnv>, scope: Scope) => Principal;
  /** absent = runtime.ts createSkillsRuntime(deps) */
  runtime?: SkillsRuntime;
}
