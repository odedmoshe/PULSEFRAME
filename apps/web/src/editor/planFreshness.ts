/**
 * Whether a plan, preview or measurement made at revision `planned` is out of date now (sweep 3 round 3, 2026-12-02).
 *
 * The server's rule (ADR-0043 second amendment, apps/server/src/store.ts strict mode): an edit planned at a revision is still good
 * when the project moved on ONLY by background commits — an import that finished on its own, the automatic «מה יש בקליפ» analysis
 * of a just-imported video — and the store itself checks that the edit lands exactly as planned. A panel that compared revisions
 * by hand told the creator "the project changed" (and refused to apply) whenever such an analysis landed, which right after an
 * import is most of the time. Every such check in apps/web/src goes through here (planFreshness.guard.test.ts), and the apply
 * itself sends the planned revision (commitExact or the route's expectedRevision), so the server still has the last word.
 *
 * A revision the editor has not seen in its activity list (the last 50 events) counts as an edit: unknown is stale.
 */
import type { RevisionEvent } from '../api.ts';

export function movedOnlyByBackground(activity: readonly Pick<RevisionEvent, 'revision' | 'kind'>[], planned: number, current: number): boolean {
  if (current === planned) return true;
  if (current < planned) return false;
  for (let r = planned + 1; r <= current; r++) {
    const e = activity.find((x) => x.revision === r);
    if (!e || e.kind !== 'background') return false;
  }
  return true;
}
/** True when something other than background commits happened since `planned` (or the editor cannot tell). */
export function planStale(state: { activity: readonly Pick<RevisionEvent, 'revision' | 'kind'>[]; revision: number }, planned: number): boolean {
  return !movedOnlyByBackground(state.activity, planned, state.revision);
}
