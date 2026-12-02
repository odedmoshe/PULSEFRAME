/**
 * «מיומנויות» core properties (wave 8 skills, W1; skills-verify C3 "most likely to go wrong" 1): over seeded random projects with
 * linked picture/sound pairs, sounds and pictures alone, stills, titles and linked picture pairs (link_clips over two picture
 * tracks), NO link group appears twice among the targets, for every kind selector (every subset of kinds, with random filters) and
 * for random explicit lists (duplicates, both halves, unknown ids). Also: no clip twice, the excluded group never present, targets in
 * timeline order, the cap holds, the same call gives the same answer. Every document is built through the real ops.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, findClip, LESSON_LIMITS, partnersOf, selectSkillTargets, SKILL_CLIP_KINDS, SKILL_SHAPES,
  type OpCall, type ProjectDocument, type SkillClipKind, type SkillSelector,
} from './index.ts';

const R = { num: 30, den: 1 };
const fr = (n: number) => T.frameTime(n, R);
const prov = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function world(seed: number): { doc: ProjectDocument; clips: string[] } {
  const r = rng(seed), int = (n: number) => Math.floor(r() * n);
  let doc = createProject({ id: `prj_${seed}`, name: 'w', frameRate: R });
  let n = 0;
  const run = (ops: OpCall[]) => { const x = applyTransaction(doc, ops, { idSeed: `w${seed}_${n++}_`, actor: 'test', allowInternal: true }); doc = x.doc; return x.results.map((y) => (y.output ?? {}) as Record<string, string>); };
  const asset = (kind: 'video' | 'image' | 'audio', w: number, h: number, k: number) => run([{ op: 'import_asset', args: { asset: {
    kind, name: `${kind}${k}`, contentHash: `sha256:${String(k).padStart(2, '0').repeat(32)}`, byteSize: 1, container: 'x', mimeType: 'x/x', duration: kind === 'image' ? T.ZERO : T.rt(60, 1), provenance: prov,
    ...(kind === 'video' ? { video: { width: w, height: h, frameRate: R, codec: 'h264', rotation: 0, frameCount: 1800 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' } } : {}),
    ...(kind === 'image' ? { image: { width: w, height: h, codec: 'png', hasAlpha: false } } : {}),
    ...(kind === 'audio' ? { audio: { sampleRate: 48000, channels: 2, codec: 'pcm' } } : {}),
  } } }])[0]!.assetId!;
  const vids = [asset('video', 1920, 1080, 1), asset('video', 1080, 1920, 2), asset('video', 1000, 1000, 3)];
  const img = asset('image', 800, 600, 4), aud = asset('audio', 1, 1, 5);
  const v2 = run([{ op: 'add_track', args: { kind: 'video' } }])[0]!.trackId!;
  const a2 = run([{ op: 'add_track', args: { kind: 'audio' } }])[0]!.trackId!;
  const clips: string[] = [];
  let at = 0;
  const count = 3 + int(8);
  for (let i = 0; i < count; i++) {
    const len = 15 + int(60), roll = int(6);
    if (roll <= 1) { // a picture with or without its sound
      const o = run([{ op: 'add_clip', args: { assetId: vids[int(3)]!, trackId: 'trk_video', audioTrackId: 'trk_audio', start: fr(at), sourceIn: fr(0), duration: fr(len), withLinkedAudio: r() < 0.7 } }])[0]!;
      clips.push(o.clipId!, ...(o.audioClipId ? [o.audioClipId] : []));
      if (r() < 0.3 && !o.audioClipId) { // a second picture linked to it over the same stretch
        const p = run([{ op: 'add_clip', args: { assetId: vids[int(3)]!, trackId: v2, start: fr(at), sourceIn: fr(0), duration: fr(len), withLinkedAudio: false } }])[0]!;
        run([{ op: 'link_clips', args: { clipIds: [o.clipId!, p.clipId!] } }]);
        clips.push(p.clipId!);
      }
    } else if (roll === 2) clips.push(run([{ op: 'add_clip', args: { assetId: img, trackId: 'trk_video', start: fr(at), duration: fr(len) } }])[0]!.clipId!);
    else if (roll === 3) clips.push(run([{ op: 'add_text', args: { text: 't', trackId: 'trk_text', start: fr(at), duration: fr(len) } }])[0]!.clipId!);
    else if (roll === 4) clips.push(run([{ op: 'add_clip', args: { assetId: aud, trackId: a2, start: fr(at), sourceIn: fr(0), duration: fr(len) } }])[0]!.clipId!);
    else { // a picture whose sound sits on the second audio track, linked
      const o = run([{ op: 'add_clip', args: { assetId: vids[int(3)]!, trackId: v2, audioTrackId: a2, start: fr(at), sourceIn: fr(0), duration: fr(len) } }])[0]!;
      clips.push(o.clipId!, o.audioClipId!);
    }
    at += len + int(10);
  }
  return { doc, clips };
}

const groupOf = (doc: ProjectDocument, id: string): string => {
  const f = findClip(doc, id);
  return f && f.clip.type === 'media' && f.clip.linkGroupId && partnersOf(doc, f.clip).length ? `g:${f.clip.linkGroupId}` : `c:${id}`;
};
function check(doc: ProjectDocument, sel: SkillSelector, opts: { targets?: string[]; exclude?: string[]; steps: number }, label: string) {
  const a = selectSkillTargets(doc, sel, opts);
  expect(selectSkillTargets(doc, sel, opts), label).toEqual(a);
  const groups = a.targets.map((id) => groupOf(doc, id));
  expect(new Set(groups).size, `${label}: a link group twice`).toBe(groups.length);
  expect(new Set(a.targets).size, label).toBe(a.targets.length);
  for (const x of opts.exclude ?? []) { const g = groupOf(doc, x); expect(groups.includes(g), `${label}: excluded group`).toBe(false); }
  expect(a.targets.length, label).toBeLessThanOrEqual(Math.min(LESSON_LIMITS.targets, Math.floor(LESSON_LIMITS.opRuns / Math.max(1, opts.steps))));
  expect(a.matched - a.targets.length, label).toBe(a.cap?.left ?? 0);
  const known = a.targets.filter((id) => findClip(doc, id));
  const key = (id: string) => { const f = findClip(doc, id)!; return [f.seq.tracks.indexOf(f.track), Number(T.toSeconds(f.clip.start))] as const; };
  for (let i = 1; i < known.length; i++) { const x = key(known[i - 1]!), y = key(known[i]!); expect(x[0] < y[0] || (x[0] === y[0] && x[1] <= y[1]), `${label}: order`).toBe(true); }
  return a;
}

describe('one clip per link group, for every selector and for random explicit lists (C3)', () => {
  it('120 seeded projects', () => {
    let linkedPairsSeen = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const { doc, clips } = world(seed);
      const r = rng(seed * 7919), int = (n: number) => Math.floor(r() * n);
      linkedPairsSeen += clips.filter((id) => groupOf(doc, id).startsWith('g:')).length;
      for (let mask = 1; mask < 1 << SKILL_CLIP_KINDS.length; mask++) {
        const kinds = SKILL_CLIP_KINDS.filter((_, i) => mask & (1 << i)) as SkillClipKind[];
        const sel: SkillSelector = { by: 'kind', kinds,
          ...(r() < 0.3 ? { withSound: r() < 0.5 } : {}), ...(r() < 0.2 ? { shape: SKILL_SHAPES[int(3)]! } : {}),
          ...(r() < 0.2 ? { minLength: fr(int(50)) } : {}), ...(r() < 0.2 ? { maxLength: fr(20 + int(60)) } : {}) };
        const exclude = r() < 0.3 && clips.length ? [clips[int(clips.length)]!] : undefined;
        check(doc, sel, { steps: 1 + int(30), ...(exclude ? { exclude } : {}) }, `seed ${seed} kinds ${kinds.join('+')}`);
      }
      for (let k = 0; k < 10; k++) {
        const list = Array.from({ length: 1 + int(clips.length * 2) }, () => (r() < 0.05 ? `clp_unknown_${int(3)}` : clips[int(clips.length)]!));
        const exclude = r() < 0.3 ? [clips[int(clips.length)]!] : undefined;
        const a = check(doc, { by: 'chosen' }, { targets: list, steps: 1 + int(40), ...(exclude ? { exclude } : {}) }, `seed ${seed} list ${k}`);
        // every named clip is a target, or its group is, or it was excluded, or the cap left it out
        if (!a.cap) for (const id of list) {
          const g = groupOf(doc, id);
          const out = (exclude ?? []).some((x) => groupOf(doc, x) === g);
          expect(out || a.targets.some((t) => groupOf(doc, t) === g), `seed ${seed}: ${id} lost`).toBe(true);
        }
      }
    }
    expect(linkedPairsSeen).toBeGreaterThan(100); // the projects really hold linked groups
  });
});
