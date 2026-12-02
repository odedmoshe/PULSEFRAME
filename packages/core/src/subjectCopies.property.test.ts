/**
 * The second guard of verifier C3 (wave 8 subject W1): a pure property over random keyed clips at five frame rates — for split, insert_gap,
 * cut_range, freeze outside the hold and trim start (trim_clip and ripple_trim), the projected transformAt of every format at every
 * unchanged timeline frame is equal (Object.is per field) before and after. Plus the rows of overrideSites.allow.ts that are not shifts
 * (bake, refuse, drop, not-healable, no-carry) and the NAMED_SITES (replace_clip_asset / replace_clip_media keep the keys, the media
 * warning; slip / speed / reverse / speed ramp leave them; duplicate_clips and the portrait blur copy them verbatim).
 * The derived and cut-out assets are hand-built fixtures standing in for provider results (labelled: no provider ran).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, diffEntities, FORMAT_KEYS_DROPPED, FORMAT_KEYS_KEPT_ON_MEDIA, OpError, projectVariant, restoreEntities, SUBJECT_OPS_BUILT, SUBJECT_REFUSALS, transformAt,
  validateProject, type Clip, type Keyframe, type OpCall, type ProjectDocument, type SwitchAnglesOutput, type Transform,
} from './index.ts';
import { podcast, tx as mtx } from './multicam.testFixture.ts';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const RATES = [{ num: 24, den: 1 }, { num: 25, den: 1 }, { num: 30, den: 1 }, { num: 30000, den: 1001 }, { num: 60, den: 1 }];
const CASES = 8; // per rate and operation: 40 random documents each
let seq = 0;
const tx = (doc: ProjectDocument, ops: OpCall[], allowInternal = false) => applyTransaction(doc, ops, { idSeed: `sc${seq++}_`, actor: 'test', allowInternal });
const refusal = (fn: () => unknown): OpError => { try { fn(); } catch (e) { if (e instanceof OpError) return e; throw e; } throw new Error('not refused'); };
const undone = (before: ProjectDocument, after: ProjectDocument) => { const back = structuredClone(after); restoreEntities(back, diffEntities(before, after).map((c) => ({ id: c.id, state: c.before }))); return back; };
const allClips = (d: ProjectDocument) => Object.values(d.sequences).flatMap((s) => s.tracks.flatMap((t) => t.clips));
const clipOf = (d: ProjectDocument, id: string) => allClips(d).find((c) => c.id === id)!;
const ovOf = (d: ProjectDocument, v: string, c: string) => (Object.hasOwn(d.variants[v]!.overrides, c) ? d.variants[v]!.overrides[c] : undefined);

const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const videoOf = (rate: { num: number; den: number }, c = 'a') => ({ kind: 'video' as const, name: `${c}.mp4`, contentHash: `sha256:${c.repeat(64)}`, byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(40, 1), video: { width: 1920, height: 1080, frameRate: rate, codec: 'h264', rotation: 0, frameCount: Math.floor((40 * rate.num) / rate.den) }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });

const EASINGS = ['linear', 'linear', 'hold', 'ease-in', 'ease-out', 'ease-in-out', 'smooth', 'smooth', 'bezier', 'gentle', 'overshoot'] as const;
/**
 * Random keys for one property: unique frame times, some before 0 and after the clip's end (format keys; `within` for master keys, which
 * replace_clip_keyframes keeps inside the clip); every easing kind incl. bezier and smooth.
 */
function randomKeys(rnd: () => number, rate: { num: number; den: number }, frames: number, prop: 'x' | 'y' | 'scale' | 'opacity', within = false): Keyframe[] {
  const n = 1 + Math.floor(rnd() * 6), used = new Set<number>(), out: Keyframe[] = [];
  while (out.length < n) {
    const k = within ? Math.floor(rnd() * frames) : Math.floor(rnd() * (frames + 30)) - 15;
    if (used.has(k)) continue;
    used.add(k);
    const easing = prop === 'opacity' ? 'linear' : EASINGS[Math.floor(rnd() * EASINGS.length)]!;
    const value = prop === 'scale' ? 0.5 + rnd() * 1.5 : prop === 'opacity' ? rnd() : rnd() * 2 - 1;
    out.push({ time: T.frameTime(k, rate), value, easing, ...(easing === 'bezier' ? { bezier: [rnd(), rnd() * 3 - 1, rnd(), rnd() * 3 - 1] as [number, number, number, number] } : {}) });
  }
  return out.sort((a, b) => T.cmp(a.time, b.time));
}

