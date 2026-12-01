/**
 * The live picture of an UNCOMMITTED grade (wave 8 grade, grade-verify C3): the document the player draws while a curve point or a
 * grade slider moves — the same evaluate + compositor, nothing saved or sent (ADR-0025 decision 1's picture-only document, the
 * previewStabilise precedent, store.ts). editor.previewGrade(clipId, preview) calls this; previewGrade(clipId, null) shows the
 * document again. Used by the curve graph AND by the grade's sliders (GradeRow in InspectorObject.tsx), at most once per animation
 * frame, committing once on release/keyup, then previewGrade(id, null) AFTER the commit resolves (the stabilise order, so the picture
 * does not jump back).
 * gradePreviewDoc is pure; the store's previewGrade hands its result to player.setPictureDoc.
 */
import { canonicalGradeCurves, effectParams, effectSlot, type Clip, type EffectInstance, type GradeCurves, type ProjectDocument } from '@pulseframe/core';
import type { GradeParams } from '@pulseframe/engine';

export interface GradePreview {
  /** The curves to show: a value replaces the grade's curves, null shows the grade without curves; absent keeps the stored ones. */
  curves?: GradeCurves | null;
  /** Slider values to show over the stored ones (the others stay as stored). */
  params?: Partial<GradeParams>;
}

/**
 * W2: a copy of `doc` in which only the path to `clipId` is copied (sequences → tracks → clips, as previewStabilise does; the
 * document can hold tens of thousands of camera samples) and the clip's FIRST color.grade instance is replaced by one with
 * `preview` applied — the instance set_grade_curves / set_colour_grade would write (same id). When the clip has no grade, a neutral
 * one is added in memory where effectSlot puts it (after a time effect). A clip that is not a picture, title or adjustment clip, or
 * not found, gives `doc` itself. Pure: `doc` is never changed.
 */
export function gradePreviewDoc(doc: ProjectDocument, clipId: string, preview: GradePreview): ProjectDocument {
  let found = false;
  const sequences = Object.fromEntries(Object.entries(doc.sequences).map(([id, seq]) => {
    if (!seq.tracks.some((t) => t.clips.some((c) => c.id === clipId))) return [id, seq];
    return [id, { ...seq, tracks: seq.tracks.map((t) => {
      if (!t.clips.some((c) => c.id === clipId)) return t;
      return { ...t, clips: t.clips.map((c) => {
        if (c.id !== clipId || c.type === 'caption' || t.kind === 'audio') return c;
        found = true;
        return withGrade(c, preview);
      }) };
    }) }];
  }));
  return found ? { ...doc, sequences } : doc;
}

function withGrade(clip: Clip, preview: GradePreview): Clip {
  const list = [...(clip.effects ?? [])];
  const at = list.findIndex((e) => e.type === 'color.grade');
  const old = at >= 0 ? list[at]! : undefined;
  const { curves: oldCurves, ...rest } = old ?? ({ id: 'grade-preview', type: 'color.grade', enabled: true, params: effectParams('color.grade', {}) } as EffectInstance);
  const curves = preview.curves === undefined ? oldCurves : preview.curves === null ? undefined : canonicalGradeCurves(preview.curves) ?? undefined;
  const next: EffectInstance = { ...rest, enabled: true, params: { ...rest.params, ...(preview.params ?? {}) }, ...(curves ? { curves } : {}) };
  if (at >= 0) list[at] = next; else list.splice(effectSlot(list, 'color.grade', 0), 0, next);
  return { ...clip, effects: list } as Clip;
}
