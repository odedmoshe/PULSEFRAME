/** The live grade preview's document (W2; grade-verify C3). */
import { describe, expect, it, vi } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, findClip, type EffectInstance, type ProjectDocument } from '@pulseframe/core';
import { gradePreviewDoc } from './gradePreview.ts';

// ---- labelled stand-ins (test only): the store needs localStorage and window; the player is a spy ----
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
vi.stubGlobal('window', globalThis);
const { Editor } = await import('../store.ts');
// ---- end of stand-ins ----

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const tx = (doc: ProjectDocument, ops: Parameters<typeof applyTransaction>[1], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `gp${Math.random().toString(36).slice(2, 6)}_`, actor: 't', allowInternal });
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const video = { kind: 'video' as const, name: 'v.mp4', contentHash: `sha256:${'a'.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(8, 1), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov };
const CURVES = { master: [[0, 0], [64, 40], [192, 210], [255, 255]] as [number, number][] };

function build() {
  let r = tx(createProject({ id: 'prj_gp', name: 'gp', frameRate: R }), [{ op: 'import_asset', args: { asset: video } }], true);
  const asset = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId: asset, start: f(0), duration: f(120) } }, { op: 'add_clip', args: { assetId: asset, start: f(120), duration: f(60) } }, { op: 'add_text', args: { text: 'x', start: f(0), duration: f(30) } }]);
  const [a, b, title] = r.results.map((x) => x.output!.clipId as string);
  return { doc: r.doc, a: a!, b: b!, title: title!, sound: r.results[0]!.output!.audioClipId as string };
}
const gradeOf = (d: ProjectDocument, id: string): EffectInstance | undefined => (findClip(d, id)!.clip.effects ?? []).find((e) => e.type === 'color.grade');
const withGrade = (s: ReturnType<typeof build>) => tx(s.doc, [{ op: 'set_colour_grade', args: { clipId: s.a, params: { exposure: 0.5 } } }, { op: 'set_grade_curves', args: { clipId: s.a, curves: CURVES } }]).doc;

describe('gradePreviewDoc (W2)', () => {
  it('replaces the first color.grade of the clip with the previewed curves and params (same id); the input document is unchanged (deep-equal before and after)', () => {
    const s = build();
    const doc = withGrade(s);
    const before = structuredClone(doc);
    const idBefore = gradeOf(doc, s.a)!.id;
    const out = gradePreviewDoc(doc, s.a, { curves: { master: [[0, 0], [128, 100], [255, 255]] }, params: { contrast: 1.4 } });
    const g = gradeOf(out, s.a)!;
    expect(g.id).toBe(idBefore);
    expect(g.curves).toEqual({ master: [[0, 0], [128, 100], [255, 255]] });
    expect(g.params.contrast).toBe(1.4);
    expect(g.params.exposure).toBe(0.5);
    expect(doc).toEqual(before);
    // sliders only: the stored curves stay
    expect(gradeOf(gradePreviewDoc(doc, s.a, { params: { exposure: 1 } }), s.a)!.curves).toEqual(CURVES);
  });
  it('copies only the path to the clip: other sequences, tracks and clips are the same objects (===)', () => {
    const s = build();
    const two = tx(s.doc, [{ op: 'add_sequence', args: { name: 'Short', tracks: 'empty' } }]).doc;
    const out = gradePreviewDoc(two, s.a, { curves: CURVES });
    const other = Object.keys(two.sequences).find((k) => k !== two.mainSequenceId)!;
    expect(out.sequences[other]).toBe(two.sequences[other]);
    expect(out.assets).toBe(two.assets);
    const seq = two.sequences[two.mainSequenceId]!, seqOut = out.sequences[two.mainSequenceId]!;
    expect(seqOut).not.toBe(seq);
    const sameTracks = seq.tracks.filter((t, i) => seqOut.tracks[i] === t).length;
    expect(sameTracks).toBe(seq.tracks.length - 1);
    const track = seq.tracks.find((t) => t.clips.some((c) => c.id === s.a))!;
    const trackOut = seqOut.tracks.find((t) => t.id === track.id)!;
    expect(trackOut.clips.find((c) => c.id === s.b)).toBe(track.clips.find((c) => c.id === s.b));
  });
  it('adds a neutral grade in memory when the clip has none (after a time effect); curves null shows the grade without curves', () => {
    const s = build();
    expect(gradeOf(s.doc, s.a)).toBeUndefined();
    const out = gradePreviewDoc(s.doc, s.a, { curves: CURVES });
    expect(gradeOf(out, s.a)!.curves).toEqual(CURVES);
    expect(gradeOf(s.doc, s.a)).toBeUndefined();
    const timed = tx(s.doc, [{ op: 'add_effect', args: { clipId: s.a, type: 'time.echo' } }]).doc;
    const first = (findClip(timed, s.a)!.clip.effects ?? [])[0]!;
    const outTimed = gradePreviewDoc(timed, s.a, { curves: CURVES });
    const list = findClip(outTimed, s.a)!.clip.effects!;
    expect(list[0]!.id).toBe(first.id);
    expect(list[1]!.type).toBe('color.grade');
    const cured = withGrade(s);
    expect(gradeOf(gradePreviewDoc(cured, s.a, { curves: null }), s.a)!.curves).toBeUndefined();
    expect(gradeOf(cured, s.a)!.curves).toEqual(CURVES);
  });
  it('a caption, a sound clip or an unknown id gives the document itself', () => {
    const s = build();
    expect(gradePreviewDoc(s.doc, s.sound, { curves: CURVES })).toBe(s.doc);
    expect(gradePreviewDoc(s.doc, 'clip_nope', { curves: CURVES })).toBe(s.doc);
    const cap = tx(s.doc, [{ op: 'add_caption_track', args: { mode: 'manual' } }]).doc;
    const cue = tx(cap, [{ op: 'add_cue', args: { start: f(0), duration: f(30), text: 'cue' } }]).doc;
    const cueId = cue.sequences[cue.mainSequenceId]!.tracks.find((t) => t.kind === 'caption')!.clips[0]!.id;
    expect(gradePreviewDoc(cue, cueId, { curves: CURVES })).toBe(cue);
  });
  it('the store: previewGrade(id, preview) calls player.setPictureDoc with it; previewGrade(id, null) shows viewDoc again; sound is not restarted', () => {
    const s = build();
    const ed = new Editor();
    ed.set({ doc: s.doc, rawDoc: s.doc, revision: 1, lang: 'en' });
    const seen: ProjectDocument[] = [];
    const player = { setPictureDoc: (d: ProjectDocument) => { seen.push(d); }, play: vi.fn(), pause: vi.fn(), seek: vi.fn() };
    (ed as unknown as { player: unknown }).player = player;
    ed.previewGrade(s.a, { curves: CURVES });
    expect(gradeOf(seen[0]!, s.a)!.curves).toEqual(CURVES);
    ed.previewGrade(s.a, null);
    expect(seen[1]).toBe(ed.viewDoc);
    expect(ed.getState().revision).toBe(1);
    expect(player.play).not.toHaveBeenCalled();
    expect(player.pause).not.toHaveBeenCalled();
    expect(player.seek).not.toHaveBeenCalled();
  });
});
