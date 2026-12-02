/**
 * The dashed outline of a subject shape on the program monitor (wave 8 behind; behind-plan.md §3.6). While a picture with a subject,
 * or a title or drawing with `behind`, is selected: the outline of each subject under it at the playhead, drawn from the evaluator's
 * resolved subject placed with engine placedOutline (the geometry the coverage rasterises), in physical coordinates (dir=ltr),
 * pointer-events none, aria-hidden (the Place and Mask blocks say the same in words). Nothing is drawn for an inactive subject (lost
 * tracking: the title is in front there), and nothing until the evaluator resolves subjects (BEHIND_GRAPH_BUILT).
 */
import { useRef } from 'react';
import { findClip } from '@pulseframe/core';
import { BEHIND_GRAPH_BUILT, placedOutline } from '@pulseframe/engine';
import { useEditorState } from '../store.ts';
import { BEHIND_UI_BUILT } from './BehindSection.tsx';
import { BEHIND_TESTIDS as ID } from './behind.testids.ts';
import { contentBoxOf, targetOf, underView } from './behind.logic.ts';
import { useOverlayRect } from './useOverlayRect.ts';
import './behind.css';

export function SubjectOutline(props: { canvas: HTMLCanvasElement | null }) {
  const { editor, state } = useEditorState();
  const root = useRef<HTMLDivElement>(null);
  const doc = state.doc;
  const id = state.selection.length === 1 ? state.selection[0]! : null;
  const sel = doc && id ? findClip(doc, id)?.clip : undefined;
  const on = BEHIND_UI_BUILT && BEHIND_GRAPH_BUILT && !!sel;
  const rect = useOverlayRect(props.canvas, root, on);
  const shell = <div className="bh-clip" aria-hidden="true"><div ref={root} className="bh-root" dir="ltr" style={{ display: 'none' }} /></div>;
  if (!on || !doc || !sel || !props.canvas) return shell;
  // the pictures whose subject is shown: the selected picture itself, or those under a selected title or drawing
  const pictures: string[] = [];
  if (sel.type === 'media' && sel.subject) pictures.push(sel.id);
  else if ((sel.type === 'text' || sel.type === 'drawn') && sel.behind) {
    const at = editor.layerAt(sel.id);
    if (at) pictures.push(...underView(doc, at.graph, sel.id, true).withSubject.map((u) => u.layer.clipId));
  }
  const shapes = pictures.flatMap((pid) => {
    const at = editor.layerAt(pid);
    const t = targetOf(at);
    const l = at?.layer;
    if (!t || !l || (l.kind !== 'video' && l.kind !== 'image') || !l.subject || !l.subject.active || !l.subject.polygon.length) return [];
    return [{ pid, pts: placedOutline(l.subject, contentBoxOf(t)), W: t.frame.W, H: t.frame.H }];
  });
  if (!shapes.length) return shell;
  return (
    <div className="bh-clip" aria-hidden="true">
      <div ref={root} className="bh-root" dir="ltr" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}>
        {shapes.map((s) => (
          <svg key={s.pid} className="bh-svg" viewBox={`0 0 ${s.W} ${s.H}`} preserveAspectRatio="none" data-testid={ID.outline} data-clip-id={s.pid}>
            <polygon className="bh-shape" points={s.pts.map(([x, y]) => `${x},${y}`).join(' ')} />
          </svg>
        ))}
      </div>
    </div>
  );
}
