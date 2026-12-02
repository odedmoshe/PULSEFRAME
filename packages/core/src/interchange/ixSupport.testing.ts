/**
 * Test support for interchange (wave 8): a small project built through the registered ops, one undo as the
 * store does it. Never imported by product code (only *.test.ts import it); it opens no file (the folder's purity walk reads it too).
 */
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, diffEntities, restoreEntities, type OpCall, type ProjectDocument } from '../index.ts';

let n = 0;
export const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `ix${n++}_`, actor: 'test', allowInternal });
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
let h = 0;
const hash = () => `sha256:${(++h).toString(16).padStart(64, '0')}`;
export function videoAsset(name: string, seconds: number, rate = { num: 24, den: 1 }, withAudio = true) {
  return { kind: 'video' as const, name, contentHash: hash(), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(seconds, 1),
    video: { width: 640, height: 360, frameRate: rate, codec: 'h264', rotation: 0, frameCount: Math.round((seconds * rate.num) / rate.den) },
    ...(withAudio ? { audio: { sampleRate: 48000, channels: 2, codec: 'aac' } } : {}), provenance: prov };
}
export function audioAsset(name: string, seconds: number) {
  return { kind: 'audio' as const, name, contentHash: hash(), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(seconds, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: prov };
}
export function imageAsset(name: string) {
  return { kind: 'image' as const, name, contentHash: hash(), byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.rt(5, 1), image: { width: 64, height: 64, codec: 'png', hasAlpha: false }, provenance: prov };
}
export function lutAsset(name: string) {
  return { kind: 'lut' as const, name, contentHash: hash(), byteSize: 1, container: 'cube', mimeType: 'text/plain', duration: T.ZERO, lut: { size: 2, title: null }, provenance: prov };
}
/** A project at `rate` with these assets imported; returns the doc and the asset ids by name. */
export function projectWith(rate: { num: number; den: number }, assets: { name: string }[]) {
  let doc = createProject({ id: `prj_ix${n++}`, name: 'ix', frameRate: rate });
  const ids: Record<string, string> = {};
  for (const a of assets) {
    const r = tx(doc, [{ op: 'import_asset', args: { asset: a } }], true);
    doc = r.doc;
    ids[a.name] = r.results[0]!.output!.assetId as string;
  }
  return { doc, ids };
}
/** One undo, as the store does it (a full entity diff). */
export function undone(before: ProjectDocument, after: ProjectDocument): ProjectDocument {
  const back = structuredClone(after);
  restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before })));
  return back;
}
