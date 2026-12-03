/**
 * Per-caption style (owner 2026-12-01: «clicking a word/caption on the picture should open all style options for what I picked»).
 * set_caption_cue_style gives ONE caption fields of its own that win over its track's style; reset_caption_cue_style gives them back.
 * A manual cue keeps them on its clip; a transcript caption on the track by phrase. Exact undo; old projects unchanged.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, captionStyleFor, createProject, cueStyleOverrides, diffEntities, migrateProject, OpError, restoreEntities, type OpCall, type ProjectDocument, type Track } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
let n = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `cs${n++}_`, actor: 'test', allowInternal });
const asset = {
  kind: 'video' as const, name: 'talk.mp4', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' },
  provenance: { origin: 'fixture' as const, importedAt: '2026-11-14T00:00:00Z', importedBy: 'test' },
};
const caps = (d: ProjectDocument) => d.sequences[d.mainSequenceId]!.tracks.filter((t) => t.kind === 'caption');
const code = (fn: () => unknown) => { try { fn(); } catch (e) { return e instanceof OpError ? e.code : `non-op:${e}`; } return 'ok'; };
const msg = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return ''; };
const undo = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((x) => ({ id: x.id, state: x.before }))); return back; };

function manual() {
  let d = tx(createProject({ id: 'prj_cs', name: 'CS' }), [{ op: 'add_caption_track', args: { mode: 'manual' } }]).doc;
  d = tx(d, [{ op: 'add_cue', args: { start: f(0), duration: f(30), text: 'first' } }, { op: 'add_cue', args: { start: f(30), duration: f(30), text: 'second' } }]).doc;
  return d;
}
function transcript() {
  let r = tx(createProject({ id: 'prj_ct', name: 'CT' }), [{ op: 'import_asset', args: { asset } }], true);
  const assetId = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId, start: f(0) } }, { op: 'set_transcript', args: { assetId, language: 'he', segments: [{ start: T.rt(0, 1), duration: T.rt(2, 1), text: 'שלום לכולם' }, { start: T.rt(2, 1), duration: T.rt(2, 1), text: 'זה הטיול שלנו' }] } }, { op: 'add_caption_track', args: { mode: 'transcript' } }]);
  return { doc: r.doc, segs: r.doc.transcripts[assetId]!.segments.map((s) => s.id) };
}

describe('set_caption_cue_style: one caption, over the track style', () => {
  it('a manual cue: its own colour wins, the neighbour keeps the track style; fields merge; exact undo', () => {
    const d0 = manual();
    const t0 = caps(d0)[0]!;
    const [a, b] = t0.clips;
    const r = tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: a!.id, style: { color: '#FFCC00' } } }]);
    const r2 = tx(r.doc, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: a!.id, style: { sizeFrac: 0.08 } } }]);
    const t = caps(r2.doc)[0]!;
    expect(t.clips[0]!.type === 'caption' && t.clips[0]!.style).toEqual({ color: '#FFCC00', sizeFrac: 0.08 });
    expect(captionStyleFor(t, a!.id)).toMatchObject({ color: '#FFCC00', sizeFrac: 0.08, fontFamily: t.caption!.style.fontFamily });
    expect(captionStyleFor(t, b!.id)).toBe(t.caption!.style);
    expect(r2.results[0]!.output).toEqual({ trackId: t0.id, cueId: a!.id, fields: ['color', 'sizeFrac'] });
    // the track style changes later: the cue keeps its own colour and follows the rest
    const r3 = tx(r2.doc, [{ op: 'set_caption_style', args: { trackId: t0.id, style: { color: '#00FF00', fontWeight: 900 } } }]);
    expect(captionStyleFor(caps(r3.doc)[0]!, a!.id)).toMatchObject({ color: '#FFCC00', fontWeight: 900 });
    expect(captionStyleFor(caps(r3.doc)[0]!, b!.id)).toMatchObject({ color: '#00FF00', fontWeight: 900 });
    expect(undo(d0, r.doc)).toEqual(d0);
    expect(undo(r.doc, r2.doc)).toEqual(r.doc);
  });
  it('the cue keeps its style when split or moved (it lives on the clip)', () => {
    const d0 = manual();
    const t0 = caps(d0)[0]!;
    const a = t0.clips[0]!;
    let d = tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: a.id, style: { color: '#FFCC00' } } }]).doc;
    d = tx(d, [{ op: 'split_clip', args: { clipId: a.id, at: f(15) } }]).doc;
    const t = caps(d)[0]!;
    expect(t.clips.slice(0, 2).map((c) => captionStyleFor(t, c.id).color)).toEqual(['#FFCC00', '#FFCC00']);
  });
  it('a transcript caption: its own fields live on the track by phrase; the other phrase keeps the track style; exact undo', () => {
    const { doc: d0, segs } = transcript();
    const t0 = caps(d0)[0]!;
    const r = tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: segs[1]!, style: { color: '#FF0000', background: null } } }]);
    const t = caps(r.doc)[0]!;
    expect(t.caption!.cueStyles).toEqual({ [segs[1]!]: { color: '#FF0000', background: null } });
    expect(captionStyleFor(t, segs[1]!)).toMatchObject({ color: '#FF0000', background: null });
    expect(captionStyleFor(t, segs[0]!)).toBe(t.caption!.style);
    expect(undo(d0, r.doc)).toEqual(d0);
  });
  it('refusals: not a caption of that track, no field, a locked track, a track that is not a caption track; each worded in Hebrew with the next step', async () => {
    const { translateRefusal } = await import('../../i18n/src/refusals.ts');
    const d0 = manual();
    const t0 = caps(d0)[0]!;
    const { doc: dt, segs } = transcript();
    const tt = caps(dt)[0]!;
    const wrongCue = () => tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: 'cue_none', style: { color: '#FFCC00' } } }]);
    const wrongPhrase = () => tx(dt, [{ op: 'set_caption_cue_style', args: { trackId: tt.id, cueId: 'seg_none', style: { color: '#FFCC00' } } }]);
    const segOnManual = () => tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: segs[0]!, style: { color: '#FFCC00' } } }]);
    const empty = () => tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: t0.clips[0]!.id, style: {} } }]);
    const locked = tx(d0, [{ op: 'update_track', args: { trackId: t0.id, locked: true } }]).doc;
    expect([code(wrongCue), code(wrongPhrase), code(segOnManual), code(empty)]).toEqual(['not_found', 'not_found', 'not_found', 'invalid_args']);
    expect(code(() => tx(locked, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: t0.clips[0]!.id, style: { color: '#FFCC00' } } }]))).toBe('track_locked');
    const vid = tx(d0, [{ op: 'add_track', args: { kind: 'video' } }]);
    const vt = vid.results[0]!.output!.trackId as string;
    expect(code(() => tx(vid.doc, [{ op: 'set_caption_cue_style', args: { trackId: vt, cueId: 'x', style: { color: '#FFCC00' } } }]))).toBe('incompatible');
    const none = msg(() => tx(d0, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id, cueId: t0.clips[0]!.id } }]));
    const noneAll = msg(() => tx(d0, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id } }]));
    for (const m of [msg(wrongCue), msg(wrongPhrase), msg(empty), none, noneAll]) expect(translateRefusal('he', m), m).toMatch(/אפשר|אין מה/);
  });
});

describe('reset_caption_cue_style: back to the track style', () => {
  it('one caption, all its fields or some; every caption of the track; exact undo; nothing to reset is refused', () => {
    const d0 = manual();
    const t0 = caps(d0)[0]!;
    const [a, b] = t0.clips;
    const d1 = tx(d0, [
      { op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: a!.id, style: { color: '#FFCC00', sizeFrac: 0.08 } } },
      { op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: b!.id, style: { color: '#00FFFF' } } },
    ]).doc;
    // only the colour of the first
    const r1 = tx(d1, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id, cueId: a!.id, fields: ['color'] } }]);
    expect(cueStyleOverrides(caps(r1.doc)[0]!)).toEqual([{ cueId: a!.id, style: { sizeFrac: 0.08 } }, { cueId: b!.id, style: { color: '#00FFFF' } }]);
    // «apply to every caption of the track»: the track takes the colour and every caption's own colour goes, in one transaction
    const all = tx(d1, [{ op: 'set_caption_style', args: { trackId: t0.id, style: { color: '#FFCC00' } } }, { op: 'reset_caption_cue_style', args: { trackId: t0.id, fields: ['color'] } }]);
    const ta = caps(all.doc)[0]!;
    expect([captionStyleFor(ta, a!.id).color, captionStyleFor(ta, b!.id).color, captionStyleFor(ta, a!.id).sizeFrac]).toEqual(['#FFCC00', '#FFCC00', 0.08]);
    expect(cueStyleOverrides(ta)).toEqual([{ cueId: a!.id, style: { sizeFrac: 0.08 } }]);
    expect(all.results[1]!.output).toEqual({ trackId: t0.id, cueIds: [a!.id, b!.id] });
    expect(undo(d1, all.doc)).toEqual(d1);
    // every field of every caption: the clips are as before any style (no empty `style` left)
    const r2 = tx(d1, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id } }]);
    expect(caps(r2.doc)[0]!.clips).toEqual(t0.clips);
    expect(code(() => tx(r2.doc, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id } }]))).toBe('invalid_args');
    expect(code(() => tx(r1.doc, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id, cueId: a!.id, fields: ['color'] } }]))).toBe('invalid_args');
  });
  it('a transcript caption: the track holds no empty cueStyles after the reset', () => {
    const { doc: d0, segs } = transcript();
    const t0 = caps(d0)[0]!;
    const d1 = tx(d0, [{ op: 'set_caption_cue_style', args: { trackId: t0.id, cueId: segs[0]!, style: { fontWeight: 900 } } }]).doc;
    const r = tx(d1, [{ op: 'reset_caption_cue_style', args: { trackId: t0.id, cueId: segs[0]! } }]);
    expect(caps(r.doc)[0]).toEqual(t0);
    expect(undo(d1, r.doc)).toEqual(d1);
  });
});

describe('old projects', () => {
  it('a project saved before per-caption style migrates unchanged and every caption wears its track style', () => {
    const d = manual();
    const raw = JSON.parse(JSON.stringify(d));
    const m = migrateProject(raw);
    expect(m).toEqual(d);
    const t: Track = caps(m)[0]!;
    for (const c of t.clips) expect(captionStyleFor(t, c.id)).toBe(t.caption!.style);
    expect(cueStyleOverrides(t)).toEqual([]);
  });
});
