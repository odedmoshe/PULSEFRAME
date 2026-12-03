/**
 * Dragging the edge of a caption that follows the transcript (journey audit round 3): the timeline time is mapped through the clip
 * that shows the phrase (its trim and speed) to the file's own time, and becomes ONE retime_transcript_phrase.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, type OpCall, type ProjectDocument } from '@pulseframe/core';
import { cueNudgeOp, cueRetimeOp } from './cueRetime.ts';

let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `cr${n++}_`, actor: 'test', allowInternal });
const R = { num: 30, den: 1 };
const f = (k: number) => T.frameTime(k, R);
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'e'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance };
function setup(speed = 1, sourceIn = 0, start = 0) {
  const r0 = tx(createProject({ id: 'prj_c', name: 'c', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
  const assetId = r0.results[0]!.output!.assetId as string;
  const r1 = tx(r0.doc, [{ op: 'add_clip', args: { assetId, start: f(start), sourceIn: f(sourceIn), duration: f(240) } }, { op: 'set_transcript', args: { assetId, language: 'he', origin: 'import', segments: [{ start: T.rt(2, 1), duration: T.rt(2, 1), text: 'שלום' }, { start: T.rt(5, 1), duration: T.rt(2, 1), text: 'עולם' }] } }]);
  let doc = r1.doc;
  const clipId = r1.results[0]!.output!.clipId as string;
  if (speed !== 1) doc = tx(doc, [{ op: 'set_clip_speed', args: { clipId, speed } }]).doc;
  return { doc, assetId, seg: doc.transcripts[assetId]!.segments[0]! };
}
describe('cueRetimeOp', () => {
  it('a clip that plays the file from its start, at speed 1: timeline time = file time', () => {
    const { doc, assetId, seg } = setup();
    expect(cueRetimeOp(doc, assetId, seg.id, 'end', f(105))).toEqual({ op: 'retime_transcript_phrase', args: { assetId, segmentId: seg.id, start: seg.start, duration: T.sub(f(105), seg.start) } });
    const st = cueRetimeOp(doc, assetId, seg.id, 'start', f(75))!;
    expect(T.eq((st.args as { start: T.RationalTime }).start, f(75))).toBe(true);
  });
  it('through the clip\'s trim and placement: sourceIn 1 s, placed at 3 s', () => {
    const { doc, assetId, seg } = setup(1, 30, 90);
    // file time 2 s plays at timeline 4 s; dragging the start to timeline 3.5 s sets the phrase start to file time 1.5 s
    const op = cueRetimeOp(doc, assetId, seg.id, 'start', f(105))!;
    expect(T.eq((op.args as { start: T.RationalTime }).start, T.rt(3, 2))).toBe(true);
  });
  it('through the clip\'s speed: at speed 2 one timeline second is two file seconds', () => {
    const { doc, assetId, seg } = setup(2);
    // the phrase ends at file 4 s = timeline 2 s; dragging the end to timeline 2.5 s ends it at file 5 s… which overlaps the next phrase: still the op says so
    const op = cueRetimeOp(doc, assetId, seg.id, 'end', f(75))!;
    expect(T.eq((op.args as { duration: T.RationalTime }).duration, T.rt(3, 1))).toBe(true);
  });
  it('nothing for an edge dragged past the other edge, or a phrase no clip shows', () => {
    const { doc, assetId, seg } = setup();
    expect(cueRetimeOp(doc, assetId, seg.id, 'end', f(60))).toBeNull();
    expect(cueRetimeOp(doc, assetId, 'seg_gone', 'end', f(100))).toBeNull();
  });
});

describe('cueNudgeOp: the keyboard pair beside the drag (follow-up round P3)', () => {
  it('one frame earlier or later on the timeline, through the same op, at speed 1', () => {
    const { doc, assetId, seg } = setup();
    // the phrase starts at file 2 s = timeline frame 60
    const later = cueNudgeOp(doc, assetId, seg.id, 'start', 1)!;
    expect(later.op).toBe('retime_transcript_phrase');
    expect(T.eq((later.args as { start: T.RationalTime }).start, f(61))).toBe(true);
    expect(T.eq(T.add((later.args as { start: T.RationalTime }).start, (later.args as { duration: T.RationalTime }).duration), T.rt(4, 1))).toBe(true); // the other edge stays
    const end = cueNudgeOp(doc, assetId, seg.id, 'end', -5)!;
    expect(T.eq((end.args as { duration: T.RationalTime }).duration, T.sub(f(115), seg.start))).toBe(true);
  });
  it('through speed 2: one timeline frame is two file frames; through trim and placement', () => {
    const s2 = setup(2);
    const op = cueNudgeOp(s2.doc, s2.assetId, s2.seg.id, 'start', 1)!;
    expect(T.eq((op.args as { start: T.RationalTime }).start, T.add(T.rt(2, 1), f(2)))).toBe(true);
    const tr = setup(1, 30, 90);
    const op2 = cueNudgeOp(tr.doc, tr.assetId, tr.seg.id, 'start', -1)!;
    expect(T.eq((op2.args as { start: T.RationalTime }).start, T.sub(T.rt(2, 1), f(1)))).toBe(true);
  });
  it('nothing when the nudge would cross the other edge or the phrase is gone', () => {
    const { doc, assetId, seg } = setup();
    expect(cueNudgeOp(doc, assetId, seg.id, 'start', 60)).toBeNull();
    expect(cueNudgeOp(doc, assetId, 'seg_gone', 'start', 1)).toBeNull();
  });
});
