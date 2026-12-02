/**
 * The row of the format view «עקבו אחרי הדמות · לחצו על הדמות · כמה קרוב» (wave 8 subject). Mounted by ONE pre-pass line in StageHeader
 * StageTools after the format prism, rendering nothing until SUBJECT_UI_BUILT (no dead button). Shown only while a format is viewed.
 * «עקבו אחרי הדמות» asks the plan route (read-only) and commits `operations` as ONE editor.commit (one undo). The framing is a rule of thumb
 * worked out by the planner; nobody has looked at it (subject.unseen). «לחצו על הדמות» opens the existing track picker on the MASTER view
 * (the format's crop may hide the subject, verifier C11) and says so. No keyboard focus is moved in a later task.
 */
import { useState, type ReactElement } from 'react';
import * as T from '@pulseframe/time';
import { FORMAT_FRAMING, findClip, type FormatReframePlanView } from '@pulseframe/core';
import { useEditorState } from '../store.ts';
import { followSubject } from './follow.ts';
import { subjectT } from './subject.strings.ts';
import { SUBJECT_TESTIDS as TID } from './subject.testids.ts';
import './subject.css';

export type SubjectPhase = 'idle' | 'planning' | 'done' | 'refused';
/** One clip of the list under the row: why it was left in the centre or skipped (words of subject.warn.<code>). */
export interface CentredRow { clipId: string; codes: string[] }

/** The clips that did not get a following framing, or carry a note: every warning, and every shot that stayed centred without one. */
export function centredRows(plan: Pick<FormatReframePlanView, 'shots' | 'warnings'>): CentredRow[] {
  const rows = new Map<string, string[]>();
  for (const w of plan.warnings) rows.set(w.clipId, [...(rows.get(w.clipId) ?? []), w.code]);
  for (const s of plan.shots) if (s.source === 'centre' && !rows.has(s.clipId)) rows.set(s.clipId, ['clip_centred']);
  return [...rows].map(([clipId, codes]) => ({ clipId, codes }));
}
/** «המסגור עוקב בקליפים: N»: the clips whose subject came from a track and that got at least one key. */
export const followedCount = (plan: Pick<FormatReframePlanView, 'shots'>): number => plan.shots.filter((s) => s.source === 'track' && s.xKeys + s.yKeys > 0).length;

export function SubjectRow(): ReactElement | null {
  const { editor, state } = useEditorState();
  const [percent, setPercent] = useState<number>(Math.round(FORMAT_FRAMING.default * 100));
  const [phase, setPhase] = useState<SubjectPhase>('idle');
  const [plan, setPlan] = useState<FormatReframePlanView | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [unseenShown, setUnseenShown] = useState(true);
  const variantId = state.viewVariantId;
  const doc = state.doc;
  if (!variantId || !doc) return null;
  const s = subjectT(state.lang);
  const sel = editor.selected;
  const pickable = !!sel && sel.clip.type === 'media' && sel.track.kind === 'video';

  // not `disabled` while planning: a disabled button drops the keyboard focus to the page (proof:subject check 15); follow() ignores a second press
  const follow = async () => {
    if (phase === 'planning') return;
    setPhase('planning'); setRefusal(null);
    const body = { framing: percent / 100, ...(state.activeSequenceId ? { sequenceId: state.activeSequenceId } : {}) };
    const r = await followSubject(editor, { projectId: doc.id, variantId, body });
    setPlan(r.plan); setPhase(r.phase); setRefusal(r.refusal ? s('subject.inParts') : null);
    if (r.phase === 'done') setUnseenShown(true);
  };
  const pick = () => {
    if (!sel || !pickable) return;
    editor.setViewVariant(null); // the picker works on the whole picture of the main view
    editor.openPicker('point', sel.clip.id);
  };
  const jump = (clipId: string) => {
    const f = state.doc ? findClip(state.doc, clipId) : undefined;
    if (!f) return;
    editor.select(clipId);
    editor.seek(T.frameIndexAt(f.clip.start, editor.rate));
  };
  const rows = plan ? centredRows(plan) : [];
  const at = (clipId: string) => { const f = findClip(doc, clipId); return f ? T.toTimecode(f.clip.start, editor.rate) : clipId; };

  return (
    // the row sits in the transport, which is dir="ltr" (Transport.tsx); its words and its order follow the interface language, as the
    // ride bar and the beat word do (proof:subject check 15 found it laid out left to right in Hebrew)
    <div className="subject-row" role="group" aria-label={s('subject.follow')} data-testid={TID.row} data-state={phase} dir={state.lang === 'he' ? 'rtl' : 'ltr'}>
      <button type="button" className="ghost" data-testid={TID.follow} aria-busy={phase === 'planning' || undefined} aria-disabled={phase === 'planning' || undefined} onClick={() => void follow()}>{s('subject.follow')}</button>
      <button type="button" className="ghost" data-testid={TID.pick} disabled={!pickable} title={s('subject.pickOnMaster')} onClick={pick}>{s('subject.pick')}</button>
      <label className="subject-framing">
        <span>{s('subject.framingValue', { n: percent })}</span>
        <input type="range" min={Math.round(FORMAT_FRAMING.min * 100)} max={Math.round(FORMAT_FRAMING.max * 100)} step={5} value={percent} data-testid={TID.framing} aria-label={s('subject.framing')}
          onChange={(e) => setPercent(Number(e.target.value))} />
      </label>
      <span className="subject-status" role="status" aria-live="polite">
        {phase === 'planning' && s('subject.planning')}
      </span>
      {refusal && <span className="subject-refused" role="alert">{refusal}</span>}
      {phase === 'done' && plan && (
        <div className="subject-panel" data-testid={TID.result}>
          <p>{s('subject.done', { n: followedCount(plan) })}</p>
          {unseenShown && (
            <p data-testid={TID.unseen}>{s('subject.unseen')}{' '}
              <button type="button" className="ghost" aria-label={s('subject.unseen')} onClick={() => setUnseenShown(false)}>×</button></p>
          )}
          {rows.length > 0 && (
            <>
              <p>{s('subject.centredList', { n: rows.length })}</p>
              <ul data-testid={TID.centred}>
                {rows.map((r) => (
                  <li key={r.clipId} data-testid={TID.centredRow(r.clipId)}>
                    <span>{r.codes.map((c) => s(`subject.warn.${c}`)).join('; ')}</span>
                    <button type="button" className="ghost" onClick={() => jump(r.clipId)}>{at(r.clipId)}</button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
