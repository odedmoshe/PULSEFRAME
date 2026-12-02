/**
 * «למדו אותי פעם אחת» on the server (wave 8 teach). BUILDER W2 (opus) owns this file after the pre-pass.
 * GET /api/v1/projects/:id/clips/:clipId/lesson — the lesson of one clip from the owner's own recent edits (core deriveLesson).
 * WHO (ADR-0036, A13 policy gate): in OPEN server mode (the default) the owner's session and every agent the server stamped open
 * (an editing grant, the built-in agent token) derive; the MCP tool derive_lesson calls this same function. In GUARDED mode only the
 * owner's own session derives; every other credential gets 403 owner_required before the clip is looked at. Either way the rows
 * learned are the owner's ("user:local"): an agent's own edits are passed over. Saving a lesson is the skills track's
 * (wave 8 «מיומנויות», apps/server/src/skills/*, core skillContract.ts): it reuses assertLessonCaller, lessonScanIds and readLessonRows
 * (with `floor` for an agent's own edits since its run started, skills-verify C2/C11); this route is unchanged.
 * Checks in order: the project may be read (gov.assertMayAct observe), actsAsOwner, the clip exists (404 not_found, own property
 * through findClip), then 501 teach_not_built while a flag is false. `history_start` from core becomes `scan_limit` here when the
 * scan was cut at LESSON_LIMITS.scanRows (core cannot see that).
 *
 * THE SCAN (teach-verify C3, "C-cost"), for W2:
 *  1. ids = the clip and its linked partners in the CURRENT document (core partnersOf).
 *  2. SELECT id, revision, actor, kind, label, request_id, undoes, undone_by, ops, result FROM transactions WHERE project_id = ?
 *     AND revision > (current − LESSON_LIMITS.scanRows) AND (instr(ops, '"<id1>"') > 0 OR …) ORDER BY revision DESC — the small ops
 *     column only; never json_each over `changes` (which holds whole entity states).
 *  3. Read `changes` only for the rows that passed, for the before states and the creation stop (SELECT changes … WHERE id IN …).
 *  4. deriveLesson(doc, rows, clipId, 'user:local') — the window (stops, undone rows, caps) is core's; the route adds projectId.
 *  Built (W2): step 2 also matches `instr(result, '"<id>"')` — the row's own answer (affectedIds, the ids it made), small beside
 *  `changes` — because the row that MADE the clip (add_clip, a split, a template or planner run) does not name it in its ops, and
 *  without it the window could never say `created` or `template` for a clip made by a run. The second SELECT goes by revision
 *  (the primary key), never by id (no index). `scanned` is the count of rows in the range (the PK range, no column read).
 *  The answer holds no words of the clip (proof check 2 plants a word and searches the whole answer) and is never cached across
 *  revisions; the chip refetches after a revision event that names the clip, debounced (W3).
 */
import { deriveLesson, findClip, LESSON_API_REFUSALS, LESSON_LIMITS, LESSON_OPS_BUILT, partnersOf, type DerivedLessonView, type LessonTxRow } from '@pulseframe/core';
import type { Governance, Principal } from '../governance.ts';
import { ApiError, type Store } from '../store.ts';
import { actsAsOwner } from '../autonomy.ts';

/** True once W2 has built the body below. */
export const LESSON_SERVER_BUILT: boolean = true;

const A = LESSON_API_REFUSALS;
export const lessonApiError = (key: 'notBuilt' | 'ownerRequired') => new ApiError(A[key].status, A[key].code, A[key].message(), {}, A[key].hint);

/** The first checks of the derive route (complete). Throws ApiError 403 / 404 (and the project's own 403 / 404). */
export function assertLessonCaller(store: Store, gov: Governance, principal: Principal, projectId: string, clipId: string): void {
  gov.assertMayAct(principal, projectId, 'observe');
  if (!actsAsOwner(principal)) throw lessonApiError('ownerRequired'); // the owner's browser session (http.ts owner(); auth.ts makes no other user session)
  if (!findClip(store.getProject(projectId).doc, clipId)) throw new ApiError(A.clipNotFound.status, A.clipNotFound.code, A.clipNotFound.message(clipId), { clipId }, A.clipNotFound.hint);
}

/** The ids the scan looks for: the clip and its linked partners in the CURRENT document (step 1). */
export function lessonScanIds(store: Store, projectId: string, clipId: string): string[] {
  const doc = store.getProject(projectId).doc;
  const f = findClip(doc, clipId);
  return f ? [clipId, ...partnersOf(doc, f.clip).map((p) => p.clip.id)] : [clipId];
}

