/**
 * «מאחורי הדמות» in the Place tab of a title or drawing (wave 8 behind; behind-plan.md §3.6). The toggle (aria-pressed;
 * set_clip_behind), the pictures it passes behind at the playhead, «סמנו את הדמות» when no picture under it has a subject (the drawing
 * mode on the topmost picture below, with this clip as the title: Enter commits ONE [set_clip_subject, set_clip_behind], one undo),
 * and the state lines (no subject — C16's wording —, transition, covered, track lost, masked), each with its data-state. The lines say
 * what the evaluator drew on this frame (the one evaluator: ADR-0005); nothing here looks at a picture.
 * InspectorObject.tsx mounts the block only when BEHIND_UI_BUILT && BEHIND_GRAPH_BUILT && BEHIND_COVERAGE_BUILT.
 */
import { findClip, type DrawnClip, type TextClip } from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import { behindStrings } from './behind.strings.ts';
import { BEHIND_TESTIDS as ID } from './behind.testids.ts';
import { behindClipIds, boxOfPolygon, maskBox, underView, type BehindState } from './behind.logic.ts';
import './behind.css';

/** True once W3 has built the Place and Mask blocks, the picker and the outline. */
export const BEHIND_UI_BUILT = true;

const fmt = (b: { x0: number; y0: number; x1: number; y1: number } | null) => (b ? `x ${b.x0.toFixed(2)}…${b.x1.toFixed(2)}, y ${b.y0.toFixed(2)}…${b.y1.toFixed(2)}` : '-');

export function BehindSection({ clip }: { clip: TextClip | DrawnClip }) {
  const { editor, state } = useEditorState();
  const S = behindStrings(state.lang);
  const doc = state.doc;
  if (!doc) return null;
  const found = findClip(doc, clip.id);
  const live = found && (found.clip.type === 'text' || found.clip.type === 'drawn') ? found.clip : clip;
  const locked = !!found?.track.locked;
  const on = !!live.behind;
  const at = editor.layerAt(live.id);
  const graph = at?.graph ?? null;
  const view = underView(doc, graph, live.id, on);
  const names = behindClipIds(graph, view, live.id);
  const topmost = view.topmost;

  const open = () => { if (topmost) editor.openSubjectPicker(topmost.layer.clipId, 'polygon', [live.id]); };
  const toggle = () => {
    // behind with no subject marked below: the one two-op commit of the drawing mode (a plain toggle would change nothing on the picture)
    if (!on && view.states.includes('no-subject') && topmost) { open(); return; }
    void editor.commit([{ op: 'set_clip_behind', args: { clipIds: [live.id], behind: !on } }], on ? 'Bring the title in front' : 'Title behind the subject');
  };
  const line = (st: BehindState) => {
    const text = st === 'no-subject' ? S.noSubject : st === 'transition' ? S.inTransition : st === 'covered' ? S.covered : st === 'track-lost' ? S.trackLost : S.masked;
    const extra = st === 'masked' ? view.active.filter((u) => u.layer.subject).map((u) => S.boxCompare(fmt(boxOfPolygon(u.layer.subject!.polygon)), fmt(maskBox(u.layer)))).join(' ') : '';
    return <p key={st} className="bh-state" role="status" data-testid={ID.state} data-state={st}>{text}{extra && <><br /><span className="muted">{extra}</span></>}</p>;
  };
  return (
    <div className="fields" data-testid={ID.section} data-behind={on ? 'true' : 'false'}>
      <button type="button" className={on ? 'ghost' : 'primary'} aria-pressed={on} disabled={locked} data-testid={ID.toggle} onClick={toggle}>{on ? S.front : S.name}</button>
      {on && names.length > 0 && <p className="bh-state" role="status" data-testid={ID.under} data-count={names.length}>{S.behindOf(names.length)}</p>}
      {view.states.map(line)}
      {view.states.includes('no-subject') && topmost && <button type="button" className="ghost" disabled={locked} data-testid={ID.markOpen} onClick={open}>{S.mark}</button>}
      {(on || view.withSubject.length > 0) && <p className="bh-honesty" data-testid={ID.honesty}>{S.edges}</p>}
    </div>
  );
}
