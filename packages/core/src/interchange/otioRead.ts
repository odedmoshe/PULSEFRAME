/**
 * The `.otio` reader (wave 8 interchange). BUILDER W1 owns this file. Signature lead-frozen; until W1 builds it, readOtio throws
 * InterchangeNotBuilt and INTERCHANGE_PURE_BUILT is false (the routes answer 501, the fuzz and the proof read it).
 *
 * What W1 builds (contract.ts header; verify C1, C3, C4, C5, C11, C12, C15): Timeline.1 → its Stack.1 → Track.1 items (Clip.1/2 with
 * media_references + active_media_reference_key, Gap.1, Transition.1), Marker.1/2 on the stack and on clips (clip markers through
 * source_range to record time; outside the clip → dropped, note), LinearTimeWarp.1 (time_scalar; negative = reverse, approximated) and
 * FreezeFrame.1; record times summed exactly from global_start_time and snapped once per edge to `projectRate` (no accumulation); a clip
 * that snaps to zero → note; a null source_range = the available range; available_range.start subtracted; metadata.pulseframe gives
 * contentHash and linkKey only (C5: an info note when its times differ); every name through cleanIxName / ixBasename; unknown schema,
 * nested Stack, GeneratorReference, Track/Stack with its own source_range or effects (read untrimmed, note) → notes; caps of IX_LIMITS
 * (InterchangeError tooManyClips / unreadable). Pure: no fs/net import (a source-walk test pins it).
 */
import type { Rate } from '@pulseframe/time';
import { InterchangeNotBuilt, type IxNote, type IxTimeline } from './contract.ts';

/** True once W1 has built decimal.ts, otioRead.ts, otioWrite.ts, fromDocument.ts, relink.ts and planImport.ts (routes, fuzz, proof read it). */
export const INTERCHANGE_PURE_BUILT: boolean = false;

export interface ReadOtioOptions { /** the project frame rate: record edges are snapped to it (C4a) */ projectRate: Rate }
export function readOtio(text: string, opts: ReadOtioOptions): { timeline: IxTimeline; notes: IxNote[]; /** largest record-edge shift, in project frames (rounded up) */ maxShiftFrames: number } {
  void text; void opts; throw new InterchangeNotBuilt('readOtio');
}
