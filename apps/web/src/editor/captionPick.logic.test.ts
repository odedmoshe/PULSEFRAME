/**
 * Owner report 2026-12-01: a caption chosen on the picture or in its lane is an object with its own tabs (style first), a cue of
 * a transcript-following lane is chosen through its phrase, and duplicate caption lanes are found for «איחוד כתוביות כפולות».
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { captionPickAt, duplicateCaptions, laneCues, pickedCaption } from './captionSource.logic.ts';
import { objectActions, objectKind, tabsFor } from './inspector.model.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `cp${n++}_`, actor: 'test', allowInternal }).doc;
const asset = {
  kind: 'video' as const, name: 'trip.mp4', contentHash: `sha256:${'d'.repeat(64)}`, byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1),
  video: { width: 1080, height: 1920, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' },
  provenance: { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' },
};
function project() {
  const r = applyTransaction(createProject({ id: 'prj_cp', name: 'cp', width: 1080, height: 1920, frameRate: R }), [{ op: 'import_asset', args: { asset } }], { idSeed: 'cp_a_', actor: 'test', allowInternal: true });
  const assetId = r.results[0]!.output!.assetId as string;
  const doc = tx(r.doc, [
    { op: 'add_clip', args: { assetId, start: f(0) } },
    { op: 'set_transcript', args: { assetId, language: 'he', segments: [{ start: T.rt(0, 1), duration: T.rt(4, 1), text: 'שלום לכולם' }, { start: T.rt(4, 1), duration: T.rt(4, 1), text: 'זה הטיול שלנו' }] } },
    { op: 'add_caption_track', args: { mode: 'transcript' } },
  ]);
  return { doc, assetId };
}
const seq = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!;
const capTrack = (d: ProjectDocument) => seq(d).tracks.find((t) => t.kind === 'caption')!;

describe('choosing a caption (owner report 2026-12-01)', () => {
  it('a cue of a transcript lane is chosen through its phrase, also on a hidden lane; the object is caption-auto with the style tab first', () => {
    const { doc, assetId } = project();
    const tr = capTrack(doc);
    const cue = laneCues(doc, seq(doc), tr, R)[1]!;
    const pick = captionPickAt(doc, seq(doc), tr, cue.frame)!;
    const segs = doc.transcripts[assetId]!.segments;
    expect(pick).toEqual({ trackId: tr.id, sourceId: segs[1]!.id, frame: 120 });
    expect(pickedCaption(doc, pick)?.segment.text).toBe('זה הטיול שלנו');
    expect(pickedCaption(doc, pick)?.assetId).toBe(assetId);
    const hidden = tx(doc, [{ op: 'update_track', args: { trackId: tr.id, hidden: true } }]);
    expect(captionPickAt(hidden, seq(hidden), capTrack(hidden), 10)?.sourceId).toBe(segs[0]!.id);
    expect(objectKind(doc, [], null, pick)).toBe('caption-auto');
    expect(objectKind(doc, [], null, null)).toBe('none');
    expect(tabsFor('caption-auto')).toEqual(['style', 'cue']);
    expect(tabsFor('caption')[0]).toBe('style');
    expect(objectActions('caption-auto')).toEqual([]);
  });
  it('duplicate caption lanes are found (the visible one kept), and none once merged', () => {
    const { doc } = project();
    const d = structuredClone(doc);
    const src = capTrack(d);
    seq(d).tracks.push({ ...structuredClone(src), id: 'trk_c2', name: 'דובר 1', hidden: true });
    expect(duplicateCaptions(d)).toEqual([{ keep: src.id, copies: ['trk_c2'] }]);
    expect(duplicateCaptions(tx(d, [{ op: 'remove_duplicate_caption_tracks', args: {} }]))).toEqual([]);
  });
});
