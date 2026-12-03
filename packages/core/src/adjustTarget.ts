/**
 * An effect clip limited to one clip follows that clip when an edit divides it (audit 2026-12-02, decision D2; schema.ts
 * StoredAdjustmentTargetSchema). Each edit that makes a new part of a clip calls addTargetPart beside copyOverrides (not
 * duplicate_clips: a copy is another clip, not a part).
 */
import type { ProjectDocument, StoredAdjustmentTarget } from './schema.ts';

/** The clip ids a target names ([] for a track target). */
export const targetClipIds = (t: StoredAdjustmentTarget): readonly string[] => ('clipId' in t ? [t.clipId] : 'clipIds' in t ? t.clipIds : []);
/** True when the target names clip `id`. */
export const targetsClip = (t: StoredAdjustmentTarget, id: string): boolean => targetClipIds(t).includes(id);
/** `partId` is a new part of clip `fromId`: every effect clip limited to `fromId` now acts on `partId` too. */
export function addTargetPart(d: ProjectDocument, fromId: string, partId: string): string[] {
  const changed: string[] = [];
  for (const seq of Object.values(d.sequences)) for (const track of seq.tracks) for (const c of track.clips) {
    if (c.type !== 'adjustment' || !c.target || !targetsClip(c.target, fromId) || targetsClip(c.target, partId)) continue;
    const ids = [...targetClipIds(c.target)];
    ids.splice(ids.indexOf(fromId) + 1, 0, partId);
    c.target = { clipIds: ids };
    changed.push(c.id);
  }
  return changed;
}
