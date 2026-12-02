/**
 * The FCP7 XML (`xmeml` version 4) writer (wave 8 interchange). BUILDER W2 owns this file. Signature lead-frozen; throws
 * InterchangeNotBuilt until built (XMEML_BUILT).
 *
 * What W2 builds (plan §3.3 "xmeml" cut to v1 by decisions 2026-12-02 and verify C13): cuts, track order, times, `<link>` pairs,
 * Cross Dissolve and markers ONLY; speed, freeze, audio levels and fades are dropped with notes (ix_xml_speed_dropped,
 * ix_xml_freeze_dropped, ix_xml_audio_dropped). `<rate><timebase>30</timebase><ntsc>TRUE</ntsc></rate>` for 30000/1001; start, end,
 * in, out as frame counts (source times not frame-aligned at the asset's rate: rounded, ix_source_rounded with the largest shift). A
 * rate other than an integer or n·1000/1001 → InterchangeError('rateUnsupported'). `<pathurl>` = the bare percent-encoded name (media
 * offline in the other editor, note ix_media_offline). No `<timecode>`. Every text through cleanIxName (XML 1.0 forbids C0 even
 * escaped) and escaped. Pure.
 */
import { InterchangeNotBuilt, type IxNote, type IxTimeline } from './contract.ts';

/** True once W2 has built writeXmeml. */
export const XMEML_BUILT: boolean = false;
export function writeXmeml(timeline: IxTimeline): { text: string; notes: IxNote[] } { void timeline; throw new InterchangeNotBuilt('writeXmeml'); }