interface World { doc: ProjectDocument; rate: { num: number; den: number }; track: string; clip: string; next: string; start: number; frames: number; formats: string[]; rnd: () => number }
/**
 * A random document: a picture clip (with its sound) at frame `start` for `frames` frames and a second picture after a gap on the same
 * track; random master x / opacity keys; two formats, one with format keys (x always, y and scale sometimes) and a static override, the
 * other with keys sometimes — all written through set_variant_keyframes and set_variant_override.
 */
function world(rate: { num: number; den: number }, seed: number): World {
  const rnd = mulberry32(seed);
  const F = (k: number) => T.frameTime(k, rate);
  const start = 5 + Math.floor(rnd() * 40), frames = 30 + Math.floor(rnd() * 90), gap = Math.floor(rnd() * 20);
  let r = tx(createProject({ id: 'prj_sc', name: 'sc', frameRate: rate }), [{ op: 'import_asset', args: { asset: videoOf(rate) } }], true);
  const asset = r.results[0]!.output!.assetId as string;
  r = tx(r.doc, [
    { op: 'add_clip', args: { assetId: asset, start: F(start), duration: F(frames), sourceIn: F(60) } },
    { op: 'add_clip', args: { assetId: asset, start: F(start + frames + gap), duration: F(40), sourceIn: F(400) } },
    { op: 'add_variant', args: { profileId: 'vertical-9x16' } }, { op: 'add_variant', args: { profileId: 'square-1x1' } },
  ]);
  const clip = r.results[0]!.output!.clipId as string, next = r.results[1]!.output!.clipId as string;
  const formats = [r.results[2]!.output!.variantId as string, r.results[3]!.output!.variantId as string];
  const track = Object.values(r.doc.sequences).flatMap((s) => s.tracks).find((t) => t.clips.some((c) => c.id === clip))!.id;
  const ops: OpCall[] = [];
  if (rnd() < 0.6) ops.push({ op: 'replace_clip_keyframes', args: { clipId: clip, property: 'x', keys: randomKeys(rnd, rate, frames, 'x', true) } });
  if (rnd() < 0.4) ops.push({ op: 'replace_clip_keyframes', args: { clipId: clip, property: 'opacity', keys: randomKeys(rnd, rate, frames, 'opacity', true) } });
  ops.push({ op: 'set_variant_keyframes', args: { variantId: formats[0], clipId: clip, keys: { x: randomKeys(rnd, rate, frames, 'x'), ...(rnd() < 0.6 ? { y: randomKeys(rnd, rate, frames, 'y') } : {}), ...(rnd() < 0.4 ? { scale: randomKeys(rnd, rate, frames, 'scale') } : {}) } } });
  if (rnd() < 0.5) ops.push({ op: 'set_variant_override', args: { variantId: formats[0], clipId: clip, transform: { y: rnd() - 0.5, rotation: 2 } } });
  if (rnd() < 0.5) ops.push({ op: 'set_variant_keyframes', args: { variantId: formats[1], clipId: clip, keys: { scale: randomKeys(rnd, rate, frames, 'scale') } } });
  else ops.push({ op: 'set_variant_override', args: { variantId: formats[1], clipId: clip, transform: { x: 0.1, scale: 1.3 } } });
  if (rnd() < 0.5) ops.push({ op: 'set_variant_keyframes', args: { variantId: formats[0], clipId: next, keys: { y: randomKeys(rnd, rate, 40, 'y') } } });
  return { doc: tx(r.doc, ops).doc, rate, track, clip, next, start, frames, formats, rnd };
}

