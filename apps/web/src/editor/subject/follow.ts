/**
 * What «עקבו אחרי הדמות» does when pressed (wave 8 subject), apart from the React row so it can be tested with the real Editor: ask the plan
 * route, commit its operations as ONE editor.commit (one undo), and say what happened. The planner's numbers are a rule of thumb that nobody
 * has looked at; nothing here calls the framing good.
 */
import { findClip, MAX_FORMAT_PLAN_OPS, type FormatReframeBody, type FormatReframePlanView } from '@pulseframe/core';
import { ApiFailure } from '../../api.ts';
import type { Editor } from '../store.ts';
import { subjectApi } from './subjectApi.ts';

export type FollowResult =
  | { phase: 'done'; plan: FormatReframePlanView; refusal: null }
  /** `refusal` is the line to show in the row (plan_too_large: subject.inParts); null when the error bar already says it. */
  | { phase: 'refused'; plan: null; refusal: 'inParts' | null };

/** The selected clips the planner can plan (media clips on video tracks), in selection order; [] when none. */
export function selectedPictureClips(editor: Editor): string[] {
  const s = editor.getState(), doc = s.doc;
  if (!doc) return [];
  return s.selection.filter((id) => { const f = findClip(doc, id); return !!f && f.clip.type === 'media' && f.track.kind === 'video'; }).slice(0, MAX_FORMAT_PLAN_OPS);
}

export async function followSubject(editor: Editor, args: { projectId: string; variantId: string; body: Partial<FormatReframeBody>; api?: Pick<typeof subjectApi, 'planFormatReframe'> }): Promise<FollowResult> {
  const api = args.api ?? subjectApi;
  try {
    let body = args.body;
    const ask = async () => {
      try { return await api.planFormatReframe(args.projectId, args.variantId, body); } catch (e) {
        // too long for one undo: with picture clips selected, plan those (subject.inParts asks for that); without, the refusal stands
        const part = !body.clipIds && e instanceof ApiFailure && e.code === 'plan_too_large' ? selectedPictureClips(editor) : [];
        if (!part.length) throw e;
        body = { ...body, clipIds: part };
        return api.planFormatReframe(args.projectId, args.variantId, body);
      }
    };
    let answer = await ask();
    if (answer.revision !== editor.getState().revision) answer = await api.planFormatReframe(args.projectId, args.variantId, body); // the film moved while it was planned: plan once more
    if (answer.operations.length) {
      const done = await editor.commit(answer.operations, 'Follow the subject'); // ONE transaction, one undo; a refusal is said by the error bar
      if (!done) return { phase: 'refused', plan: null, refusal: null };
    }
    return { phase: 'done', plan: answer, refusal: null };
  } catch (e) {
    if (e instanceof ApiFailure && e.code === 'plan_too_large') return { phase: 'refused', plan: null, refusal: 'inParts' };
    editor.fail(e);
    return { phase: 'refused', plan: null, refusal: null };
  }
}
