/**
 * place_recording (wave 8 capture; plan §3.2 with verify C8; check 1 core half): lanes in drawing order (camera directly above screen),
 * explicit tracks for every clip, the layout cells (cell 1 screen, cell 2 camera), one undo restores the document exactly and the assets
 * stay, and every refusal (its own and a step's, passed on with details.step / stepOp) changes nothing.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, CAPTURE_LANE_NAMES, CAPTURE_OP, CAPTURE_OPS_BUILT, CAPTURE_REFUSALS, createProject, creativeProjection, diffEntities, findClip, OpError, restoreEntities, takesPlacement, validateProject,
  type OpCall, type PlaceRecordingOutput, type ProjectDocument,
} from './index.ts';

let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `pr${n++}_`, actor: 'user:local', allowInternal });
const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const picture = (h: string, w: number, hgt: number, sound: boolean) => ({
  kind: 'video' as const, name: `${h}.mkv`, contentHash: `sha256:${h.repeat(64)}`, byteSize: 1, container: 'matroska', mimeType: 'video/x-matroska', duration: T.rt(10, 1),
  video: { width: w, height: hgt, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, ...(sound ? { audio: { sampleRate: 48000, channels: 2, codec: 'aac' } } : {}), provenance: prov,
});
const voice = { kind: 'audio' as const, name: 'voice.wav', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(10, 1), audio: { sampleRate: 48000, channels: 1, codec: 'pcm_s16le' }, provenance: prov };

function fixture() {
  let doc = createProject({ id: 'prj_pr', name: 'P', width: 1280, height: 720 });
  const r = tx(doc, [picture('a', 1280, 720, true), picture('b', 640, 480, false), voice].map((asset) => ({ op: 'import_asset', args: { asset } })), true);
  doc = r.doc;
  const [screen, camera, mic] = r.results.map((x) => x.output!.assetId as string) as [string, string, string];
  // an existing film on V1 so the new lanes are seen to sit above it
  doc = tx(doc, [{ op: 'add_clip', args: { assetId: camera, start: f(0), duration: f(60) } }]).doc;
  return { doc, screen, camera, mic };
}
const undone = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
const refusal = (doc: ProjectDocument, args: unknown): OpError => {
  try { tx(doc, [{ op: CAPTURE_OP, args }]); } catch (e) { expect(e).toBeInstanceOf(OpError); return e as OpError; }
  throw new Error('not refused');
};

describe('place_recording', () => {
  it('is built', () => expect(CAPTURE_OPS_BUILT).toBe(true));

  it('screen + camera + voice: new lanes, camera directly above screen, above the existing film; sound lanes for the picture with sound; explicit tracks; layout cells; one undo restores exactly, assets stay', () => {
    const { doc, screen, camera, mic } = fixture();
    const placed = takesPlacement([
      { assetId: screen, role: 'screen', startOffsetUs: 0, duration: T.rt(10, 1) },
      { assetId: camera, role: 'camera', startOffsetUs: 700_000, duration: T.rt(10, 1) },
      { assetId: mic, role: 'voice', startOffsetUs: 120_000, duration: T.rt(10, 1) },
    ], 15, R);
    const r = tx(doc, [{ op: CAPTURE_OP, args: { takes: placed.takes, layoutId: 'layout.pip-bottom-left' } }]);
    expect(validateProject(r.doc)).toEqual([]);
    const out = r.results[0]!.output as unknown as PlaceRecordingOutput;
    expect(Object.keys(out.trackIds).sort()).toEqual(['camera', 'computerSound', 'screen', 'voice']); // the camera file has no sound
    expect(Object.keys(out.clipIds).sort()).toEqual(['camera', 'screen', 'voice']);
    const tracks = r.doc.sequences[r.doc.mainSequenceId]!.tracks;
    const at = (id: string | undefined) => tracks.findIndex((t) => t.id === id);
    const before = doc.sequences[doc.mainSequenceId]!.tracks;
    const oldPictures = before.filter((t) => t.kind === 'video').map((t) => at(t.id));
    expect(at(out.trackIds.camera)).toBe(at(out.trackIds.screen) + 1);
    for (const i of oldPictures) expect(i).toBeLessThan(at(out.trackIds.screen));
    for (const k of ['screen', 'camera', 'voice', 'computerSound'] as const) expect(before.some((t) => t.id === out.trackIds[k])).toBe(false);
    expect(tracks[at(out.trackIds.screen)]!.name).toBe(CAPTURE_LANE_NAMES.he.screen);
    expect(tracks[at(out.trackIds.computerSound)]!.name).toBe(CAPTURE_LANE_NAMES.he.computerSound);
    // each clip on its own lane at its exact start / sourceIn
    for (const t of placed.takes) {
      const c = findClip(r.doc, out.clipIds[t.role]!)!;
      expect(c.track.id).toBe(out.trackIds[t.role]);
      expect(T.eq(c.clip.start, t.start)).toBe(true);
      expect(T.eq((c.clip as { sourceIn: T.RationalTime }).sourceIn, t.sourceIn!)).toBe(true);
    }
    // the screen's own sound went to the computer-sound lane, linked
    const screenClip = findClip(r.doc, out.clipIds.screen!)!.clip as { linkGroupId: string | null };
    const sound = tracks[at(out.trackIds.computerSound)]!.clips;
    expect(sound).toHaveLength(1);
    expect((sound[0] as { linkGroupId: string | null }).linkGroupId).toBe(screenClip.linkGroupId);
    // the layout: cell 1 = screen (full frame), cell 2 = camera (the small window)
    const cam = findClip(r.doc, out.clipIds.camera!)!.clip as { transform: { scale: number; x: number } };
    const scr = findClip(r.doc, out.clipIds.screen!)!.clip as { transform: { scale: number } };
    expect(cam.transform.scale).toBeLessThan(scr.transform.scale);
    expect(cam.transform.x).toBeLessThan(0); // bottom-left
    // one undo, exactly; the assets were never touched by the op
    expect(creativeProjection(undone(doc, r.doc))).toEqual(creativeProjection(doc));
    expect(Object.keys(r.doc.assets).sort()).toEqual(Object.keys(doc.assets).sort());
  });

  it('lane names from laneNames (the editor\'s language), the rest Hebrew; a voice alone makes one lane; a sequence of the caller\'s choice', () => {
    const { doc, mic, screen } = fixture();
    const r = tx(doc, [{ op: CAPTURE_OP, args: { takes: [{ assetId: mic, role: 'voice', start: f(3), sourceIn: T.rt(1, 1_000_000) }], laneNames: { voice: 'Voice' } } }]);
    const out = r.results[0]!.output as unknown as PlaceRecordingOutput;
    expect(Object.keys(out.trackIds)).toEqual(['voice']);
    expect(r.doc.sequences[r.doc.mainSequenceId]!.tracks.find((t) => t.id === out.trackIds.voice)!.name).toBe('Voice');
    const s = tx(doc, [{ op: CAPTURE_OP, args: { takes: [{ assetId: screen, role: 'screen', start: f(0) }], laneNames: { camera: 'Camera' } } }]);
    const so = s.results[0]!.output as unknown as PlaceRecordingOutput;
    const ts = s.doc.sequences[s.doc.mainSequenceId]!.tracks;
    expect(ts.find((t) => t.id === so.trackIds.screen)!.name).toBe('מסך');
    // default duration: the rest of the source floored to whole frames
    expect(T.frameCount(findClip(s.doc, so.clipIds.screen!)!.clip.duration, R)).toBe(300);
  });

  it('own refusals: a role twice, a role on the wrong kind of file, a layout without the pair; nothing is changed', () => {
    const { doc, screen, camera, mic } = fixture();
    const e1 = refusal(doc, { takes: [{ assetId: screen, role: 'camera', start: f(0) }, { assetId: camera, role: 'camera', start: f(0) }] });
    expect([e1.code, e1.details.reason, e1.message]).toEqual(['invalid_args', CAPTURE_REFUSALS.duplicateRole.reason, CAPTURE_REFUSALS.duplicateRole.message('camera')]);
    expect(e1.hint).toBe(CAPTURE_REFUSALS.duplicateRole.hint);
    const e2 = refusal(doc, { takes: [{ assetId: mic, role: 'screen', start: f(0) }] });
    expect([e2.code, e2.details.reason, e2.message]).toEqual(['incompatible', CAPTURE_REFUSALS.roleMismatch.reason, CAPTURE_REFUSALS.roleMismatch.message(mic, 'screen')]);
    const e3 = refusal(doc, { takes: [{ assetId: screen, role: 'voice', start: f(0) }] });
    expect(e3.details.reason).toBe(CAPTURE_REFUSALS.roleMismatch.reason);
    const e4 = refusal(doc, { takes: [{ assetId: screen, role: 'screen', start: f(0) }, { assetId: mic, role: 'voice', start: f(0) }], layoutId: 'layout.pip-bottom-right' });
    expect([e4.code, e4.details.reason, e4.message]).toEqual(['invalid_args', CAPTURE_REFUSALS.layoutNeedsPair.reason, CAPTURE_REFUSALS.layoutNeedsPair.message()]);
  });

  it('a step\'s own refusal passes on in its own words with details.step and stepOp (unknown file, off-grid start, past the end, unknown sequence)', () => {
    const { doc, screen } = fixture();
    const e1 = refusal(doc, { takes: [{ assetId: 'ast_none', role: 'screen', start: f(0) }] });
    expect([e1.code, e1.details.stepOp, e1.details.step]).toEqual(['not_found', 'add_clip', 1]);
    expect(e1.message).toBe('asset ast_none not found');
    const e2 = refusal(doc, { takes: [{ assetId: screen, role: 'screen', start: T.rt(1, 1000) }] });
    expect([e2.details.stepOp, e2.details.step]).toEqual(['add_clip', 2]); // after two lanes (picture, computer sound)
    const e3 = refusal(doc, { takes: [{ assetId: screen, role: 'screen', start: f(0), sourceIn: T.rt(9_990_000, 1_000_000), duration: f(30) }] });
    expect([e3.code, e3.details.stepOp]).toEqual(['out_of_bounds', 'add_clip']);
    const e4 = refusal(doc, { sequenceId: 'seq_none', takes: [{ assetId: screen, role: 'screen', start: f(0) }] });
    expect([e4.code, e4.details.stepOp, e4.details.step]).toEqual(['not_found', 'add_track', 0]);
  });
});
