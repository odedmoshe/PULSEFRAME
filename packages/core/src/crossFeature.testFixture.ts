/**
 * Test support of the cross-feature audit (2026-12-02, part xfeat): one project whose clips carry every optional field of their type
 * at once, built through the operations. Labelled fixture: nothing is decoded, no provider ran. Used by core crossFeatureSeams.test.ts
 * and clipFieldSites.test.ts and by engine crossFeature.property.test.ts.
 */
import { expect } from 'vitest';
import * as T from '@pulseframe/time';
import { applyTransaction, createProject, validateProject, type Clip, type OpCall, type ProjectDocument } from './index.ts';

export const R = { num: 30000, den: 1001 };
export const f = (k: number) => T.frameTime(k, R);
let n = 0;
export const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `xf${n++}_`, actor: 'test', allowInternal });
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
export const video = (c: string) => ({ kind: 'video' as const, name: `${c}.mp4`, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: f(600), video: { width: 1280, height: 720, frameRate: R, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });
const still = { kind: 'image' as const, name: 'p.png', contentHash: `sha256:${'3'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: prov };
const ELLIPSE = { source: 'shape' as const, shape: 'ellipse' as const, x: 0.1, y: -0.05, width: 0.3, height: 0.5 };
const stroke = { brush: 'marker', color: '#ffcc00', width: 80, at: 0, x: [1000, 1100, 1200, 1300, 1400], y: [-500, -500, -400, -300, -300], t: [0, 400, 800, 1200, 1600] };
const out = (r: ReturnType<typeof tx>, i: number, key: string) => r.results[i]!.output![key] as string;

export function kitchenSink() {
  let r = tx(createProject({ id: 'prj_xf', name: 'xf', width: 1920, height: 1080, frameRate: R }), [{ op: 'import_asset', args: { asset: video('1') } }, { op: 'import_asset', args: { asset: video('2') } }, { op: 'import_asset', args: { asset: still } }], true);
  const A = out(r, 0, 'assetId'), B = out(r, 1, 'assetId'), S = out(r, 2, 'assetId');
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: A, start: f(0), duration: f(30), sourceIn: f(0) } },
    { op: 'add_clip', args: { assetId: A, start: f(30), duration: f(150), sourceIn: f(60) } },
    { op: 'add_track', args: { kind: 'video' } },
    { op: 'add_text', args: { text: 'כותרת {date}', start: f(10), duration: f(160) } },
    { op: 'add_variant', args: { profileId: 'vertical-9x16' } },
    { op: 'add_cue', args: { start: f(20), duration: f(60), text: 'שלום Hello' } },
  ]);
  const pre = out(r, 0, 'clipId'), pic = out(r, 1, 'clipId'), snd = out(r, 1, 'audioClipId'), V1 = out(r, 1, 'trackId'), V2 = out(r, 2, 'trackId'), title = out(r, 3, 'clipId'), fmt = out(r, 4, 'variantId'), cue = out(r, 5, 'clipId');
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: S, start: f(0), duration: f(200), trackId: V2 } },
    { op: 'create_motion_track', args: { assetId: A, kind: 'point', frame: 0, x: 5000, y: 5000 } },
    { op: 'add_ink', args: { start: f(170), duration: f(90), strokes: [stroke] } },
  ]);
  const photo = out(r, 0, 'clipId'), mt = out(r, 1, 'motionTrackId'), ink = out(r, 2, 'clipId');
  r = tx(r.doc, [
    { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: f(0), value: -0.2 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'x', time: f(149), value: 0.3 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'opacity', time: f(20), value: 0.4 } },
    { op: 'set_keyframe', args: { clipId: pic, property: 'opacity', time: f(100), value: 1 } },
    { op: 'add_effect', args: { clipId: pic, type: 'blur.gaussian' } },
    { op: 'set_clip_blend', args: { clipId: pic, mode: 'screen' } },
    { op: 'set_clip_mask', args: { clipId: pic, mask: { shape: 'ellipse' } } },
    { op: 'set_redact_region', args: { clipId: pic, region: { x: 0.45, y: 0.4, width: 0.3, height: 0.3 } } },
    { op: 'set_clip_subject', args: { clipId: pic, subject: ELLIPSE } },
    { op: 'set_clip_impact', args: { clipId: pic, moment: f(120) } },
    { op: 'set_transition', args: { clipId: pic, type: 'dissolve', frames: 10 } },
    { op: 'set_clip_fades', args: { clipId: snd, fadeIn: f(15), fadeOut: f(20) } },
    { op: 'set_volume_keyframe', args: { clipId: snd, time: f(30), value: 1 } },
    { op: 'set_volume_keyframe', args: { clipId: snd, time: f(90), value: 0.25 } },
    { op: 'add_audio_effect', args: { clipId: snd, type: 'space.echo', params: { delayMs: 250, repeats: 4 } } },
    { op: 'set_clip_depth', args: { clipId: photo, depth: { v: 1, base: { kind: 'ramp', horizon: 400 }, strokes: [{ layer: 'near', size: 120, pts: [500, 600, 520, 640] }] } } },
    { op: 'set_clip_subject', args: { clipId: photo, subject: ELLIPSE } },
    { op: 'set_keyframe', args: { clipId: title, property: 'scale', time: f(0), value: 0.8 } },
    { op: 'set_keyframe', args: { clipId: title, property: 'scale', time: f(150), value: 1.2 } },
    { op: 'set_text_animation', args: { clipId: title, animation: { by: 'word', in: 'rise', out: 'fade', loop: 'wave', inFrames: 12, outFrames: 10 } } },
    { op: 'set_text_fields', args: { clipId: title, enabled: true } },
    { op: 'set_clip_behind', args: { clipIds: [title, ink], behind: true } },
    { op: 'set_clip_follow', args: { clipId: title, follow: { motionTrackId: mt, targetTrackId: V1, scale: false, smooth: 0 } } },
    { op: 'set_caption_cue_style', args: { trackId: '$captionTrack', cueId: cue, style: { color: '#FF0000' } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: pic, transform: { y: 0.1 } } },
    { op: 'set_variant_keyframes', args: { variantId: fmt, clipId: pic, keys: { x: [{ time: f(0), value: 0.1, easing: 'linear' }, { time: f(140), value: -0.1, easing: 'linear' }] } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: title, textStyle: { sizeFrac: 0.09 } } },
    { op: 'set_variant_override', args: { variantId: fmt, clipId: ink, hidden: true } },
    { op: 'add_adjustment', args: { span: { start: f(40), duration: f(100) }, effects: [{ type: 'color.grayscale' }], target: { clipId: pic } } },
  ].map((o) => (o.args.trackId === '$captionTrack' ? { ...o, args: { ...o.args, trackId: Object.values(r.doc.sequences)[0]!.tracks.find((t) => t.kind === 'caption')!.id } } : o)) as OpCall[]);
  const adj = r.results[r.results.length - 1]!.output!.clipId as string;
  const fx = (r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === pic) as Clip & { effects: { id: string }[] }).effects[0]!.id;
  const adjFx = (r.doc.sequences[r.doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === adj) as Clip & { effects: { id: string }[] }).effects[0]!.id;
  r = tx(r.doc, [
    { op: 'set_effect_keyframe', args: { clipId: pic, effectId: fx, param: 'radius', time: f(10), value: 0.01 } },
    { op: 'set_effect_keyframe', args: { clipId: pic, effectId: fx, param: 'radius', time: f(110), value: 0.1 } },
    { op: 'set_effect_keyframe', args: { clipId: adj, effectId: adjFx, param: 'amount', time: f(0), value: 0 } },
    { op: 'set_effect_keyframe', args: { clipId: adj, effectId: adjFx, param: 'amount', time: f(99), value: 1 } },
    { op: 'set_clip_mask', args: { clipId: adj, mask: { shape: 'ellipse', width: 0.5, height: 0.5, invert: true } } },
    // clip-local clocks (D1): a confetti burst on the photo, and a manual cue long enough to page
    { op: 'add_effect', args: { clipId: photo, type: 'overlay.confetti', params: { mode: 'burst' } } },
    { op: 'add_cue', args: { start: f(120), duration: f(120), text: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twentyfour twentyfive twentysix' } },
  ]);
  expect(validateProject(r.doc)).toEqual([]);
  const longCue = r.results[r.results.length - 1]!.output!.clipId as string;
  return { doc: r.doc, A, B, S, pre, pic, snd, V1, V2, title, fmt, cue, longCue, photo, mt, ink, adj };
}
