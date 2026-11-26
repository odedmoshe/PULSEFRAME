/**
 * Test support for «מאחורי הדמות» (wave 8 behind): a project built through the operations. Labelled fixture files only (nothing measured).
 * Builders may import it (behindSubjectContracts.test.ts, subjectCopies.test.ts, the engine and preflight tests).
 */
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, findClip, type MediaClip, type OpCall, type ProjectDocument } from './index.ts';

export const R = { num: 30, den: 1 };
export const f = (k: number) => T.frameTime(k, R);
let n = 0;
export const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `s${n++}_`, actor: 'test', allowInternal });
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00Z', importedBy: 'test' };
const video = (c: string) => ({ kind: 'video' as const, name: `${c}.mp4`, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: f(240), video: { width: 1280, height: 720, frameRate: R, codec: 'h264', rotation: 0, frameCount: 240 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'3'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: prov };
const out = (r: ReturnType<typeof tx>, i: number, key: string) => r.results[i]!.output![key] as string;
export const clipOf = <C = MediaClip>(d: ProjectDocument, id: string) => findClip(d, id)!.clip as C;

/** Video A on V1 (with its sound), video B on V2, a still on V3, a title and a caption; a point track on A and one on B. */
export function behindSetup() {
  let r = tx(createProject({ id: 'prj_b', name: 'B', width: 1920, height: 1080 }), [{ op: 'import_asset', args: { asset: video('1') } }, { op: 'import_asset', args: { asset: video('2') } }, { op: 'import_asset', args: { asset: still } }], true);
  const A = out(r, 0, 'assetId'), B = out(r, 1, 'assetId'), S = out(r, 2, 'assetId');
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: A, start: f(0), duration: f(120) } },
    { op: 'add_clip', args: { assetId: B, start: f(0), duration: f(60), withLinkedAudio: false } },
    { op: 'add_clip', args: { assetId: S, start: f(0), duration: f(60) } },
    { op: 'add_text', args: { text: 'יום הולדת 5', start: f(0), duration: f(60) } },
  ]);
  const pic = out(r, 0, 'clipId'), sound = out(r, 0, 'audioClipId'), V1 = out(r, 0, 'trackId'), picB = out(r, 1, 'clipId'), stillClip = out(r, 2, 'clipId'), title = out(r, 3, 'clipId');
  r = tx(r.doc, [{ op: 'create_motion_track', args: { assetId: A, kind: 'point', frame: 0, x: 5000, y: 5000 } }, { op: 'create_motion_track', args: { assetId: B, kind: 'region', frame: 0, x: 5000, y: 5000, w: 1000, h: 1000 } }]);
  return { doc: r.doc, A, B, S, pic, sound, V1, picB, stillClip, title, mtA: out(r, 0, 'motionTrackId'), mtB: out(r, 1, 'motionTrackId') };
}
