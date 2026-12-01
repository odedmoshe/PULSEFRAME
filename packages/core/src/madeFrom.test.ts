/**
 * Verify C1 (wave 8 engines; a floor: "licences told as they are"): the files an asset was made FROM include an engine run's media
 * inputs and the owner's media a made page read, so a waveform drawn over a library song carries the song's credit and its
 * non-commercial mark, a shared archive leaves it out like the song, and an edit by a recording's times names an engine copy of it as
 * an untimed copy instead of skipping it. Fixtures are hand-built (labelled: no engine and no page ran).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, archiveLibraryPlan, collectCredits, createProject, libraryOrigins, madeFromAssetIds, timingRelations, validateProject, type Asset, type LibraryRecord, type ProjectDocument } from './index.ts';

const R = { num: 30, den: 1 };
const hash = (c: string) => `sha256:${c.repeat(64)}`;
const AT = '2026-11-26T00:00:00Z';
const NC: LibraryRecord = { itemId: 'gold-c/song.wav', sourceId: 'gold-c', kind: 'music', title: 'Song', sourceSha256: 'c'.repeat(64), ledger: { item: 'gold-c' }, licence: { id: 'CC-BY-NC-4.0' }, credit: { text: 'Song by Somebody, CC BY-NC 4.0', placement: 'description' }, flags: { nonCommercial: true, diskOnly: true } };
const song = { kind: 'audio' as const, name: 'song.wav', contentHash: hash('1'), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(10, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'upload' as const, importedAt: AT, importedBy: 'user:local', library: NC } };
const engineRecord = (input: string) => ({
  v: 1 as const, engine: 'ffmpeg', engineVersion: '6.1.1', engineSha256: hash('e'), descriptorVersion: '1.0.0', mode: 'graph' as const, scriptSha256: hash('f'), scriptBytes: 120,
  inputs: { sound: { assetId: input } }, graphInputs: ['sound'], outputs: [{ name: 'wave', kind: 'video' as const, ext: 'webm', expect: { alpha: true } }], output: 'wave', jobId: 'job_fixture', logSha256: hash('9'), seconds: 1.5, warnings: [],
});
const wave = (input: string) => ({ kind: 'video' as const, name: 'wave.webm', contentHash: hash('2'), byteSize: 1, container: 'webm', mimeType: 'video/webm', duration: T.rt(10, 1),
  video: { width: 640, height: 360, frameRate: R, codec: 'vp9', rotation: 0, frameCount: 300, hasAlpha: true }, provenance: { origin: 'generated' as const, importedAt: AT, importedBy: 'agent:test', engine: engineRecord(input) } });

function setup(): { doc: ProjectDocument; songId: string; waveId: string } {
  let r = applyTransaction(createProject({ id: 'prj_mf', name: 'made from', frameRate: R }), [{ op: 'import_asset', args: { asset: song } }], { idSeed: 'mf0_', actor: 'test', allowInternal: true });
  const songId = r.results[0]!.output!.assetId as string;
  r = applyTransaction(r.doc, [{ op: 'import_asset', args: { asset: wave(songId) } }], { idSeed: 'mf1_', actor: 'test', allowInternal: true });
  const waveId = r.results[0]!.output!.assetId as string;
  // only the waveform is on the timeline: its duties must come from the song it was drawn from
  r = applyTransaction(r.doc, [{ op: 'add_clip', args: { assetId: waveId, start: T.ZERO, withLinkedAudio: false } }], { idSeed: 'mf2_', actor: 'test' });
  expect(validateProject(r.doc)).toEqual([]);
  return { doc: r.doc, songId, waveId };
}

describe('made from (verify C1): engine inputs and made pages carry their origins', () => {
  it('madeFromAssetIds is derived sources ∪ engine media inputs ∪ made assetIds, in that order, without repeats', () => {
    const a = { provenance: { origin: 'generated', importedAt: AT, importedBy: 'x', derived: { sourceAssetIds: ['a', 'b'] }, engine: { inputs: { x: { assetId: 'b' }, t: { textSha256: hash('3'), ext: 'ass', bytes: 3 }, f: { font: 'Heebo', files: [{ file: 'heebo.woff2', sha256: hash('4') }] }, y: { assetId: 'c' } } }, made: { assetIds: ['c', 'd'] } } } as unknown as Asset;
    expect(madeFromAssetIds(a)).toEqual(['a', 'b', 'c', 'd']);
  });
  it('a waveform drawn over an NC library song carries its credit and its non-commercial mark, and a shared archive leaves it out', () => {
    const { doc, songId, waveId } = setup();
    expect(libraryOrigins(doc, waveId).map((o) => o.asset.id)).toEqual([songId]);
    const credits = collectCredits(doc);
    expect(credits.lines.map((l) => l.text)).toEqual(['Song by Somebody, CC BY-NC 4.0']);
    expect(credits.nonCommercial.map((n) => n.assetId)).toEqual([songId]);
    expect(archiveLibraryPlan(doc).omitted.map((o) => o.assetId).sort()).toEqual([songId, waveId].sort());
  });
  it('a page that read a library file carries its duties too (made.assetIds)', () => {
    const { doc, songId, waveId } = setup();
    const a = doc.assets[waveId]!;
    const { engine: _e, ...rest } = a.provenance;
    const made = { v: 1, pageSha256: hash('5'), pageBytes: 10, fields: [], values: {}, frames: 300, width: 640, height: 360, browser: 'x', sandbox: 'chromium', assetIds: [songId], checks: { determinism: { frames: [0] }, flash: { black: { general: 0, red: 0 }, white: { general: 0, red: 0 } }, alpha: true } };
    const d2: ProjectDocument = { ...doc, assets: { ...doc.assets, [waveId]: { ...a, provenance: { ...rest, made } as Asset['provenance'] } } };
    expect(validateProject(d2)).toEqual([]);
    expect(collectCredits(d2).nonCommercial.map((n) => n.assetId)).toEqual([songId]);
  });
  it('an engine copy of a recording is an untimed copy for edits by the recording\'s times (never silently unrelated)', () => {
    const { doc, songId, waveId } = setup();
    expect(timingRelations(doc, songId)(waveId)).toEqual({ kind: 'untimed', viaAssetId: songId });
  });
});
