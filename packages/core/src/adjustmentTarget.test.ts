/**
 * Limiting an effect clip (an adjustment clip) to one track or one clip (schema.ts AdjustmentTargetSchema): add_adjustment's
 * optional target and set_adjustment_target. Each accepted edit leaves a valid project and its entity diff applied backwards
 * restores the previous one exactly (undo); each refusal says why and what to do next. Older documents carry no target and
 * pass migrateProject unchanged.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, creativeProjection, diffEntities, migrateProject, OpError, restoreEntities, validateProject,
  type AdjustmentClip, type OpCall, type ProjectDocument,
} from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `tg${n++}_`, actor: 'test', allowInternal });
const refusal = (fn: () => unknown) => { try { fn(); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('not refused'); };
const provenance = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance };

const tracksOf = (doc: ProjectDocument) => doc.sequences[doc.mainSequenceId]!.tracks;
const adj = (doc: ProjectDocument, id: string) => tracksOf(doc).flatMap((t) => t.clips).find((c): c is AdjustmentClip => c.id === id && c.type === 'adjustment')!;

/** A video with linked sound (0–90), a title (0–90), a caption track, and an effect clip over the whole edit. */
function edit() {
  let r = tx(createProject({ id: 'prj_tg', name: 'T', width: 640, height: 360 }), [{ op: 'import_asset', args: { asset: video } }], true);
  const vid = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId: vid, start: f(0), duration: f(90) } }, { op: 'add_text', args: { text: 'שלום', start: f(0), duration: f(90) } }, { op: 'add_caption_track', args: { mode: 'manual' } }]);
  const clipId = r.results[0]!.output!.clipId as string, titleId = r.results[1]!.output!.clipId as string, captionTrackId = r.results[2]!.output!.trackId as string;
  const find = (id: string) => tracksOf(r.doc).find((t) => t.clips.some((c) => c.id === id))!;
  const videoTrack = find(clipId).id, titleTrack = find(titleId).id;
  const audio = tracksOf(r.doc).find((t) => t.kind === 'audio')!;
  r = tx(r.doc, [{ op: 'add_adjustment', args: { span: 'edit', effects: [{ type: 'color.grayscale' }] } }]);
  return { doc: r.doc, adjId: r.results[0]!.output!.clipId as string, fxTrack: r.results[0]!.output!.trackId as string, clipId, titleId, videoTrack, titleTrack, audioTrack: audio.id, audioClip: audio.clips[0]!.id, captionTrackId };
}
function acceptAndUndo(doc: ProjectDocument, ops: OpCall[]) {
  const r = tx(doc, ops);
  expect(validateProject(r.doc)).toEqual([]);
  const back = structuredClone(r.doc);
  restoreEntities(back, diffEntities(doc, r.doc).map((c) => ({ id: c.id, state: c.before })));
  expect(creativeProjection(back)).toBe(creativeProjection(doc));
  return r;
}

describe('effect clip target', () => {
  it('set_adjustment_target: one track, one clip, back to everything below; each one op with exact undo', () => {
    const e = edit();
    expect(adj(e.doc, e.adjId).target).toBeUndefined();
    const lane = acceptAndUndo(e.doc, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.videoTrack } } }]);
    expect(adj(lane.doc, e.adjId).target).toEqual({ trackId: e.videoTrack });
    const clip = acceptAndUndo(lane.doc, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { clipId: e.titleId } } }]);
    expect(adj(clip.doc, e.adjId).target).toEqual({ clipId: e.titleId });
    const all = acceptAndUndo(clip.doc, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: null } }]);
    expect('target' in adj(all.doc, e.adjId)).toBe(false);
    expect(creativeProjection(all.doc)).toBe(creativeProjection(e.doc));
    // null on a clip without a target changes nothing
    expect(creativeProjection(tx(e.doc, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: null } }]).doc)).toBe(creativeProjection(e.doc));
  });
  it('add_adjustment takes the same optional target', () => {
    const e = edit();
    const r = acceptAndUndo(e.doc, [{ op: 'add_adjustment', args: { span: { start: f(10), duration: f(20) }, effects: [{ type: 'color.invert' }], target: { clipId: e.clipId } } }]);
    expect(adj(r.doc, r.results[0]!.output!.clipId as string).target).toEqual({ clipId: e.clipId });
  });
  it('refuses, with a reason and a next step: a clip that is not an effect clip, itself, a sound/caption/effects lane, a sound or caption clip, an unknown id', () => {
    const e = edit();
    const cases: [OpCall, string, RegExp][] = [
      [{ op: 'set_adjustment_target', args: { clipId: e.clipId, target: { trackId: e.videoTrack } } }, 'incompatible', /^only an effect clip \(an adjustment\) can be limited to one track or clip$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { clipId: e.adjId } } }, 'incompatible', /^an effect clip cannot be limited to itself$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.audioTrack } } }, 'incompatible', /^an effect clip can be limited to a picture or title track, not to this audio track$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.captionTrackId } } }, 'incompatible', /not to this caption track$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.fxTrack } } }, 'incompatible', /not to this adjustment track$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { clipId: e.audioClip } } }, 'incompatible', /^an effect clip can be limited to a picture or title clip only$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: 'trk_none' } } }, 'not_found', /^track trk_none not found$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { clipId: 'clp_none' } } }, 'not_found', /^clip clp_none not found in this sequence$/],
      [{ op: 'add_adjustment', args: { span: 'edit', target: { trackId: e.audioTrack } } }, 'incompatible', /not to this audio track$/],
      [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.videoTrack, clipId: e.clipId } } }, 'invalid_args', /./],
    ];
    for (const [call, code, msg] of cases) {
      const err = refusal(() => tx(e.doc, [call]));
      expect(err.code, JSON.stringify(call)).toBe(code);
      expect(err.message).toMatch(msg);
      if (code !== 'invalid_args') expect(err.hint, err.message).toBeTruthy();
    }
  });
  it('a locked target lane is fine (limiting does not edit it); a locked effects lane refuses like any edit', () => {
    const e = edit();
    const locked = tx(e.doc, [{ op: 'update_track', args: { trackId: e.videoTrack, locked: true } }]).doc;
    expect(adj(tx(locked, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { trackId: e.videoTrack } } }]).doc, e.adjId).target).toEqual({ trackId: e.videoTrack });
    const fxLocked = tx(e.doc, [{ op: 'update_track', args: { trackId: e.fxTrack, locked: true } }]).doc;
    expect(refusal(() => tx(fxLocked, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: null } }])).code).toBe('track_locked');
  });
  it('the target clip deleted afterwards leaves a valid project (the effect then draws nothing); older documents have no target and migrate unchanged', () => {
    const e = edit();
    const set = tx(e.doc, [{ op: 'set_adjustment_target', args: { clipId: e.adjId, target: { clipId: e.titleId } } }]).doc;
    const gone = tx(set, [{ op: 'delete_clip', args: { clipId: e.titleId } }]).doc;
    expect(validateProject(gone)).toEqual([]);
    expect(adj(gone, e.adjId).target).toEqual({ clipId: e.titleId });
    expect(migrateProject(JSON.parse(JSON.stringify(e.doc)))).toEqual(e.doc);
    expect(migrateProject(JSON.parse(JSON.stringify(set)))).toEqual(set);
  });
});
