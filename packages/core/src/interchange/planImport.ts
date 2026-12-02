/**
 * Neutral form → the internal op's arguments (wave 8 interchange). BUILDER W1 owns this file. Signature lead-frozen; throws
 * InterchangeNotBuilt until built.
 *
 * What W1 builds (plan §3.5 as corrected by verify C2, C3, C10): picture tracks first, then sound tracks; a disabled clip is skipped
 * (note); an unbound clip leaves a red «חסר: name» marker at its start when markMissing; a picture transition → {type: dissolve,
 * frames: in+out frames ≤ 150} at the cut (note ix_transition_shifted when in_offset > 0); an audio-track transition → crossfadeIn; a
 * bound asset that is not video/audio/image, or a source span outside it → the clip not planned, note. Cap and empty checks.
 * `bindings` are the final ones (suggested, overridden by the owner's). Pure; the op re-runs every guard (C10).
 */
import type { ProjectDocument } from '../schema.ts';
import { InterchangeNotBuilt, type ApplyTimelineImportArgs, type IxBinding, type IxNote, type IxTimeline } from './contract.ts';

export interface PlanImportOptions { name: string; fileName: string; markMissing: boolean; /** the language of the «חסר: name» marker labels (IX_MISSING_PREFIX) */ lang: 'he' | 'en' }
export function planImport(doc: ProjectDocument, timeline: IxTimeline, bindings: readonly IxBinding[], opts: PlanImportOptions): { args: ApplyTimelineImportArgs; notes: IxNote[]; placed: number; missing: number } {
  void doc; void timeline; void bindings; void opts; throw new InterchangeNotBuilt('planImport');
}
