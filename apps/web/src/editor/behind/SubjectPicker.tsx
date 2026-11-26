/**
 * «סמנו את הדמות» — the drawing mode on the program monitor (wave 8 behind; behind-plan.md §3.6). Lead pre-pass: mounted in App.tsx
 * beside TrackPicker; renders nothing while editor state `subjectPicker` is null or BEHIND_UI_BUILT is false. W3 builds it modelled
 * on TrackPicker.tsx (the same measured rect, physical left/top geometry, dir=ltr, steady-aware placement from editor.layerAt):
 *  - ellipse and rectangle: drag; polygon: click to add a point (at most 32), Backspace removes the last, Enter finishes (at least 3:
 *    tooFew otherwise), Escape cancels WITHOUT a commit;
 *  - keyboard path (the a11y audit needs it): arrows move a cursor one frame pixel (Shift: ten), Space adds a point, Enter finishes;
 *    each point is announced in a live region («נקודה 3»); focus is never moved in a later task (deferredFocus rule);
 *  - the points go to layer units of the picture's own source space at the source frame shown (layer.sourceFrameIndex), divided by
 *    the region track's k on that frame when the shape follows one (core subject.ts); ellipse/rect as centre and size, polygon as
 *    points only (the op works out its box, C12);
 *  - Enter: ONE editor.commit([set_clip_subject, …(titleClipIds.length ? [set_clip_behind] : [])]), then closeSubjectPicker;
 *  - the instruction line and «הקצוות הם הצורה שציירתם, לא זיהוי של הדמות» are shown while drawing; for a tracked shape also the
 *    moves line (a shape only moves, and scales with a region track, never turns: C5).
 */
import { useEditorState } from '../store.ts';
import { BEHIND_UI_BUILT } from './BehindSection.tsx';

export function SubjectPicker(props: { canvas: HTMLCanvasElement | null }) {
  const { state } = useEditorState();
  void props;
  if (!BEHIND_UI_BUILT || !state.subjectPicker) return null;
  return null;
}
