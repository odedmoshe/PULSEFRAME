/**
 * The shared apply body (mediaApply.ts; engines-verify "Lead decisions" and C2): replace only what the new file can serve, a linked
 * partner follows when the file can serve it and is unlinked (and listed) when it cannot, a clip in a second sequence is replaced too,
 * and a video with sound is placed with its sound. apply_made_clip runs on the same body (madeOps.test.ts keeps its behaviour).
 * Fixtures are hand-built assets (labelled: no engine ran).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyMediaResult, replaceableClips, applyTransaction, createProject, findClip, OpError, validateProject, type Asset, type MediaApplyRefusals, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);
const hash = (c: string) => `sha256:${c.repeat(64)}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const camera = { kind: 'video' as const, name: 'camera.mp4', contentHash: hash('1'), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: f(300), video: { width: 640, height: 360, frameRate: R, codec: 'h264', rotation: 0, frameCount: 300 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov };
const pictureOnly = (c: string, frames = 300): Omit<Asset, 'id'> => ({ ...camera, name: `clean-${c}.mp4`, contentHash: hash(c), duration: f(frames), video: { ...camera.video, frameCount: frames }, audio: undefined, provenance: prov } as Omit<Asset, 'id'>);
const withSound = (c: string): Omit<Asset, 'id'> => ({ ...camera, name: `clean-${c}.mp4`, contentHash: hash(c) } as Omit<Asset, 'id'>);
const refuse: MediaApplyRefusals = {
  replaceUnused: (id) => new OpError('not_found', `unused ${id}`),
  tooShort: (clipId, frames) => new OpError('out_of_bounds', `short ${clipId} ${frames}`),
  thenKind: (kind, then) => new OpError('incompatible', `kind ${kind} ${then}`),
};
let seed = 0;
const ctx = () => { let n = 0; const s = `ma${seed++}_`; return { newId: (p: string) => `${p}_${s}${n++}`, actor: 'test' }; };

/** The camera file, placed with its linked sound in the main sequence and again in a second sequence. */
function setup() {
  let r = applyTransaction(createProject({ id: 'prj_ma', name: 'ma', frameRate: R }), [{ op: 'import_asset', args: { asset: camera } }], { idSeed: 'ma_a', actor: 'test', allowInternal: true });
  const cam = r.results[0]!.output!.assetId as string;
  r = applyTransaction(r.doc, [{ op: 'add_clip', args: { assetId: cam, start: f(0), duration: f(60) } }, { op: 'add_sequence', args: { name: 'Short' } }], { idSeed: 'ma_b', actor: 'test' });
  const main = r.results[0]!.output as { clipId: string; audioClipId: string };
  const second = Object.keys(r.doc.sequences).find((k) => k !== r.doc.mainSequenceId)!;
  r = applyTransaction(r.doc, [{ op: 'add_clip', args: { sequenceId: second, assetId: cam, start: f(0), duration: f(30) } }], { idSeed: 'ma_c', actor: 'test' });
  const other = r.results[0]!.output as { clipId: string; audioClipId: string };
  return { doc: r.doc, cam, main, other };
}
const run = (doc: ProjectDocument, req: Omit<Parameters<typeof applyMediaResult>[1], 'by'>) => { const d = structuredClone(doc); const r = applyMediaResult(d, { by: 'test', ...req }, ctx(), refuse); expect(validateProject(d)).toEqual([]); return { d, r }; };
const assetOf = (d: ProjectDocument, clipId: string) => { const c = findClip(d, clipId)!.clip; return c.type === 'media' ? c.assetId : null; };