/** The framing shown on the picture track at timeline frame k in a format (null: no picture there), and the clip that shows it. */
function shownAt(doc: ProjectDocument, formatId: string, trackId: string) {
  const p = projectVariant(doc, formatId);
  const track = Object.values(p.sequences).flatMap((s) => s.tracks).find((t) => t.id === trackId)!;
  return (t: T.RationalTime): { clip: Clip; value: Transform } | null => {
    const c = track.clips.find((x) => T.lte(x.start, t) && T.lt(t, T.add(x.start, x.duration)));
    return c ? { clip: c, value: transformAt(c, t) } : null;
  };
}
/**
 * The property: at every timeline frame of the track that `map` keeps (map returns its frame after the edit, or null for frames the edit
 * removed or holds), every format shows exactly the same framing after as before.
 */
function sameFraming(w: World, after: ProjectDocument, map: (k: number) => number | null, label: string): number {
  let checked = 0;
  const lastFrame = w.start + w.frames + 80;
  for (const v of w.formats) {
    const before = shownAt(w.doc, v, w.track), now = shownAt(after, v, w.track);
    for (let k = 0; k < lastFrame; k++) {
      const m = map(k);
      if (m === null) continue;
      const b = before(T.frameTime(k, w.rate));
      if (!b) continue;
      const a = now(T.frameTime(m, w.rate));
      expect(a, `${label} ${v} frame ${k}→${m}: no picture after`).not.toBeNull();
      for (const p of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) if (!Object.is(a!.value[p], b.value[p])) expect([label, v, k, m, p, a!.value[p]]).toEqual([label, v, k, m, p, b.value[p]]);
      checked++;
    }
  }
  expect(validateProject(after)).toEqual([]);
  return checked;
}
const each = (fn: (w: World) => number) => {
  let total = 0;
  RATES.forEach((rate, ri) => { for (let i = 0; i < CASES; i++) total += fn(world(rate, 1000 * ri + i + 1)); });
  expect(total).toBeGreaterThan(RATES.length * CASES * 40); // every case compared frames
};
const inside = (w: World) => w.start + 1 + Math.floor(w.rnd() * (w.frames - 1)); // strictly inside the first clip

