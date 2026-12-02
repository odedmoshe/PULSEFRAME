/**
 * «הקלטה» — the record a browser recording leaves on its asset (wave 8 `capture`; capture-plan.md §3.1 as corrected by capture-verify.md
 * C10, C11, C12 and the lead's cuts of 2026-12-02). LEAD-OWNED and frozen after the pre-pass. Kept apart from captureContract.ts so
 * schema.ts can import it (this file imports only zod and keyframe.ts: no cycle through ops.ts or schema.ts).
 *
 * Asset.provenance.upload.recording — optional and additive; the schema version stays 3. Written by the import queue's `recording`
 * branch (apps/server/src/importQueue.ts, builder W1) from what the recording page reported; nothing else writes it.
 * - Privacy: no device label, no window title, no screen contents. `surface` is the display-surface TYPE only.
 * - The measured fields (startOffsetUs, voiceOver.latencySamples) are "as the recording page reported" (C11): the server records them,
 *   it cannot check them.
 * - Cut from version 1 (lead decisions): pause (no pausedMs), the latency measurement run (latencySource is 'stated' only; a later
 *   'measured' is an additive enum value).
 * The validation rule (validate.ts `recording_provenance`) is recordingRecordIssues below, complete.
 */
import { z } from 'zod';
import { RationalTimeSchema } from './keyframe.ts';

/** What a take is: the screen, the camera, or the microphone (always its own lossless mono WAV, never mixed into a video file). */
export const RECORDING_KINDS = ['screen', 'camera', 'voice'] as const;
export type RecordingKind = (typeof RECORDING_KINDS)[number];
/** The display surface TYPE the browser reported for a screen take (MediaTrackSettings.displaySurface). Never a title. */
export const RECORDING_SURFACES = ['monitor', 'window', 'browser'] as const;
/** A recording session: the takes started together (sent as x-pf-batch too). */
export const RECORDING_SESSION_RE = /^rec_[A-Za-z0-9_-]{8,40}$/;
/**
 * A MediaRecorder MIME as the recorder reported it, or 'audio/wav' for the voice. Chromium may answer a WebM/H.264 request with
 * 'video/x-matroska;codecs=avc1,opus' (probe, C12), so any video/audio type with an optional codecs list is accepted.
 */
export const RECORDING_MIME_RE = /^(video|audio)\/[a-z0-9.+-]{1,40}(;\s?codecs="?[A-Za-z0-9.,+-]{1,40}"?)?$/;

export const RecordingRecordSchema = z
  .object({
    kind: z.enum(RECORDING_KINDS),
    /** groups the takes started together */
    session: z.string().regex(RECORDING_SESSION_RE),
    /** the recorder's chosen type, or 'audio/wav' */
    mime: z.string().min(1).max(80).regex(RECORDING_MIME_RE),
    /** screen and camera only: the exact constant rate the take was conformed to (screen: the panel's 30 or 60; camera: the nearest standard rate to its measured rate, C2c) */
    rate: z.object({ num: z.number().int().positive(), den: z.number().int().positive() }).strict().optional(),
    /** AS THE RECORDING PAGE REPORTED (C11): this take's first frame/sample relative to the session's earliest start, microseconds, on the performance clock */
    startOffsetUs: z.number().int().min(0).max(60_000_000),
    /** ended by a crash, a closed tab, a server-side idle limit, a full disk or the upload cap; the bytes that arrived were kept */
    interrupted: z.literal(true).optional(),
    /** screen only: the display surface type */
    surface: z.enum(RECORDING_SURFACES).optional(),
    /** screen only: computer sound was actually delivered in the take (not merely asked for) */
    computerSound: z.boolean().optional(),
    /** voice only, a voice-over against the playing film (C10) */
    voiceOver: z
      .object({
        /** where sample 0 of the take belongs on the timeline, exact (seconds as a rational): (m0 − latencySamples − K) / sampleRate */
        anchor: RationalTimeSchema,
        sampleRate: z.number().int().positive().max(384_000),
        /** the delay subtracted, whole samples (one Math.round of the browser's stated latencies) */
        latencySamples: z.number().int().min(0).max(96_000),
        /** 'stated' = outputLatency + baseLatency + the track's latency as the browser said, labelled «עיכוב לפי הדפדפן (לא נמדד)» */
        latencySource: z.enum(['stated']),
      })
      .strict()
      .optional(),
  })
  .strict();
export type RecordingRecord = z.infer<typeof RecordingRecordSchema>;

/** The parts of an asset recordingRecordIssues reads (kept structural so this file does not import schema.ts). */
export interface RecordingAssetFacts {
  kind: string;
  provenance: { origin: string; upload?: { via: string; recording?: RecordingRecord } };
}
/**
 * English sentences (without the "asset <id>: " prefix) of what is wrong with an asset's recording record; [] when it has none or it
 * is right. validate.ts reports each as `recording_provenance`. Rules (plan §3.1, C12):
 * - a recording arrives through this editor's page only (via 'browser');
 * - screen and camera are pictures (asset kind video), the voice is sound (asset kind audio);
 * - the voice has no rate; only a screen take has a surface or a computer-sound flag; only the voice is a voice-over.
 */
export function recordingRecordIssues(a: RecordingAssetFacts): string[] {
  const rec = a.provenance.upload?.recording;
  if (!rec) return [];
  const out: string[] = [];
  if (a.provenance.upload!.via !== 'browser') out.push('only a file recorded in this editor\'s page carries a recording record');
  if ((rec.kind === 'voice') !== (a.kind === 'audio') || (rec.kind !== 'voice' && a.kind !== 'video')) out.push(`a ${rec.kind} recording is ${rec.kind === 'voice' ? 'sound' : 'a picture'}, not this ${a.kind} file`);
  if (rec.kind === 'voice' && rec.rate !== undefined) out.push('a voice recording has no picture rate');
  if (rec.kind !== 'screen' && (rec.surface !== undefined || rec.computerSound !== undefined)) out.push('only a screen recording records its surface and computer sound');
  if (rec.voiceOver !== undefined && rec.kind !== 'voice') out.push('only a voice recording is a voice-over');
  return out;
}
