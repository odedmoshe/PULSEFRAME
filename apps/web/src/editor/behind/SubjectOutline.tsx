/**
 * The dashed outline of a subject shape on the program monitor (wave 8 behind; behind-plan.md §3.6). Lead pre-pass: mounted in
 * App.tsx beside the canvas handles; renders nothing until BEHIND_UI_BUILT. W3 builds it: while a picture with a subject, or a title
 * or drawing with `behind`, is selected, the outline of each subject under it at the playhead, drawn from the engine's resolved
 * subject placed with engine placedOutline (the same geometry the coverage rasterises), physical coordinates, dir=ltr, pointer-events
 * none, aria-hidden (the Place and Mask blocks say the same in words). Nothing is drawn for an inactive subject (lost tracking).
 */
import { useEditorState } from '../store.ts';
import { BEHIND_UI_BUILT } from './BehindSection.tsx';

export function SubjectOutline(props: { canvas: HTMLCanvasElement | null }) {
  const { state } = useEditorState();
  void props;
  if (!BEHIND_UI_BUILT || !state.doc) return null;
  return null;
}
