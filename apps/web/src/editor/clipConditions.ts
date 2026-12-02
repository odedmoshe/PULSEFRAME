/**
 * Standing conditions of clips, computed from the document (never stored) for a marker on the clip in the timeline (journey audit
 * 2026-12-02, round 3). Today: a transition short on handle (core transitionHandleWarnings over every clip): the previous clip's last
 * picture holds still for part of the transition. Each condition carries its sentence with the next step, in both languages.
 */
import { TRANSITION_HANDLE_WARNING, transitionHandleWarnings, type ProjectDocument } from '@pulseframe/core';

export interface ClipCondition { code: string; text: { he: string; en: string } }
export function clipConditions(doc: ProjectDocument): Map<string, ClipCondition[]> {
  const all = Object.values(doc.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips.map((c) => c.id)));
  const out = new Map<string, ClipCondition[]>();
  for (const w of transitionHandleWarnings(doc, all)) {
    const list = out.get(w.clipId) ?? [];
    if (!list.some((x) => x.code === w.code)) list.push({ code: w.code, text: { he: TRANSITION_HANDLE_WARNING.he, en: TRANSITION_HANDLE_WARNING.en } });
    out.set(w.clipId, list);
  }
  return out;
}
