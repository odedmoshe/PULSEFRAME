/**
 * The capture track's contract in core (wave 8 `capture`; capture-verify.md C1, C8, C12): the record and its validation rule
 * (recording_provenance, complete), the disk estimate (C1, complete), place_recording's registration (public, refuses not built, left
 * out of the assistant's ops so the reviewed digest stays, LEARN row). W1's bodies: capturePlace.property.test.ts, captureOps.test.ts and the rows below.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, assistantOps, CAPTURE_PLACE_BUILT, voiceOverPlacement, ASSISTANT_EXCLUDED_OPS, CAPTURE_LAYOUTS, CAPTURE_OP, CAPTURE_OPS_BUILT, CAPTURE_REFUSALS, createProject, getOp, LAYOUT_IDS, LEARN, OpError,
  PlaceRecordingArgsSchema, ProjectSchema, RECORDING_LIMITS, recordingConformNeedBytes, recordingMinutesThatFit, RecordingRecordSchema, validateProject, type ProjectDocument, type RecordingRecord,
} from './index.ts';
import { translateRefusal } from '../../i18n/src/index.ts';

const rec = (over: Partial<RecordingRecord> = {}): RecordingRecord => ({ kind: 'screen', session: 'rec_abcdefgh12', mime: 'video/x-matroska;codecs=avc1,opus', rate: { num: 30, den: 1 }, startOffsetUs: 0, ...over });
const video = { kind: 'video', name: 'screen.mkv', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 100, container: 'matroska', mimeType: 'video/x-matroska', duration: T.rt(4, 1), video: { width: 1280, height: 720, frameRate: { num: 30, den: 1 }, frameCount: 120, codec: 'h264', rotation: 0 } };
const audio = { kind: 'audio', name: 'voice.wav', contentHash: `sha256:${'b'.repeat(64)}`, byteSize: 100, container: 'wav', mimeType: 'audio/wav', duration: T.rt(4, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' } };
const issuesOf = (base: Record<string, unknown>, upload: Record<string, unknown>) => {
  const doc: ProjectDocument = createProject({ id: 'prj_cap', name: 'C', width: 640, height: 360 });
  doc.assets.a1 = { id: 'a1', ...base, provenance: { origin: 'upload', importedAt: '2026-12-02T10:00:00Z', importedBy: 'user:local', upload: { jobId: 'job_1', ...upload } } } as never;
  const parsed = ProjectSchema.safeParse(doc);
  expect(parsed.success, parsed.success ? '' : JSON.stringify(parsed.error.issues)).toBe(true);
  return validateProject(doc).filter((i) => i.code === 'recording_provenance').map((i) => i.message.replace(/^asset a1: /, ''));
};

describe('the record (schema; C12)', () => {
  it('parses the probe\'s Matroska type and WebM; unknown keys, a bad session and pause/measured latency (cut) do not', () => {
    expect(RecordingRecordSchema.safeParse(rec()).success).toBe(true);
    expect(RecordingRecordSchema.safeParse(rec({ mime: 'video/webm;codecs=vp9,opus' })).success).toBe(true);
    expect(RecordingRecordSchema.safeParse({ ...rec(), extra: 1 }).success).toBe(false);
    expect(RecordingRecordSchema.safeParse(rec({ session: 'abc' })).success).toBe(false);
    expect(RecordingRecordSchema.safeParse({ ...rec(), pausedMs: 10 }).success).toBe(false);
    const vo = { anchor: T.rt(1, 48000), sampleRate: 48000, latencySamples: 2000, latencySource: 'measured' };
    expect(RecordingRecordSchema.safeParse(rec({ kind: 'voice', rate: undefined, mime: 'audio/wav', voiceOver: vo as never })).success).toBe(false);
  });
});

describe('validate recording_provenance (complete)', () => {
  it('a screen take on a video from the page is right; a voice-over on a WAV is right', () => {
    expect(issuesOf(video, { via: 'browser', recording: rec({ surface: 'monitor', computerSound: true }) })).toEqual([]);
    expect(issuesOf(audio, { via: 'browser', recording: rec({ kind: 'voice', rate: undefined, mime: 'audio/wav', voiceOver: { anchor: T.rt(-100, 48000), sampleRate: 48000, latencySamples: 1500, latencySource: 'stated' } }) })).toEqual([]);
  });
  it('refuses a recording record from a folder, a voice with a rate, a camera with a surface, a voice-over on a screen, a kind/file mismatch', () => {
    expect(issuesOf(video, { via: 'folder', recording: rec() })).toEqual(['only a file recorded in this editor\'s page carries a recording record']);
    expect(issuesOf(audio, { via: 'browser', recording: rec({ kind: 'voice', mime: 'audio/wav' }) })).toEqual(['a voice recording has no picture rate']);
    expect(issuesOf(video, { via: 'browser', recording: rec({ kind: 'camera', surface: 'window' }) })).toEqual(['only a screen recording records its surface and computer sound']);
    expect(issuesOf(video, { via: 'browser', recording: rec({ voiceOver: { anchor: T.ZERO, sampleRate: 48000, latencySamples: 0, latencySource: 'stated' } }) })).toEqual(['only a voice recording is a voice-over']);
    expect(issuesOf(audio, { via: 'browser', recording: rec() })).toEqual(['a screen recording is a picture, not this audio file']);
    expect(issuesOf(video, { via: 'browser', recording: rec({ kind: 'voice', rate: undefined, mime: 'audio/wav' }) })).toEqual(['a voice recording is sound, not this video file']);
  });
});

describe('the disk estimate (C1, complete)', () => {
  it('asks 2.5 × the take\'s bytes for the conform, not the 0.6 bit/pixel figure', () => {
    expect(recordingConformNeedBytes(1000)).toBe(2500);
    expect(recordingConformNeedBytes(2_400_000_000)).toBe(6_000_000_000);
    expect(() => recordingConformNeedBytes(-1)).toThrow(RangeError);
  });
  it('minutes that fit: take + conform within free disk less the reserve and within the ceiling; null when nothing is measurable', () => {
    const bps = RECORDING_LIMITS.bitsPerSecond.screen30; // 8 Mbit/s = 60 MB a minute, 210 MB with the conform estimate
    expect(recordingMinutesThatFit({ freeDiskBytes: 11e9, reserveBytes: 2 * 1024 ** 3, ceilingRoomBytes: null }, bps)).toBe(Math.floor((11e9 - 2 * 1024 ** 3) / 210e6));
    expect(recordingMinutesThatFit({ freeDiskBytes: 11e9, reserveBytes: 0, ceilingRoomBytes: 2.1e9 }, bps)).toBe(10);
    expect(recordingMinutesThatFit({ freeDiskBytes: 1e9, reserveBytes: 2e9, ceilingRoomBytes: null }, bps)).toBe(0);
    expect(recordingMinutesThatFit({ freeDiskBytes: null, reserveBytes: 0, ceilingRoomBytes: null }, bps)).toBeNull();
  });
});

describe('place_recording (registration; C8)', () => {
  it('is public, version 1, and refuses with the typed not-built refusal until W1 builds it', () => {
    const op = getOp(CAPTURE_OP)!;
    expect(op.internal ?? false).toBe(false);
    expect(op.version).toBe(1);
    const doc = createProject({ id: 'prj_cap', name: 'C', width: 640, height: 360 });
    if (!CAPTURE_OPS_BUILT) {
      try { applyTransaction(doc, [{ op: CAPTURE_OP, args: { takes: [{ assetId: 'a1', role: 'screen', start: T.ZERO }] } }], { actor: 'user:local' } as never); expect.unreachable(); } catch (e) {
        expect(e).toBeInstanceOf(OpError);
        expect((e as OpError).details.reason).toBe(CAPTURE_REFUSALS.notBuilt.reason);
      }
    }
  });
  it('args: one to three takes, layouts pip-bottom-left / pip-bottom-right only (both are layout ids), no unknown keys', () => {
    for (const l of CAPTURE_LAYOUTS) expect(LAYOUT_IDS).toContain(l);
    const take = { assetId: 'a1', role: 'screen', start: T.ZERO };
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [take], layoutId: 'layout.pip-bottom-left' }).success).toBe(true);
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [take], layoutId: 'layout.pip-centre' }).success).toBe(false);
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [] }).success).toBe(false);
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [take, take, take, take] }).success).toBe(false);
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [take], laneNames: { screen: 'Screen' } }).success).toBe(true);
    expect(PlaceRecordingArgsSchema.safeParse({ takes: [take], laneNames: { other: 'x' } }).success).toBe(false);
  });
  it('is left out of the assistant\'s ops (the reviewed digest stays) and has its LEARN row', () => {
    expect(ASSISTANT_EXCLUDED_OPS).toContain(CAPTURE_OP);
    expect(assistantOps()).not.toContain(CAPTURE_OP);
    expect(LEARN[CAPTURE_OP]).toEqual({ learn: 'no', why: 'placement' });
  });
  it('W1 check 1: the placement helpers and the body are built (properties in capturePlace.property.test.ts, the op in captureOps.test.ts)', () => {
    expect(CAPTURE_OPS_BUILT).toBe(true);
    expect(CAPTURE_PLACE_BUILT).toBe(true);
    const v = voiceOverPlacement({ m0: 4800, K: 0, latencySamples: 2400, sampleRate: 48000 }, { num: 30, den: 1 });
    expect(T.eq(T.sub(v.start, v.sourceIn), v.anchor)).toBe(true);
  });
  it('W1 check 1: every own refusal, provoked through place_recording, is worded in Hebrew with its next step', () => {
    let doc = createProject({ id: 'prj_cap', name: 'C', width: 640, height: 360 });
    doc = applyTransaction(doc, [{ op: 'import_asset', args: { asset: { ...video, provenance: { origin: 'fixture', importedAt: '2026-12-02T10:00:00Z', importedBy: 't' } } } }, { op: 'import_asset', args: { asset: { ...audio, provenance: { origin: 'fixture', importedAt: '2026-12-02T10:00:00Z', importedBy: 't' } } } }], { idSeed: 'w_', actor: 't', allowInternal: true }).doc;
    const [v, a] = Object.keys(doc.assets) as [string, string];
    const calls = [
      { takes: [{ assetId: v, role: 'screen', start: T.ZERO }, { assetId: v, role: 'screen', start: T.ZERO }] },
      { takes: [{ assetId: a, role: 'camera', start: T.ZERO }] },
      { takes: [{ assetId: v, role: 'screen', start: T.ZERO }], layoutId: 'layout.pip-bottom-left' },
    ];
    const reasons: string[] = [];
    for (const args of calls) {
      try { applyTransaction(doc, [{ op: CAPTURE_OP, args }], { idSeed: 'x_', actor: 'user:local' }); expect.unreachable(); } catch (e) {
        expect(e).toBeInstanceOf(OpError);
        reasons.push(String((e as OpError).details.reason));
        const he = translateRefusal('he', (e as OpError).message) ?? '';
        expect(/[\u0590-\u05FF]/.test(he), `${(e as OpError).message} → ${he}`).toBe(true);
      }
    }
    expect(reasons).toEqual([CAPTURE_REFUSALS.duplicateRole.reason, CAPTURE_REFUSALS.roleMismatch.reason, CAPTURE_REFUSALS.layoutNeedsPair.reason]);
  });
});
