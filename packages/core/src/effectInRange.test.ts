/** add_effect_in_range (owner report 2026-12-01, row 6): the effect sits on the middle part only; one undo restores the clip exactly. */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, creativeProjection, diffEntities, OpError, restoreEntities, validateProject, type OpCall, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `rng${n++}_`, actor: 'test', allowInternal });
const video = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: { origin: 'fixture' as const, importedAt: '2026-11-17T00:00:00Z', importedBy: 'test' } };

describe('add_effect_in_range', () => {
  const base = () => {
    let r = tx(createProject({ id: 'prj_rng', name: 'R', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
    const asset = r.results[0]!.output!.assetId as string;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(150) } }]);
    return { doc: r.doc, clipId: r.results[0]!.output!.clipId as string };
  };
  it('cuts the clip at both ends of the stretch and puts the effect on the middle part only', () => {
    const { doc, clipId } = base();
    const r = tx(doc, [{ op: 'add_effect_in_range', args: { clipId, start: f(30), duration: f(90), type: 'time.echo' } }]);
    expect(validateProject(r.doc)).toEqual([]);
    const clips = r.doc.sequences[r.doc.mainSequenceId]!.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips).sort((a, b) => T.cmp(a.start, b.start));
    expect(clips.map((c) => [T.frameIndexAt(c.start, R), T.frameIndexAt(T.add(c.start, c.duration), R), (c.effects ?? []).length])).toEqual([[0, 30, 0], [30, 120, 1], [120, 150, 0]]);
  });
  it('does not cut an edge that is already the edge of the clip, and refuses a stretch outside the clip', () => {
    const { doc, clipId } = base();
    const r = tx(doc, [{ op: 'add_effect_in_range', args: { clipId, start: f(0), duration: f(60), type: 'time.echo' } }]);
    expect(r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).filter((c) => c.type === 'media' && c.effects?.length)).toHaveLength(1);
    expect(() => tx(doc, [{ op: 'add_effect_in_range', args: { clipId, start: f(100), duration: f(100), type: 'time.echo' } }])).toThrow(OpError);
  });
  it('one undo restores the document exactly', () => {
    const { doc, clipId } = base();
    const r = tx(doc, [{ op: 'add_effect_in_range', args: { clipId, start: f(30), duration: f(60), type: 'time.echo' } }]);
    const back = structuredClone(r.doc);
    restoreEntities(back, diffEntities(doc, r.doc).map((c) => ({ id: c.id, state: c.before })));
    expect(creativeProjection(back)).toBe(creativeProjection(doc));
  });
});
