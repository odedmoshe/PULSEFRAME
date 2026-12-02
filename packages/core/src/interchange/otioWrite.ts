/**
 * The `.otio` writer (wave 8 interchange). BUILDER W1 owns this file. Signature lead-frozen; throws InterchangeNotBuilt until built.
 *
 * What W1 builds (plan §3.3 as corrected by verify C1, C2, C5, C11, C13): OTIO JSON (Timeline.1 / Stack.1 child 0 = bottom picture track
 * / Track.1 / Clip.2 with media_references {DEFAULT_MEDIA: ExternalReference.1} / Gap.1 / Transition.1 SMPTE_Dissolve in 0 out frames /
 * Marker.2 on the Stack in stack time / LinearTimeWarp.1 / FreezeFrame.1). Record rate = the double nearest the project rate,
 * value = the integer frame index. source_range = {start: sourceIn, duration: RECORD duration} (C1) on the asset's own rate when
 * integral, else the project rate, else the sample rate, else {value: ticks, rate: timescale} (> 2^53 → InterchangeError
 * timeTooLarge). available_range {0, asset.duration} except for stills (omitted, C11). target_url = the percent-encoded name, never
 * file:// (C13). metadata.pulseframe = { contentHash, linkKey, gain } — identity, never times read back (C5). Disabled track ↔
 * enabled:false. Audio crossfades: the earlier clip at base length + an audio Transition.1 (C2).
 */
import type { ProjectDocument } from '../schema.ts';
import { InterchangeNotBuilt, type IxTimeline } from './contract.ts';

export function writeOtio(timeline: IxTimeline, doc: ProjectDocument): string { void timeline; void doc; throw new InterchangeNotBuilt('writeOtio'); }
