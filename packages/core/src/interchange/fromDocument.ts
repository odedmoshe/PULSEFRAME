/**
 * Document → neutral form (wave 8 interchange). BUILDER W1 owns this file. Signature lead-frozen; throws InterchangeNotBuilt until built.
 *
 * What W1 builds (plan §3.4 table as corrected by verify C2, C9, C11): calls core `projectOutput(doc, {sequenceId, variantId})` directly
 * (C9: outputDoc is NOT moved; the route calls outputDoc first for its 404). Only video and audio tracks survive; text, caption and
 * adjustment tracks are dropped with notes and the relative order of picture tracks is kept. Audio crossfades detected (prev ends at
 * clip.start + prev.fadeOut, equal fades) and written as a transition with prev at base length (C2). Every dropped or approximated
 * feature gives ONE note per code with its count and first time (IX_NOTE_CODES). Variants carry the projected result (C11).
 */
import type { ProjectDocument } from '../schema.ts';
import { InterchangeNotBuilt, type IxNote, type IxTimeline } from './contract.ts';

export interface ToInterchangeOptions { sequenceId?: string; variantId?: string }
export function toInterchange(doc: ProjectDocument, opts: ToInterchangeOptions = {}): { timeline: IxTimeline; notes: IxNote[] } {
  void doc; void opts; throw new InterchangeNotBuilt('toInterchange');
}
