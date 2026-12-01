/**
 * Owner report 2026-12-01: three caption lanes with the same cues. add_caption_track reuses the transcript track that already
 * exists (button, REST, MCP and the agent all call this op), and remove_duplicate_caption_tracks merges copies in one undo.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, duplicateCaptionGroups, OpError, restoreEntities, diffEntities, type OpCall, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `d${n++}_`, actor: 'test', allowInternal });
const asset = {
  kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' },
  provenance: { origin: 'fixture' as const, importedAt: '2026-11-14T00:00:00Z', importedBy: 'test' },
};
function talk() {
  let r = tx(createProject({ id: 'prj_d', name: 'D' }), [{ op: 'import_asset', args: { asset } }], true);
  const assetId = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId, start: f(0) } }, { op: 'set_transcript', args: { assetId, language: 'he', segments: [{ start: T.rt(0, 1), duration: T.rt(2, 1), text: 'שלום לכולם' }] } }]);
  return r.doc;
}
const captionTracks = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!.tracks.filter((t) => t.kind === 'caption');
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof OpError ? e.code : `non-op:${e}`; } return 'ok'; };

describe('one caption track per transcript', () => {
  it('a second add_caption_track(transcript) reuses the first: shown again, style and name applied, output.reused', () => {
    let d = tx(talk(), [{ op: 'add_caption_track', args: { mode: 'transcript' } }]).doc;
    const first = captionTracks(d)[0]!;
    d = tx(d, [{ op: 'update_track', args: { trackId: first.id, hidden: true } }]).doc;
    const r = tx(d, [{ op: 'add_caption_track', args: { mode: 'transcript', name: 'דובר 1', style: { color: '#FFCC00' } } }]);
    expect(captionTracks(r.doc)).toHaveLength(1);
    expect(r.results[0]!.output).toEqual({ trackId: first.id, reused: true });
    const t = captionTracks(r.doc)[0]!;
    expect([t.hidden, t.name, t.caption!.style.color]).toEqual([false, 'דובר 1', '#FFCC00']);
    // three calls in a row (the agent asking three times) still make one track
    const r3 = tx(talk(), [1, 2, 3].map(() => ({ op: 'add_caption_track', args: { mode: 'transcript' } })));
    expect(captionTracks(r3.doc)).toHaveLength(1);
  });
  it('manual tracks are still added freely; a locked transcript track is not changed (refusal with the next step)', () => {
    let d = tx(talk(), [{ op: 'add_caption_track', args: { mode: 'manual' } }, { op: 'add_caption_track', args: { mode: 'manual' } }]).doc;
    expect(captionTracks(d)).toHaveLength(2);
    d = tx(d, [{ op: 'add_caption_track', args: { mode: 'transcript' } }]).doc;
    const tid = captionTracks(d).find((t) => t.caption!.mode === 'transcript')!.id;
    d = tx(d, [{ op: 'update_track', args: { trackId: tid, locked: true } }]).doc;
    expect(code(() => tx(d, [{ op: 'add_caption_track', args: { mode: 'transcript' } }]))).toBe('track_locked');
  });
  it('remove_duplicate_caption_tracks keeps the visible one with its style, removes the copies in one exact undo', () => {
    // a document made before this fix: three transcript tracks following the same transcript, two of them hidden and named «דובר …»
    const base = tx(talk(), [{ op: 'add_caption_track', args: { mode: 'transcript' } }]).doc;
    const dup = structuredClone(base);
    const seq = dup.sequences[dup.mainSequenceId]!;
    const src = seq.tracks.find((t) => t.kind === 'caption')!;
    src.caption!.style.color = '#00FF00';
    seq.tracks.push({ ...structuredClone(src), id: 'trk_c2', name: 'דובר 1', hidden: true }, { ...structuredClone(src), id: 'trk_c3', name: 'דובר 2', hidden: true });
    expect(duplicateCaptionGroups(seq)).toEqual([{ keep: src.id, copies: ['trk_c2', 'trk_c3'] }]);
    const r = tx(dup, [{ op: 'remove_duplicate_caption_tracks', args: {} }]);
    expect(captionTracks(r.doc).map((t) => [t.id, t.caption!.style.color])).toEqual([[src.id, '#00FF00']]);
    expect(r.results[0]!.output).toMatchObject({ removedTrackIds: ['trk_c2', 'trk_c3'], keptTrackIds: [src.id], lockedKept: [] });
    const back = structuredClone(r.doc);
    restoreEntities(back, diffEntities(dup, r.doc).map((x) => ({ id: x.id, state: x.before })));
    expect(back).toEqual(dup);
    expect(code(() => tx(r.doc, [{ op: 'remove_duplicate_caption_tracks', args: {} }]))).toBe('invalid_args');
  });
  it('manual tracks with identical cues are copies; different cues are not', () => {
    let d = tx(talk(), [{ op: 'add_caption_track', args: { mode: 'manual' } }, { op: 'add_caption_track', args: { mode: 'manual' } }]).doc;
    const [a, b] = captionTracks(d);
    d = tx(d, [{ op: 'add_cue', args: { trackId: a!.id, start: f(0), duration: f(30), text: 'היי' } }, { op: 'add_cue', args: { trackId: b!.id, start: f(0), duration: f(30), text: 'היי' } }]).doc;
    expect(duplicateCaptionGroups(d.sequences[d.mainSequenceId]!)).toEqual([{ keep: a!.id, copies: [b!.id] }]);
    d = tx(d, [{ op: 'update_cue', args: { clipId: captionTracks(d)[1]!.clips[0]!.id, text: 'שלום' } }]).doc;
    expect(duplicateCaptionGroups(d.sequences[d.mainSequenceId]!)).toEqual([]);
  });
});

describe('the refusals of the caption-track rules are worded in Hebrew', () => {
  it('each refusal message is matched by a Hebrew pattern that names the next step', async () => {
    const { translateRefusal } = await import('../../i18n/src/refusals.ts');
    const msg = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return ''; };
    let d = tx(talk(), [{ op: 'add_caption_track', args: { mode: 'transcript' } }]).doc;
    const none = msg(() => tx(d, [{ op: 'remove_duplicate_caption_tracks', args: {} }]));
    const tid = captionTracks(d)[0]!.id;
    d = tx(d, [{ op: 'update_track', args: { trackId: tid, locked: true } }]).doc;
    const locked = msg(() => tx(d, [{ op: 'add_caption_track', args: { mode: 'transcript' } }]));
    const dup = structuredClone(d);
    const seq = dup.sequences[dup.mainSequenceId]!;
    seq.tracks.push({ ...structuredClone(seq.tracks.find((t) => t.id === tid)!), id: 'trk_x', hidden: true });
    const allLocked = msg(() => tx(dup, [{ op: 'remove_duplicate_caption_tracks', args: {} }]));
    for (const m of [none, locked, allLocked]) expect(translateRefusal('he', m), m).toMatch(/אפשר|אין מה/);
  });
});