const parse = <T>(text: string | null | undefined, fallback: T): T => { if (text == null) return fallback; try { return JSON.parse(text) as T; } catch { return fallback; } };
/** `"<id>"` as it stands in a JSON column (ids are plain ASCII, so JSON.stringify writes them as they are). */
const quoted = (id: string) => JSON.stringify(id);

/**
 * The rows the deriver reads (THE SCAN above, steps 1–3): newest first, at most LESSON_LIMITS.scanRows read, pre-filtered on ops
 * (and the row's small answer, see the header). `scanned` is how many rows the SELECT of step 2 covered (the window reports it).
 * `opts.floor` (skills): read rows with revision > floor instead of the newest LESSON_LIMITS.scanRows (an agent run's start_revision).
 */
export function readLessonRows(store: Store, projectId: string, ids: readonly string[], revision: number, opts: { floor?: number } = {}): { rows: LessonTxRow[]; scanned: number } {
  const floor = opts.floor !== undefined ? Math.max(0, Math.min(opts.floor, revision)) : Math.max(0, revision - LESSON_LIMITS.scanRows);
  const scanned = (store.db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE project_id = ? AND revision > ? AND revision <= ?').get(projectId, floor, revision) as { n: number }).n;
  const want = [...new Set(ids)].filter((x) => x.length > 0);
  if (!want.length) return { rows: [], scanned };
  const match = want.map(() => '(instr(ops, ?) > 0 OR instr(result, ?) > 0)').join(' OR ');
  const head = store.db.prepare(`SELECT id, revision, actor, kind, label, request_id, undoes, undone_by, ops, result FROM transactions WHERE project_id = ? AND revision > ? AND revision <= ? AND (${match}) ORDER BY revision DESC`)
    .all(projectId, floor, revision, ...want.flatMap((x) => [quoted(x), quoted(x)])) as { id: string; revision: number; actor: string; kind: string; label: string | null; request_id: string | null; undoes: string | null; undone_by: string | null; ops: string; result: string }[];
  if (!head.length) return { rows: [], scanned };
  // step 3: `changes` only for the rows that passed, by revision (the primary key); in chunks under SQLite's bound-parameter limit
  const changesOf = new Map<number, LessonTxRow['changes']>();
  for (let i = 0; i < head.length; i += 500) {
    const part = head.slice(i, i + 500).map((r) => r.revision);
    const got = store.db.prepare(`SELECT revision, changes FROM transactions WHERE project_id = ? AND revision IN (${part.map(() => '?').join(',')})`).all(projectId, ...part) as { revision: number; changes: string }[];
    for (const g of got) changesOf.set(g.revision, parse(g.changes, []));
  }
  const rows: LessonTxRow[] = head.map((r) => {
    const result = parse<{ results?: LessonTxRow['results'] }>(r.result, {});
    return {
      id: r.id, revision: r.revision, actor: r.actor, kind: r.kind, label: r.label, requestId: r.request_id, undoes: r.undoes, undoneBy: r.undone_by,
      ops: parse(r.ops, []), results: Array.isArray(result.results) ? result.results : [], changes: changesOf.get(r.revision) ?? [],
    };
  });
  return { rows, scanned };
}

/** GET …/clips/:clipId/lesson (and the MCP tool derive_lesson, which calls this same function). */
export function deriveLessonFor(store: Store, gov: Governance, principal: Principal, projectId: string, clipId: string): DerivedLessonView {
  assertLessonCaller(store, gov, principal, projectId, clipId);
  if (!LESSON_OPS_BUILT || !LESSON_SERVER_BUILT) throw lessonApiError('notBuilt');
  const p = store.getProject(projectId);
  const { rows, scanned } = readLessonRows(store, projectId, lessonScanIds(store, projectId, clipId), p.revision);
  const lesson = deriveLesson(p.doc, rows, clipId, 'user:local');
  // The deriver sees only the rows; the route knows whether the read stopped at the scan bound rather than at the first row of history.
  const cut = p.revision > LESSON_LIMITS.scanRows;
  const stop = lesson.window.stop === 'history_start' && cut ? 'scan_limit' : lesson.window.stop;
  return { projectId, ...lesson, revision: p.revision, window: { ...lesson.window, stop, scannedRows: scanned } };
}
