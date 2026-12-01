/**
 * apply_engine_result (wave 8 engines; engineOps.ts) through the shared apply body (mediaApply.ts, verify C2): a video WITH sound is
 * placed with its linked sound; replacing a camera file (picture + linked sound) in two sequences is one transaction and one undo; a
 * picture-only result unlinks the camera's sound and lists it (the route's warning engine_sound_unlinked); replaceClipId on a sound clip
 * with a picture-only result is refused engine_then_kind; library only imports every output and dedups by hash. Fixtures are
 * hand-built assets with hand-written engine records (labelled: no engine ran here).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, creativeProjection, diffEntities, findClip, OpError, restoreEntities, validateProject, type OpCall, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const hash = (c: string) => `sha256:${c.repeat(64)}`;
const camera = { kind: 'video', name: 'camera.mp4', contentHash: hash('1'), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: f(300),
  video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' },
  provenance: { origin: 'fixture', importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' } };
const OUTPUTS = [{ name: 'clean', kind: 'video', ext: 'mp4' }, { name: 'wave', kind: 'video', ext: 'webm', expect: { alpha: true } }, { name: 'snd', kind: 'audio', ext: 'wav' }];
const record = (output: string) => ({ v: 1, engine: 'ffmpeg', engineVersion: '6.1.1', engineSha256: hash('f'), descriptorVersion: '1.0.0', mode: 'argv', argsSha256: hash('9'), argCount: 6,
  inputs: { src: { assetId: 'ast_any' } }, outputs: OUTPUTS, output, jobId: 'job_t', logSha256: hash('8'), seconds: 2, warnings: [] });
const prov = (output: string) => ({ origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'agent:x', engine: record(output) });
/** an argv hqdn3d copy: with its sound (`-c:a copy`) or picture only */
const clean = (c: string, sound: boolean, frames = 300) => ({ ...camera, name: `clean-${c}.mp4`, contentHash: hash(c), duration: f(frames), video: { ...camera.video, frameCount: frames }, ...(sound ? {} : { audio: undefined }), provenance: prov('clean') });
const wave = (c: string) => ({ kind: 'video', name: 'wave.webm', contentHash: hash(c), byteSize: 1, container: 'webm', mimeType: 'video/webm', duration: f(90), video: { width: 640, height: 360, frameRate: R, codec: 'vp9', rotation: 0, frameCount: 90, hasAlpha: true }, provenance: prov('wave') });
const snd = (c: string) => ({ kind: 'audio', name: 'snd.wav', contentHash: hash(c), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: f(90), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s24le' }, provenance: prov('snd') });

let seedN = 0;
const tx = (doc: ProjectDocument, ops: OpCall[]) => applyTransaction(doc, ops, { idSeed: `e${seedN++}_`, actor: 'agent:a', allowInternal: true });
const call = (args: Record<string, unknown>): OpCall => ({ op: 'apply_engine_result', args });
const out = (r: ReturnType<typeof tx>, i = 0) => r.results[i]!.output as Record<string, any>;
const undoOf = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
const refusal = (doc: ProjectDocument, ops: OpCall[]): OpError => { try { tx(doc, ops); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('accepted'); };
const assetOf = (d: ProjectDocument, id: string) => { const c = findClip(d, id)!.clip; return c.type === 'media' ? c.assetId : null; };
const linked = (d: ProjectDocument, a: string, b: string) => { const x = findClip(d, a)!.clip as { linkGroupId?: string | null }, y = findClip(d, b)!.clip as { linkGroupId?: string | null }; return !!x.linkGroupId && x.linkGroupId !== null && x.linkGroupId === y.linkGroupId; };

/** The camera file placed with its linked sound in the main sequence and again in a second sequence. */
function setup() {
  let r = tx(createProject({ id: 'p', name: 'p', frameRate: R }), [{ op: 'import_asset', args: { asset: camera } }]);
  const cam = out(r).assetId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { assetId: cam, start: f(0), duration: f(60) } }, { op: 'add_sequence', args: { name: 'Short' } }]);
  const main = out(r) as { clipId: string; audioClipId: string };
  const second = out(r, 1).sequenceId as string;
  r = tx(r.doc, [{ op: 'add_clip', args: { sequenceId: second, assetId: cam, start: f(0), duration: f(30) } }]);
  return { doc: r.doc, cam, main, other: out(r) as { clipId: string; audioClipId: string }, second };
}