describe('shared apply body (mediaApply.ts, verify C2)', () => {
  it('replace everywhere with a picture-only file: both picture clips (two sequences) take it, the camera sound stays on the old file, unlinked and listed', () => {
    const { doc, cam, main, other } = setup();
    const { d, r } = run(doc, { asset: pictureOnly('2'), replaceAssetId: cam });
    expect(r.output.replacedClipIds!.sort()).toEqual([main.clipId, other.clipId].sort());
    expect(r.output.unlinkedClipIds!.sort()).toEqual([main.audioClipId, other.audioClipId].sort());
    expect(r.output.skippedClipIds!.sort()).toEqual([main.audioClipId, other.audioClipId].sort());
    expect(assetOf(d, main.clipId)).toBe(r.output.assetId);
    expect(assetOf(d, main.audioClipId)).toBe(cam);
    const pic = findClip(d, main.clipId)!.clip, snd = findClip(d, main.audioClipId)!.clip;
    expect(pic.type === 'media' && snd.type === 'media' && (pic.linkGroupId === null || pic.linkGroupId !== snd.linkGroupId)).toBe(true);
  });
  it('replace everywhere with a file that has sound: each picture clip and its linked sound take it together and stay linked; nothing unlinked', () => {
    const { doc, cam, main, other } = setup();
    const { d, r } = run(doc, { asset: withSound('3'), replaceAssetId: cam });
    expect(r.output.replacedClipIds!.sort()).toEqual([main.clipId, main.audioClipId, other.clipId, other.audioClipId].sort());
    expect(r.output.unlinkedClipIds).toBeUndefined();
    for (const id of [main.clipId, main.audioClipId, other.clipId, other.audioClipId]) expect(assetOf(d, id)).toBe(r.output.assetId);
    const pic = findClip(d, main.clipId)!.clip, snd = findClip(d, main.audioClipId)!.clip;
    expect(pic.type === 'media' && snd.type === 'media' && pic.linkGroupId !== null && pic.linkGroupId === snd.linkGroupId).toBe(true);
  });
  it('replace one clip: a sound clip cannot take a picture-only file (thenKind), a picture clip can; a shorter file names the clip and the frames', () => {
    const { doc, main } = setup();
    expect(() => run(doc, { asset: pictureOnly('4'), replaceClipId: main.audioClipId })).toThrow(/kind video replace a sound clip/);
    const { d, r } = run(doc, { asset: pictureOnly('4'), replaceClipId: main.clipId });
    expect(r.output.replacedClipIds).toEqual([main.clipId]);
    expect(assetOf(d, main.clipId)).toBe(r.output.assetId);
    expect(() => run(doc, { asset: pictureOnly('5', 20), replaceClipId: main.clipId })).toThrow(/short .* 60/);
  });
  it('a file nobody shows on a track it can serve is refused before anything is imported', () => {
    const { doc } = setup();
    const before = JSON.stringify(doc);
    expect(() => run(doc, { asset: pictureOnly('6'), replaceAssetId: 'ast_none' })).toThrow(/unused ast_none/);
    expect(JSON.stringify(doc)).toBe(before);
  });
  it('place: a video with sound is placed with its linked sound; a picture-only file without', () => {
    const { doc } = setup();
    const a = run(doc, { asset: withSound('7'), place: { start: f(90) } });
    expect(a.r.output.linkedClipId).toBeTruthy();
    expect(assetOf(a.d, a.r.output.linkedClipId!)).toBe(a.r.output.assetId);
    const b = run(doc, { asset: pictureOnly('8'), place: { start: f(90) } });
    expect(b.r.output.clipId).toBeTruthy();
    expect(b.r.output.linkedClipId).toBeUndefined();
  });
  it('replaceableClips is the rule apply uses: a sound-only or picture-only file serves only its own kind of track', () => {
    const { doc, cam, main } = setup();
    const sound = { ...withSound('9'), kind: 'audio' as const, video: undefined } as Omit<Asset, 'id'>;
    const a = replaceableClips(doc, pictureOnly('2'), cam);
    expect(a.served.length).toBe(2);
    expect(a.skipped.length).toBe(2);
    const b = replaceableClips(doc, sound, cam);
    expect(b.served.length).toBe(2);
    expect(b.served.every((x) => x.track.kind === 'audio')).toBe(true);
    expect(b.skipped).toContain(main.clipId);
    expect(() => run(doc, { asset: pictureOnly('3'), replaceAssetId: 'ast_none' })).toThrow(/unused/);
  });
});