describe.runIf(SUBJECT_OPS_BUILT)('format keys survive every copy (C3/C4; W1)', () => {
  it('property: split at a random frame inside a keyed clip — every format\'s projected transformAt is unchanged at every frame of both pieces (5 rates, random keys incl. outside the clip, bezier and smooth easings)', () => {
    each((w) => {
      const at = inside(w);
      const r = tx(w.doc, [{ op: 'split_clip', args: { clipId: w.clip, at: T.frameTime(at, w.rate) } }]);
      return sameFraming(w, r.doc, (k) => k, `split@${at}`);
    });
  });
  it('property: insert_gap through a keyed clip — unchanged at every frame before the gap and shifted exactly after it', () => {
    each((w) => {
      const at = w.rnd() < 0.15 ? w.start : inside(w), len = 1 + Math.floor(w.rnd() * 30);
      const r = tx(w.doc, [{ op: 'insert_gap', args: { at: T.frameTime(at, w.rate), duration: T.frameTime(len, w.rate) } }]);
      return sameFraming(w, r.doc, (k) => (k < at ? k : k + len), `gap@${at}+${len}`);
    });
  });
  it('property: cut_range through a keyed clip — unchanged before the cut, shifted after it', () => {
    each((w) => {
      const cs = Math.max(0, w.start - 5 + Math.floor(w.rnd() * (w.frames + 4))), ce = cs + 1 + Math.floor(w.rnd() * Math.max(1, w.start + w.frames + 5 - cs));
      const r = tx(w.doc, [{ op: 'cut_range', args: { start: T.frameTime(cs, w.rate), end: T.frameTime(ce, w.rate) } }]);
      return sameFraming(w, r.doc, (k) => (k < cs ? k : k < ce ? null : k - (ce - cs)), `cut ${cs}-${ce}`);
    });
  });
  it('property: freeze_frame — unchanged outside the hold; the held clip shows the sampled value, as a static override, with no keys (bake)', () => {
    each((w) => {
      const at = w.rnd() < 0.15 ? w.start : inside(w), len = 1 + Math.floor(w.rnd() * 20);
      const r = tx(w.doc, [{ op: 'freeze_frame', args: { clipId: w.clip, at: T.frameTime(at, w.rate), duration: T.frameTime(len, w.rate) } }]);
      const held = r.results[0]!.output!.freezeClipId as string;
      let n = sameFraming(w, r.doc, (k) => (k < at ? k : k + len), `freeze@${at}+${len}`);
      for (const v of w.formats) {
        expect(ovOf(r.doc, v, held)?.keyframes, `held ${v}`).toBeUndefined();
        const want = shownAt(w.doc, v, w.track)(T.frameTime(at, w.rate))!.value, now = shownAt(r.doc, v, w.track);
        for (let k = at; k < at + len; k++) {
          const got = now(T.frameTime(k, w.rate))!;
          expect(got.clip.id).toBe(held);
          expect(['x', 'y', 'scale'].filter((p) => got.clip.keyframes?.[p as 'x']?.length)).toEqual([]);
          for (const p of ['x', 'y', 'scale', 'rotation'] as const) expect([v, k, p, got.value[p]]).toEqual([v, k, p, want[p]]);
          n++;
        }
      }
      return n;
    });
  });
  it('trim start (and ripple_trim through trim_clip): the projected framing at every remaining frame is unchanged', () => {
    each((w) => {
      const e = inside(w), ripple = w.rnd() < 0.5;
      const r = tx(w.doc, [{ op: ripple ? 'ripple_trim' : 'trim_clip', args: { clipId: w.clip, edge: 'start', to: T.frameTime(e, w.rate) } }]);
      const shift = T.frameIndexAt(clipOf(r.doc, w.clip).start, w.rate) - e;
      return sameFraming(w, r.doc, (k) => (k < w.start ? k : k < e ? null : k + shift), `${ripple ? 'ripple_trim' : 'trim'} start→${e}`);
    });
  });

  it('speed_ramp and the speed curve refuse speedRefused when any format holds keys for the clip; nothing changes', () => {
    const w = world(RATES[2]!, 77);
    const plain = tx(w.doc, [{ op: 'replace_clip_keyframes', args: { clipId: w.clip, property: 'x', keys: null } }, { op: 'replace_clip_keyframes', args: { clipId: w.clip, property: 'opacity', keys: null } }].filter((o) => clipOf(w.doc, w.clip).keyframes?.[o.args.property as 'x']) as OpCall[]).doc;
    for (const call of [{ op: 'speed_ramp', args: { clipId: w.clip, from: 1, to: 2 } }, { op: 'apply_speed_curve', args: { clipId: w.clip, preset: 'hero' } }]) {
      const e = refusal(() => tx(plain, [call]));
      expect([call.op, e.code, e.message, e.hint, e.details.why, e.details.clipId]).toEqual([call.op, SUBJECT_REFUSALS.speedRefused.code, SUBJECT_REFUSALS.speedRefused.message(), SUBJECT_REFUSALS.speedRefused.hint, 'format_keys_speed', w.clip]);
      // keys in ONE format are enough; once both formats' keys are gone the speed change is accepted
      const cleared = tx(plain, w.formats.map((v) => ({ op: 'set_variant_keyframes', args: { variantId: v, clipId: w.clip, keys: null } })));
      expect(tx(cleared.doc, [call]).doc).not.toEqual(cleared.doc);
      const one = tx(cleared.doc, [{ op: 'set_variant_keyframes', args: { variantId: w.formats[1], clipId: w.clip, keys: { y: [{ time: T.ZERO, value: 0.1, easing: 'linear' }] } } }]).doc;
      expect(refusal(() => tx(one, [call])).details.why).toBe('format_keys_speed');
    }
  });

  it('multicam: switch_angles / set_angle_look drop a segment\'s format keys and report dropped variant_keyframes; healing refuses to merge keyed segments; lookOfClip does not carry them and names them in dropped', () => {
    const R30 = { num: 30, den: 1 }, f = (k: number) => T.frameTime(k, R30);
    const p = podcast();
    const placed = mtx(p.doc, [{ op: 'place_multicam', args: { groupId: p.groupId, at: T.ZERO, angleId: p.camA, range: { from: T.rt(10, 1), to: T.rt(400, 1) } } }, { op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    const v = placed.results[1]!.output!.variantId as string;
    const sw = (doc: ProjectDocument, args: Record<string, unknown>) => { const r = mtx(doc, [{ op: 'switch_angles', args }]); return { doc: r.doc, out: r.results[0]!.output as unknown as SwitchAnglesOutput }; };
    const keys = { x: [{ time: f(0), value: 0.2, easing: 'linear' as const }, { time: f(60), value: -0.2, easing: 'linear' as const }] };
    // two B segments with a cut between them: keyed, they are not healed back into one
    let s = sw(placed.doc, { groupId: p.groupId, cuts: [{ at: f(0), angleId: p.camB }, { at: f(300), angleId: p.camA }] });
    const b = s.out.switchedClipIds[0]!;
    let d = mtx(s.doc, [{ op: 'set_variant_keyframes', args: { variantId: v, clipId: b, keys } }]).doc;
    // switching the keyed B segment to A drops its keys (they followed B's subject) and reports it
    s = sw(d, { groupId: p.groupId, cuts: [{ at: f(0), angleId: p.camA }], until: { at: f(300) } });
    expect(s.out.dropped).toContainEqual({ clipId: b, what: FORMAT_KEYS_DROPPED });
    expect(Object.values(s.doc.variants[v]!.overrides).some((o) => o.keyframes)).toBe(false);
    expect(validateProject(s.doc)).toEqual([]);
    // not healable: split the keyed B segment with a same-angle cut; without keys the two halves heal, with keys they stay apart
    const split = (doc: ProjectDocument) => sw(doc, { groupId: p.groupId, cuts: [{ at: f(100), angleId: p.camA }, { at: f(200), angleId: p.camB }], until: { at: f(300) } });
    const count = (doc: ProjectDocument) => allClips(doc).filter((c) => c.type === 'media' && c.multicam && c.multicam.angleId === p.camB).length;
    const rejoin = (doc: ProjectDocument) => sw(doc, { groupId: p.groupId, cuts: [{ at: f(100), angleId: p.camB }], until: { at: f(200) } });
    const plainSplit = split(sw(placed.doc, { groupId: p.groupId, cuts: [{ at: f(0), angleId: p.camB }, { at: f(300), angleId: p.camA }] }).doc);
    expect(count(plainSplit.doc)).toBe(2);
    expect(count(rejoin(plainSplit.doc).doc)).toBe(1);
    const halves = split(d).doc;
    const twoB = allClips(halves).filter((c) => c.type === 'media' && c.multicam?.angleId === p.camB).map((c) => c.id);
    expect(twoB.length).toBe(2);
    // both halves keyed with the same keys: canonical override equality alone would merge them; healable refuses
    const keyed = mtx(halves, twoB.map((id) => ({ op: 'set_variant_keyframes', args: { variantId: v, clipId: id, keys } }))).doc;
    expect(count(rejoin(keyed).doc)).toBe(3); // B keyed | B (switched back, no keys) | B keyed: nothing heals into a keyed segment
    // set_angle_look from a keyed segment: the look carries no format keys and `dropped` names them
    d = mtx(keyed, [{ op: 'set_angle_look', args: { groupId: p.groupId, angleId: p.camB, fromClipId: twoB[0] } }]).doc;
    const look = d.multicam![p.groupId]!.angles.find((a) => a.id === p.camB)!.look!;
    expect(JSON.stringify(look)).not.toContain('keyframes');
    const r = mtx(keyed, [{ op: 'set_angle_look', args: { groupId: p.groupId, angleId: p.camB, fromClipId: twoB[0] } }]);
    expect((r.results[0]!.output as unknown as SwitchAnglesOutput).dropped).toContainEqual({ clipId: twoB[0], what: FORMAT_KEYS_DROPPED });
  });

  it('replace_clip_asset keeps the format keys (the portrait blur keeps subject and backdrop together in every format); replace_clip_media keeps them and warns format_keys_kept', () => {
    const R = { num: 30, den: 1 }, f = (k: number) => T.frameTime(k, R);
    const derived = (src: string, extra: Record<string, unknown>) => ({ origin: 'derived' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', derived: { jobId: 'job_fixture', capabilityId: 'comfy.video.enhance', capabilityVersion: '0.1.0', graphDigest: `sha256:${'d'.repeat(64)}`, params: {}, sourceAssetIds: [src], outputName: 'video', outputRole: 'primary', encoding: 'display', provider: { id: 'fixture' }, logicDigest: `sha256:${'d'.repeat(64)}`, ...extra } });
    let r = tx(createProject({ id: 'prj_rp', name: 'rp', frameRate: R }), [{ op: 'import_asset', args: { asset: videoOf(R) } }, { op: 'import_asset', args: { asset: videoOf(R, 'b') } }], true);
    const [vid, other] = r.results.map((x) => x.output!.assetId as string) as [string, string];
    r = tx(r.doc, [{ op: 'import_asset', args: { asset: { ...videoOf(R, 'e'), duration: T.rt(30, 1), provenance: derived(vid, { sourceRangeStart: T.rt(1, 1), audio: 'source-copied', frames: { sourceStartFrame: 30, sourceFrameCount: 900, sourceRate: R, outputRate: R, mapping: 'identity', heldFrames: [] } }) } } }], true);
    const enh = r.results[0]!.output!.assetId as string;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: vid, start: f(0), sourceIn: f(45), duration: f(60) } }, { op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    const clip = r.results[0]!.output!.clipId as string, v = r.results[1]!.output!.variantId as string;
    const keys = { x: [{ time: f(0), value: 0.3, easing: 'linear' as const }, { time: f(59), value: -0.3, easing: 'ease-in-out' as const }] };
    const d = tx(r.doc, [{ op: 'set_variant_keyframes', args: { variantId: v, clipId: clip, keys } }]).doc;
    const a = tx(d, [{ op: 'replace_clip_asset', args: { clipId: clip, assetId: enh } }]);
    expect(ovOf(a.doc, v, clip)!.keyframes).toEqual(keys);
    expect(undone(d, a.doc)).toEqual(d);
    const m = tx(d, [{ op: 'replace_clip_media', args: { clipId: clip, assetId: other } }]);
    expect(ovOf(m.doc, v, clip)!.keyframes).toEqual(keys);
    expect(m.results[0]!.output!.warnings).toEqual([{ code: FORMAT_KEYS_KEPT_ON_MEDIA, clipIds: [clip] }]);
    // no keys, no warning (the output is as before)
    const bare = tx(d, [{ op: 'set_variant_keyframes', args: { variantId: v, clipId: clip, keys: null } }]).doc;
    expect(tx(bare, [{ op: 'replace_clip_media', args: { clipId: clip, assetId: other } }]).results[0]!.output!.warnings).toBeUndefined();
  });

  it('the portrait blur copies the keys verbatim to the backdrop and keeps them on the cut-out (replace_clip_asset); one undo is exact', () => {
    const R = { num: 30, den: 1 }, f = (k: number) => T.frameTime(k, R);
    const photo = { kind: 'image' as const, name: 'portrait.png', contentHash: `sha256:${'c'.repeat(64)}`, byteSize: 1, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 640, height: 360, codec: 'png', hasAlpha: false }, provenance: prov };
    let r = tx(createProject({ id: 'prj_pb', name: 'pb', frameRate: R }), [{ op: 'import_asset', args: { asset: photo } }], true);
    const pic = r.results[0]!.output!.assetId as string;
    r = tx(r.doc, [{ op: 'import_asset', args: { asset: { ...photo, name: 'cut.png', contentHash: `sha256:${'e'.repeat(64)}`, image: { ...photo.image, hasAlpha: true }, provenance: { origin: 'derived' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', derived: { jobId: 'job_fixture', capabilityId: 'comfy.image.remove-background', capabilityVersion: '0.1.0', graphDigest: `sha256:${'d'.repeat(64)}`, params: {}, sourceAssetIds: [pic], outputName: 'cutout', outputRole: 'primary', encoding: 'display', provider: {} } } } } }], true);
    const cut = r.results[0]!.output!.assetId as string;
    r = tx(r.doc, [{ op: 'add_clip', args: { assetId: pic, start: f(0), duration: f(60) } }, { op: 'add_variant', args: { profileId: 'vertical-9x16' } }]);
    const clip = r.results[0]!.output!.clipId as string, v = r.results[1]!.output!.variantId as string;
    const keys = { x: [{ time: f(0), value: 0.3, easing: 'linear' as const }, { time: f(59), value: -0.3, easing: 'linear' as const }], scale: [{ time: f(10), value: 1.4, easing: 'linear' as const }] };
    const d = tx(r.doc, [{ op: 'set_variant_keyframes', args: { variantId: v, clipId: clip, keys } }]).doc;
    const b = tx(d, [{ op: 'portrait_blur', args: { clipId: clip, cutoutAssetId: cut } }]);
    const backdrop = b.results[0]!.output!.backgroundClipId as string;
    expect(ovOf(b.doc, v, clip)!.keyframes).toEqual(keys);
    expect(ovOf(b.doc, v, backdrop)!.keyframes).toEqual(keys);
    expect(undone(d, b.doc)).toEqual(d);
  });

  it('slip, speed, reverse and set_clip_speed_ramp leave format keys exactly as master keys are left', () => {
    const w = world(RATES[2]!, 91);
    const stored = structuredClone(w.doc.variants);
    for (const call of [
      { op: 'slip_clip', args: { clipId: w.clip, by: T.frameTime(5, w.rate) } },
      { op: 'set_clip_speed', args: { clipId: w.clip, speed: 2 } },
      { op: 'set_clip_reverse', args: { clipId: w.clip, reverse: true } },
      { op: 'set_clip_speed_ramp', args: { clipId: w.clip, from: 1.5, to: 2 } },
    ]) {
      const master = clipOf(w.doc, w.clip).keyframes;
      let r;
      try { r = tx(w.doc, [call]); } catch (e) { throw new Error(`${call.op}: ${(e as Error).message}`); }
      expect([call.op, r.doc.variants]).toEqual([call.op, stored]);
      expect([call.op, clipOf(r.doc, w.clip).keyframes]).toEqual([call.op, master]);
    }
  });

  it('duplicate_clips and the portrait blur backdrop copy the keys verbatim; one undo of each is exact', () => {
    const w = world(RATES[0]!, 55);
    const r = tx(w.doc, [{ op: 'duplicate_clips', args: { clipIds: [w.clip], offset: T.frameTime(400, w.rate) } }]);
    const copy = allClips(r.doc).find((c) => !allClips(w.doc).some((o) => o.id === c.id) && c.type === 'media' && Object.values(r.doc.sequences).flatMap((s) => s.tracks).find((t) => t.clips.includes(c))!.kind === 'video')!;
    for (const v of w.formats) expect(ovOf(r.doc, v, copy.id)).toEqual(ovOf(w.doc, v, w.clip));
    // the copy shows the same framing at its own frames, shifted by the offset
    for (const v of w.formats) {
      const before = shownAt(w.doc, v, w.track), now = shownAt(r.doc, v, Object.values(r.doc.sequences).flatMap((s) => s.tracks).find((t) => t.clips.includes(copy))!.id);
      for (let k = w.start; k < w.start + w.frames; k++) expect(now(T.frameTime(k + 400, w.rate))!.value).toEqual(before(T.frameTime(k, w.rate))!.value);
    }
    expect(undone(w.doc, r.doc)).toEqual(w.doc);
  });
});