describe('apply_engine_result', () => {
  it('place a video WITH sound: a new picture track and a clip with its linked sound; the record is kept; one undo removes all of it', () => {
    const d0 = createProject({ id: 'p', name: 'p', frameRate: R });
    const r = tx(d0, [call({ assets: [clean('2', true)], primary: 'clean', place: { start: f(15) } })]);
    const o = out(r);
    expect(o.assetIds).toEqual({ clean: o.primaryAssetId });
    expect(typeof o.clipId).toBe('string');
    expect(typeof o.linkedClipId).toBe('string');
    expect(findClip(r.doc, o.linkedClipId)!.track.kind).toBe('audio');
    expect(linked(r.doc, o.clipId, o.linkedClipId)).toBe(true);
    expect(T.eq(findClip(r.doc, o.clipId)!.clip.start, f(15))).toBe(true);
    expect(r.doc.assets[o.primaryAssetId]!.provenance.engine!.output).toBe('clean');
    expect(validateProject(r.doc)).toEqual([]);
    expect(creativeProjection(undoOf(d0, r.doc))).toBe(creativeProjection(d0));
  });
  it('replaceAssetId with a result that has sound: the camera clips in two sequences and their linked sound take it, stay linked, one undo restores both', () => {
    const { doc, cam, main, other } = setup();
    const r = tx(doc, [call({ assets: [clean('3', true)], primary: 'clean', replaceAssetId: cam })]);
    const o = out(r);
    expect([...o.replacedClipIds].sort()).toEqual([main.clipId, main.audioClipId, other.clipId, other.audioClipId].sort());
    expect(o.unlinkedClipIds).toBeUndefined();
    for (const id of [main.clipId, main.audioClipId, other.clipId, other.audioClipId]) expect(assetOf(r.doc, id)).toBe(o.primaryAssetId);
    expect(linked(r.doc, main.clipId, main.audioClipId) && linked(r.doc, other.clipId, other.audioClipId)).toBe(true);
    expect(validateProject(r.doc)).toEqual([]);
    expect(creativeProjection(undoOf(doc, r.doc))).toBe(creativeProjection(doc));
  });
  it('replaceAssetId with a picture-only result: the picture clips take it; the sound clips keep the camera file, are unlinked and listed (engine_sound_unlinked)', () => {
    const { doc, cam, main, other } = setup();
    const r = tx(doc, [call({ assets: [clean('4', false)], primary: 'clean', replaceAssetId: cam })]);
    const o = out(r);
    expect([...o.replacedClipIds].sort()).toEqual([main.clipId, other.clipId].sort());
    expect([...o.unlinkedClipIds].sort()).toEqual([main.audioClipId, other.audioClipId].sort());
    expect(assetOf(r.doc, main.audioClipId)).toBe(cam);
    expect(linked(r.doc, main.clipId, main.audioClipId)).toBe(false);
    expect(creativeProjection(undoOf(doc, r.doc))).toBe(creativeProjection(doc));
  });
  it('replaceClipId on a camera picture clip with a sound result: that clip and its sound follow; the clip in the other sequence keeps the camera file', () => {
    const { doc, cam, main, other } = setup();
    const r = tx(doc, [call({ assets: [clean('5', true)], primary: 'clean', replaceClipId: main.clipId })]);
    const o = out(r);
    expect([...o.replacedClipIds].sort()).toEqual([main.clipId, main.audioClipId].sort());
    expect(T.eq(findClip(r.doc, main.clipId)!.clip.start, findClip(doc, main.clipId)!.clip.start)).toBe(true);
    expect(T.eq(findClip(r.doc, main.clipId)!.clip.duration, f(60))).toBe(true);
    expect(assetOf(r.doc, other.clipId)).toBe(cam);
  });
  it('replaceClipId on a SOUND clip with a picture-only result is refused engine_then_kind and changes nothing', () => {
    const { doc, main } = setup();
    const e = refusal(doc, [call({ assets: [clean('6', false)], primary: 'clean', replaceClipId: main.audioClipId })]);
    expect(e.code).toBe('incompatible');
    expect(e.details.why).toBe('engine_then_kind');
  });
  it('library only: every output imported (by name), the same bytes again are deduplicated, no clip added', () => {
    const d0 = createProject({ id: 'p', name: 'p', frameRate: R });
    const r = tx(d0, [call({ assets: [wave('a'), snd('b')], primary: 'wave' })]);
    const o = out(r);
    expect(Object.keys(o.assetIds).sort()).toEqual(['snd', 'wave']);
    expect(o.deduplicated).toBe(false);
    expect(Object.keys(r.doc.assets).length).toBe(2);
    const again = tx(r.doc, [call({ assets: [wave('a'), snd('b')], primary: 'wave' })]);
    expect(out(again).assetIds).toEqual(o.assetIds);
    expect(out(again).deduplicated).toBe(true);
    expect(Object.keys(again.doc.assets).length).toBe(2);
    expect(r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips)).toEqual([]);
  });
  it('refusals: no record, a primary naming nothing, several then-kinds, a replace nobody shows, a result too short', () => {
    const { doc, cam, main } = setup();
    const noRec = { ...wave('c'), provenance: { origin: 'generated', importedAt: '2026-11-26T00:00:00Z', importedBy: 'x' } };
    expect(refusal(doc, [call({ assets: [noRec], primary: 'wave' })]).details.why).toBe('engine_no_record');
    expect(refusal(doc, [call({ assets: [wave('c')], primary: 'nope' })]).details.why).toBe('engine_no_primary');
    expect(refusal(doc, [call({ assets: [wave('c')], primary: 'wave', place: { start: f(0) }, replaceClipId: main.clipId })]).details.why).toBe('engine_one_then');
    expect(refusal(doc, [call({ assets: [wave('c')], primary: 'wave', replaceAssetId: 'ast_none' })]).details.why).toBe('engine_replace_unused');
    const short = refusal(doc, [call({ assets: [clean('7', true, 20)], primary: 'clean', replaceAssetId: cam })]);
    expect(short.details.why).toBe('engine_too_short');
    expect(short.message).toMatch(/needs \d+ frames/);
  });
});
