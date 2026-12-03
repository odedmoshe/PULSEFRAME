/**
 * The planner of «הצעות סאונד» (wave 8 sounddesign, W1): plan §5 D2, D3, D9 (core half) and verify C3 (booth filter), C5 (speech
 * sources), C8 (transition table, decisive frame, exact placement), C9 (existing sound), C10 (served, removed by hand, kept).
 * Every expected number below is worked out by hand from the fixture (frames at the stated rate), never read back from the planner.
 * Fixtures are synthetic documents; nothing is heard or rendered.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, createProject, ELEMENT_IDS, MUSIC_METHOD, planSoundSuggestions, SOUND_DESIGN_LIMITS, SOUND_DESIGN_PLAN_BUILT, soundDesignRunOf, speechSourceTracks,
  transitionCueAt, validateProject, type MediaClip, type ProjectDocument, type SoundPlanInput,
} from './index.ts';

const HASH = (k: number) => `sha256:${k.toString(16).padStart(64, '0')}`;
const PROV = { origin: 'fixture' as const, importedAt: '2026-12-02T00:00:00Z', importedBy: 'test' };
const ALL_OK = Object.fromEntries(['sfx.whoosh-short', 'sfx.whoosh', 'sfx.whoosh-reverse', 'sfx.whoosh-low', 'sfx.shutter', 'sfx.thud', 'sfx.pop', 'sfx.chime', 'sfx.riser-short', 'sfx.riser'].map((id) => [id, 'ok' as const]));
const OWNER: SoundPlanInput = { heard: ALL_OK, unheardAllowed: false, ownerView: true };

type Rate = { num: number; den: number };
/** A small builder over real ops (applyTransaction), so every fixture is a document the editor itself could make. */
function builder(rate: Rate, seconds = 60) {
  let doc = createProject({ id: 'prj_sdp', name: 'SDP', width: 640, height: 360, frameRate: rate });
  const fc = Math.floor((seconds * rate.num) / rate.den);
  doc.assets.ast_v = { id: 'ast_v', kind: 'video', name: 'v.mp4', contentHash: HASH(1), byteSize: 1, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(seconds, 1), video: { width: 640, height: 360, frameRate: rate, codec: 'h264', rotation: 0, frameCount: fc }, provenance: PROV } as never;
  let n = 0;
  const f = (k: number) => T.frameTime(k, rate);
  const step = (op: string, args: Record<string, unknown>) => { const r = applyTransaction(doc, [{ op, args }], { idSeed: `b${n++}_`, actor: 'test' }); doc = r.doc; return (r.results[0]!.output ?? {}) as Record<string, unknown>; };
  const asset = (id: string, a: Record<string, unknown>) => { doc = structuredClone(doc); (doc.assets as Record<string, unknown>)[id] = { id, byteSize: 1, provenance: PROV, ...a }; };
  const audioAsset = (id: string, k: number, secs: number, extra: Record<string, unknown> = {}) => asset(id, { kind: 'audio', name: `${id}.wav`, contentHash: HASH(k), container: 'wav', mimeType: 'audio/wav', duration: T.rt(secs, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, ...extra });
  const sfxAsset = (id: string, k: number, sfxId: string) => audioAsset(id, k, 1, { provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', procedural: { id: sfxId, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } });
  const video = (start: number, len: number, trackId?: string) => step('add_clip', { assetId: 'ast_v', start: f(start), sourceIn: f(start), duration: f(len), withLinkedAudio: false, ...(trackId ? { trackId } : {}) }).clipId as string;
  const title = (start: number, len: number, extra: Record<string, unknown> = {}) => step('add_text', { text: 'שלום', start: f(start), duration: f(len), ...extra }).clipId as string;
  const music = (id: string, k: number, secs: number, sections: { start: T.RationalTime; kind: 'intro' | 'build' | 'peak' | 'break' | 'ending'; level: number }[]) => {
    audioAsset(id, k, secs);
    doc = structuredClone(doc);
    doc.analyses[id] = { assetId: id, beats: { origin: { method: MUSIC_METHOD, params: {}, createdAt: '2026-12-02T00:00:00Z', createdBy: 'test', edited: false }, bpm: 120, confidence: null, beats: [T.ZERO], downbeats: [T.ZERO], meter: 4, sections } };
  };
  return { get doc() { return doc; }, set doc(d: ProjectDocument) { doc = d; }, f, step, asset, audioAsset, sfxAsset, video, title, music };
}

/**
 * D2 fixture at 30 fps, 60 s (1800 frames). Hand-derived cues (frames):
 *  title T1 at 0 → thud, start 0
 *  whip-left 10 f on c2 (start 150): switchFrame(10, null) = ⌈9/2⌉ = 5 → cueAt 155; 10 f ≤ 15 f is short → whoosh-short, peak 0.15 s = 4.5 f → start ⌊150.5⌋ = 150
 *  flash 8 f on c3 (start 300): switchFrame(8) = ⌈7/2⌉ = 4 → cueAt 304 → shutter (peak 0) start 304
 *  freeze c4 at 455 → shutter start 455
 *  dissolve on c5 (600) and dip-black on c6 (750) → nothing
 *  element picture at 610 on V2 → pop start 610
 *  music from 0, peak section at source 27 s → cueAt 810; no freeze/ending/title in [25.5 s, 27 s) → riser (1.5 s, peak at its end) start 810 − 45 = 765
 *  title T2 at 1100 → thud; T3 at 1500 (50 s ≥ 48 s = 80 %, and ≥ 50 s = last 10 s) → ending, chime start 1500
 *  cap ⌈60/8⌉ = 8 = the eight cues; every three consecutive starts span ≥ 300 f (10 s), no two closer than 45 f (1.5 s).
 */
function d2Film() {
  const b = builder({ num: 30, den: 1 });
  b.video(0, 150);
  const c2 = b.video(150, 150);
  const c3 = b.video(300, 155);
  const v1 = b.doc.sequences[b.doc.mainSequenceId]!.tracks.find((t) => t.kind === 'video')!.id;
  const c4 = b.step('add_clip', { assetId: 'ast_v', trackId: v1, start: b.f(455), sourceIn: b.f(455), duration: b.f(145), freeze: true }).clipId as string;
  const c5 = b.video(600, 150);
  const c6 = b.video(750, 150);
  b.video(900, 900);
  b.step('set_transition', { clipId: c2, type: 'whip-left', frames: 10 });
  b.step('set_transition', { clipId: c3, type: 'flash', frames: 8 });
  b.step('set_transition', { clipId: c5, type: 'dissolve', frames: 10 });
  b.step('set_transition', { clipId: c6, type: 'dip-black', frames: 10 });
  b.asset('ast_el', { kind: 'image', name: 'el.png', contentHash: HASH(9), container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 200, height: 200, codec: 'png', hasAlpha: true }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', procedural: { id: ELEMENT_IDS[0], version: 2, generator: 'element' } } });
  const v2 = b.step('add_track', { kind: 'video' }).trackId as string;
  const el = b.step('add_clip', { assetId: 'ast_el', trackId: v2, start: b.f(610), duration: b.f(90) }).clipId as string;
  b.music('ast_m', 20, 60, [{ start: T.ZERO, kind: 'intro', level: 0 }, { start: T.rt(20, 1), kind: 'build', level: 1 }, { start: T.rt(27, 1), kind: 'peak', level: 3 }, { start: T.rt(45, 1), kind: 'ending', level: 1 }]);
  const m = b.step('add_clip', { assetId: 'ast_m', start: b.f(0) }).clipId as string;
  const t1 = b.title(0, 60), t2 = b.title(1100, 60), t3 = b.title(1500, 90);
  return { ...b, c2, c3, c4, c5, c6, el, m, t1, t2, t3 };
}

const plain = (p: ReturnType<typeof planSoundSuggestions>) => p.suggestions.map((s) => [s.key, s.sfxId, T.frameIndexAt(s.start, { num: 30, den: 1 })]);

describe('the planner is built', () => {
  it('SOUND_DESIGN_PLAN_BUILT', () => { expect(SOUND_DESIGN_PLAN_BUILT).toBe(true); });
});

describe('D2: the fixture film gets exactly the hand-derived suggestions', () => {
  it('keys, sounds and start frames; dissolve and dip get nothing; every suggestion on, nothing skipped', () => {
    const fm = d2Film();
    expect(validateProject(fm.doc)).toEqual([]);
    const p = planSoundSuggestions(fm.doc, OWNER);
    expect(plain(p)).toEqual([
      [`title:${fm.t1}`, 'sfx.thud', 0],
      [`transition-move:${fm.c2}`, 'sfx.whoosh-short', 150],
      [`transition-flash:${fm.c3}`, 'sfx.shutter', 304],
      [`freeze:${fm.c4}`, 'sfx.shutter', 455],
      [`element:${fm.el}`, 'sfx.pop', 610],
      [`reveal:${fm.m}@2`, 'sfx.riser', 765],
      [`title:${fm.t2}`, 'sfx.thud', 1100],
      [`ending:${fm.t3}`, 'sfx.chime', 1500],
    ]);
    const byKey = Object.fromEntries(p.suggestions.map((s) => [s.key, s]));
    expect(T.frameIndexAt(byKey[`transition-move:${fm.c2}`]!.cueAt, { num: 30, den: 1 })).toBe(155);
    expect(T.eq(byKey[`reveal:${fm.m}@2`]!.cueAt, T.rt(27, 1))).toBe(true);
    expect(p.skipped).toEqual([]);
    expect(p.suggestions.every((s) => s.default === 'on' && s.reasons.length === 0 && s.gainDb === null)).toBe(true);
    expect(p.suggestions.some((s) => s.anchorClipId === fm.c5 || s.anchorClipId === fm.c6)).toBe(false);
    expect(p).toMatchObject({ trackId: null, runId: null, limiterMissing: true, droppedBad: 0, method: 'rules-v1', speechSources: [], speechLeftOut: [], removedByHand: [], kept: [] });
    expect(byKey[`title:${fm.t1}`]!.alternatives).toEqual(['sfx.pop', 'sfx.chime']);
  });
  it('the decisive frame is switchFrame(n, beatSwitchFrame): a beat-locked transition puts the whoosh on the followed beat', () => {
    const fm = d2Film();
    // a beat-locked 20-frame whip over music with beats every 0.5 s: transitionCueAt reads beatSwitchFrame; the planner uses that value
    const d = structuredClone(fm.doc);
    d.analyses.ast_m!.beats!.beats = Array.from({ length: 120 }, (_, i) => T.rt(i, 2));
    const c2 = d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === fm.c2) as MediaClip;
    c2.transition = { type: 'whip-left', frames: 20, sync: 'beat' };
    // the flash on c3 is taken off so its window rule does not skip the moved whoosh (157, 304, 455 would span 298 f < 300 f)
    delete (d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === fm.c3) as MediaClip).transition;
    expect(validateProject(d)).toEqual([]);
    const at = transitionCueAt(d, c2);
    // by hand: the window is frames 150..169; the beats in it are 5.0 s (frame 150, k = 0: not 1..19) and 5.5 s (frame 165, k = 15) → k = 15
    expect(T.frameIndexAt(at, { num: 30, den: 1 })).toBe(165);
    // whatever the follow rule yields, the cue is clip.start + switchFrame frames, and the planner uses the same value
    const p = planSoundSuggestions(d, OWNER);
    const s = p.suggestions.find((x) => x.key === `transition-move:${fm.c2}`)!;
    expect(T.eq(s.cueAt, at)).toBe(true);
    // 20 frames at 30 fps is 0.667 s: not short → the long whoosh (peak 0.25 s = 7.5 f): start = cue − 8 frames
    expect(s.sfxId).toBe('sfx.whoosh');
    expect(T.frameIndexAt(s.start, { num: 30, den: 1 })).toBe(T.frameIndexAt(at, { num: 30, den: 1 }) - 8);
  });
});

describe('D2 exact placement on 23.976, 29.97 and 25 fps', () => {
  for (const rate of [{ num: 24000, den: 1001 }, { num: 30000, den: 1001 }, { num: 25, den: 1 }]) {
    it(`${rate.num}/${rate.den}: starts floor to the frame grid once; the reveal is mapped through sourceIn and speed exactly`, () => {
      const b = builder(rate);
      b.video(0, 100);
      const c2 = b.video(100, 400);
      b.step('set_transition', { clipId: c2, type: 'whip-left', frames: 10 });
      // music: sourceIn 3 s, at 6 s on the timeline, speed 3/2; peak section at source 27 s → timeline 6 + (27 − 3)·2/3 = 22 s exactly
      b.music('ast_m', 20, 60, [{ start: T.ZERO, kind: 'intro', level: 0 }, { start: T.rt(27, 1), kind: 'peak', level: 3 }]);
      const m = b.step('add_clip', { assetId: 'ast_m', start: b.f(0), sourceIn: T.rt(3, 1), duration: b.f(Math.floor((20 * rate.num) / rate.den)) }).clipId as string;
      const d = structuredClone(b.doc);
      const mc = d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === m) as MediaClip;
      mc.start = T.rt(6, 1);
      mc.speed = { num: 3, den: 2 };
      // 6 s is on the grid only at 25 fps; place the clip on the frame at or after 6 s instead and compute from it
      if (!T.isFrameAligned(mc.start, rate)) mc.start = T.frameTime(T.frameIndexAt(T.rt(6, 1), rate) + 1, rate);
      expect(validateProject(d)).toEqual([]);
      const p = planSoundSuggestions(d, OWNER);
      // whip: cue frame = 100 + ⌈9/2⌉ = 105; whoosh-short peak 0.15 s; start frame = ⌊105 − 0.15·num/den⌋ (BigInt: (105·100·den − 15·num) div (100·den))
      const w = p.suggestions.find((s) => s.key === `transition-move:${c2}`)!;
      expect(T.frameIndexAt(w.cueAt, rate)).toBe(105);
      const wStart = Number((105n * 100n * BigInt(rate.den) - 15n * BigInt(rate.num)) / (100n * BigInt(rate.den)));
      expect(T.eq(w.start, T.frameTime(wStart, rate))).toBe(true);
      // reveal: cueAt = start + (27 − 3)·2/3 = start + 16 s, exact rational
      const r = p.suggestions.find((s) => s.key === `reveal:${m}@1`)!;
      expect(T.eq(r.cueAt, T.add(mc.start, T.rt(16, 1)))).toBe(true);
      expect(T.isFrameAligned(r.start, rate)).toBe(true);
      // the riser's own end (start + 1.5 s) lies within one frame before the section start: ±1 frame, as stated (C8)
      const gap = T.sub(r.cueAt, T.add(r.start, T.rt(3, 2)));
      expect(T.isNegative(gap)).toBe(false);
      expect(T.lt(gap, T.frameTime(1, rate))).toBe(true);
    });
  }
});

describe('D3: density', () => {
  it('20.5 s with 40 whip transitions: no two starts < 1.5 s apart, no 10 s span with > 2, at most ⌈20.5/8⌉ = 3; the rest skipped with reasons', () => {
    const b = builder({ num: 30, den: 1 });
    const ids = Array.from({ length: 41 }, (_, i) => b.video(i * 15, 15));
    for (const id of ids.slice(1)) b.step('set_transition', { clipId: id, type: 'whip-left', frames: 4 });
    const p = planSoundSuggestions(b.doc, OWNER);
    const starts = p.suggestions.map((s) => s.start);
    expect(starts.length).toBeGreaterThan(0);
    expect(starts.length).toBeLessThanOrEqual(3);
    for (let i = 1; i < starts.length; i++) expect(T.lt(T.sub(starts[i]!, starts[i - 1]!), SOUND_DESIGN_LIMITS.minGap)).toBe(false);
    for (let i = 0; i + 2 < starts.length; i++) expect(T.lt(T.sub(starts[i + 2]!, starts[i]!), SOUND_DESIGN_LIMITS.window)).toBe(false);
    expect(p.suggestions.length + p.skipped.length).toBe(40);
    expect(new Set(p.skipped.map((s) => s.why))).toEqual(new Set(['gap', 'window', 'film-cap'].filter((w) => p.skipped.some((s) => s.why === w))));
    expect(p.skipped.every((s) => ['gap', 'window', 'film-cap'].includes(s.why))).toBe(true);
    // hand-derived: all equal priority → by start: cue 1 (whip on clip 1, cue frame 15+2=17, start ⌊17−4.5⌋=12), next ≥ 45 f later …
    expect(T.frameIndexAt(starts[0]!, { num: 30, den: 1 })).toBe(12);
    expect(starts).toHaveLength(3);
    // the second taken is the first whose start ≥ 12+45 = 57: clip k's start = 15k + 2 − 5 = 15k − 3 ≥ 57 → k = 4 → 57; the third must be ≥ 12 + 300 = 312: 15k − 3 ≥ 312 → k = 21 → 312
    expect(starts.map((s) => T.frameIndexAt(s, { num: 30, den: 1 }))).toEqual([12, 57, 312]);
  });
});

describe('C5: speech sources', () => {
  function speechFilm() {
    const b = builder({ num: 30, den: 1 });
    b.video(0, 600);
    const seg = (id: string, s: number, d: number) => ({ id, start: T.rt(s, 1), duration: T.rt(d, 1), text: 'מילים', original: null, speaker: null, timing: 'segment' as const, words: [] });
    const tr = (assetId: string, segments: ReturnType<typeof seg>[]) => ({ assetId, language: 'he', origin: { kind: 'manual' as const, provider: null, model: null, createdAt: '2026-12-02T00:00:00Z', createdBy: 'test' }, segments });
    b.audioAsset('ast_s1', 30, 20); b.audioAsset('ast_s2', 31, 20); b.audioAsset('ast_p1', 32, 20); b.audioAsset('ast_p2', 33, 20); b.audioAsset('ast_mu', 34, 20);
    const a1 = b.step('add_track', { kind: 'audio', name: 'דיבור' }).trackId as string;
    const a2 = b.step('add_track', { kind: 'audio', name: 'חלקי' }).trackId as string;
    const a3 = b.step('add_track', { kind: 'audio', name: 'מוזיקה' }).trackId as string;
    b.step('add_clip', { assetId: 'ast_s1', trackId: a1, start: b.f(0), duration: b.f(90) });
    b.step('add_clip', { assetId: 'ast_s2', trackId: a1, start: b.f(360), sourceIn: b.f(30), duration: b.f(90) });
    b.step('add_clip', { assetId: 'ast_p1', trackId: a2, start: b.f(0), duration: b.f(90) });
    b.step('add_clip', { assetId: 'ast_p2', trackId: a2, start: b.f(150), duration: b.f(90) });
    b.step('add_clip', { assetId: 'ast_mu', trackId: a3, start: b.f(0), duration: b.f(600) });
    const d = structuredClone(b.doc);
    d.transcripts.ast_s1 = tr('ast_s1', [seg('sg1', 0, 2)]);
    d.transcripts.ast_s2 = tr('ast_s2', [seg('sg2', 1, 2)]); // source 1–3 s; the clip shows source 1 s at 12 s → phrase on 12–14 s
    d.transcripts.ast_p1 = tr('ast_p1', [seg('sg3', 4, 1)]);
    b.doc = d;
    return { b, a1, a2, a3 };
  }
  it('sources: every clip with sound transcribed; a partly transcribed track is left out and named; music is neither', () => {
    const { b, a1, a2 } = speechFilm();
    expect(validateProject(b.doc)).toEqual([]);
    expect(speechSourceTracks(b.doc)).toEqual({ sources: [a1], leftOut: [{ trackId: a2, name: 'חלקי' }] });
  });
  it('a suggestion under a phrase of a source track starts unticked (speech); one outside stays on; a phrase on the left-out track does not count', () => {
    const { b } = speechFilm();
    const tIn = b.title(30, 30);   // 1 s: inside sg1 (0–2 s) → off
    const tMid = b.title(120, 30); // 4 s: only the left-out track has a phrase there (sg3, source 4–5 s) → on
    const tOut = b.title(390, 30); // 13 s: inside sg2 on the timeline (12–14 s) → off
    const p = planSoundSuggestions(b.doc, OWNER);
    const by = Object.fromEntries(p.suggestions.map((s) => [s.anchorClipId, s]));
    expect(by[tIn]).toMatchObject({ default: 'off', reasons: ['speech'] });
    expect(by[tMid]).toMatchObject({ default: 'on', reasons: [] });
    expect(by[tOut]).toMatchObject({ default: 'off', reasons: ['speech'] });
    expect(p.speechLeftOut).toHaveLength(1);
  });
});

describe('C9: existing sounds', () => {
  it('procedural, library-sound and stock-sound clips within minGap block a cue; built-in music and camera audio never do', () => {
    const b = builder({ num: 30, den: 1 });
    b.video(0, 1500);
    const tA = b.title(150, 30), tB = b.title(450, 30), tC = b.title(750, 30), tD = b.title(1050, 30), tE = b.title(1350, 30);
    b.sfxAsset('ast_pop', 40, 'sfx.pop');
    b.audioAsset('ast_lib', 41, 1, { provenance: { origin: 'upload', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', library: { itemId: 'src/a.wav', sourceId: 'src', kind: 'sound', title: 'a', sourceSha256: 'a'.repeat(64), ledger: { item: 'src' }, licence: { id: 'CC0-1.0' }, flags: {} } } });
    b.audioAsset('ast_bm', 42, 20, { provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'test', procedural: { id: 'music.calm', version: 1, generator: 'music' } } });
    b.asset('ast_cam', { kind: 'video', name: 'cam.mp4', contentHash: HASH(43), container: 'mp4', mimeType: 'video/mp4', duration: T.rt(20, 1), video: { width: 640, height: 360, frameRate: { num: 30, den: 1 }, codec: 'h264', rotation: 0, frameCount: 600 }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' } });
    const a = b.step('add_track', { kind: 'audio' }).trackId as string;
    b.step('add_clip', { assetId: 'ast_pop', trackId: a, start: b.f(170), duration: b.f(10) });   // 0.67 s after tA's start → blocks
    b.step('add_clip', { assetId: 'ast_lib', trackId: a, start: b.f(420), duration: b.f(10) });   // 1 s before tB → blocks
    b.step('add_clip', { assetId: 'ast_bm', trackId: a, start: b.f(740), duration: b.f(20) });    // music: never counts
    const v2 = b.step('add_track', { kind: 'video' }).trackId as string;
    b.step('add_clip', { assetId: 'ast_cam', trackId: v2, start: b.f(1040), duration: b.f(30) }); // camera audio: never counts
    b.step('add_clip', { assetId: 'ast_pop', trackId: a, start: b.f(1350 - 45), duration: b.f(10) }); // exactly minGap before tE: not "within"
    expect(validateProject(b.doc)).toEqual([]);
    const p = planSoundSuggestions(b.doc, OWNER);
    expect(p.skipped).toEqual([{ key: `title:${tA}`, why: 'existing-sound' }, { key: `title:${tB}`, why: 'existing-sound' }].sort((x, y) => (x.key < y.key ? -1 : 1)));
    expect(p.suggestions.map((s) => s.anchorClipId).sort()).toEqual([tC, tD, tE].sort());
  });
});

describe('C3: the booth filter', () => {
  const film = () => { const b = builder({ num: 30, den: 1 }); b.video(0, 600); const t = b.title(60, 30); return { b, t }; };
  it('bad → the first alternative that is not bad; all bad → dropped and counted for the owner view only', () => {
    const { b, t } = film();
    const p1 = planSoundSuggestions(b.doc, { ...OWNER, heard: { ...ALL_OK, 'sfx.thud': 'bad' } });
    expect(p1.suggestions.map((s) => [s.anchorClipId, s.sfxId])).toEqual([[t, 'sfx.pop']]);
    expect(p1.suggestions[0]!.alternatives).toEqual(['sfx.chime']); // the owner view hides the bad thud
    const allBad = { ...ALL_OK, 'sfx.thud': 'bad' as const, 'sfx.pop': 'bad' as const, 'sfx.chime': 'bad' as const };
    const p2 = planSoundSuggestions(b.doc, { ...OWNER, heard: allBad });
    expect(p2.suggestions).toEqual([]);
    expect(p2.droppedBad).toBe(1);
    const p3 = planSoundSuggestions(b.doc, { heard: allBad, unheardAllowed: false, ownerView: false });
    expect(p3.suggestions).toEqual([]);
    expect('droppedBad' in p3).toBe(false);
    const p4 = planSoundSuggestions(b.doc, { heard: { ...ALL_OK, 'sfx.thud': 'bad' }, unheardAllowed: false, ownerView: false });
    expect(p4.suggestions[0]!.alternatives).toEqual(['sfx.thud', 'sfx.chime']); // not the owner: alternatives are not filtered by a booth answer
  });
  it('bad falls through to an unheard alternative: offered only with unheardAllowed, with reason unheard', () => {
    const { b, t } = film();
    const heard = { ...ALL_OK, 'sfx.thud': 'bad' as const, 'sfx.pop': 'unheard' as const };
    expect(planSoundSuggestions(b.doc, { ...OWNER, heard }).suggestions).toEqual([]);
    const open = planSoundSuggestions(b.doc, { ...OWNER, heard, unheardAllowed: true });
    expect(open.suggestions.map((s) => [s.anchorClipId, s.sfxId, s.reasons, s.default])).toEqual([[t, 'sfx.pop', ['unheard'], 'on']]);
  });
  it('heard absent: every sound unheard and nothing hidden — guarded offers nothing, open offers all with reason unheard', () => {
    const { b } = film();
    expect(planSoundSuggestions(b.doc, { unheardAllowed: false, ownerView: false }).suggestions).toEqual([]);
    const open = planSoundSuggestions(b.doc, { unheardAllowed: true, ownerView: false });
    expect(open.suggestions.map((s) => [s.sfxId, s.reasons])).toEqual([['sfx.thud', ['unheard']]]);
  });
  it('gainDb comes from soundLevel with the given peak (no peak → null)', () => {
    const { b } = film();
    expect(planSoundSuggestions(b.doc, { ...OWNER, peaks: { 'sfx.thud': -1 } }).suggestions[0]!.gainDb).toBe(-11);
    expect(planSoundSuggestions(b.doc, { ...OWNER, peaks: { 'sfx.thud': null } }).suggestions[0]!.gainDb).toBe(0);
    expect(planSoundSuggestions(b.doc, OWNER).suggestions[0]!.gainDb).toBeNull();
  });
});

describe('C10: served keys, removed by hand, kept', () => {
  it('a placed key is not offered again; a deleted sound is listed removed-by-hand and not offered; edited and cue-gone clips are kept; a template sound on our track is not ours', () => {
    const fm = d2Film();
    const p0 = planSoundSuggestions(fm.doc, OWNER);
    const pick = (k: string) => p0.suggestions.find((s) => s.key === k)!;
    const sfxAsset = (sfxId: string, k: number) => ({ sfxId, peakDbfs: -3, asset: { kind: 'audio', name: `${sfxId}.wav`, contentHash: HASH(k), byteSize: 1, container: 'wav', mimeType: 'audio/wav', duration: T.rt(2, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: { origin: 'generated', importedAt: '2026-12-02T00:00:00Z', importedBy: 'server', procedural: { id: sfxId, version: 1, generator: 'ffmpeg lavfi formula; no third-party content' } } } });
    const keys = [`title:${fm.t1}`, `transition-flash:${fm.c3}`, `freeze:${fm.c4}`, `title:${fm.t2}`];
    const placements = keys.map((k) => { const s = pick(k); return { key: s.key, kind: s.kind, anchorClipId: s.anchorClipId, cueAt: s.cueAt, sfxId: s.sfxId, start: s.start, gain: 0.2 }; });
    const r = applyTransaction(fm.doc, [{ op: 'apply_sound_suggestions', args: { assets: [sfxAsset('sfx.thud', 70), sfxAsset('sfx.shutter', 71)], track: { create: true, name: 'אפקטים קוליים' }, duck: null, placements, steps: ['test'] } }], { idSeed: 'ap_', actor: 'user:local', allowInternal: true });
    let doc = r.doc;
    const out = r.results[0]!.output as { clipIds: Record<string, string>; trackId: string; runId: string };
    const p1 = planSoundSuggestions(doc, OWNER);
    expect(p1.runId).toBe(out.runId);
    expect(p1.trackId).toBe(out.trackId);
    for (const k of keys) expect(p1.suggestions.some((s) => s.key === k), k).toBe(false);
    expect(p1.removedByHand).toEqual([]);
    expect(p1.kept).toEqual([]);
    // the owner deletes the thud of T1, changes the level of the freeze shutter, and deletes the clip of T2's title
    let n = 0;
    const step = (op: string, args: Record<string, unknown>) => { doc = applyTransaction(doc, [{ op, args }], { idSeed: `c${n++}_`, actor: 'user:local' }).doc; };
    step('delete_clip', { clipId: out.clipIds[`title:${fm.t1}`]! });
    step('set_clip_gain', { clipId: out.clipIds[`freeze:${fm.c4}`]!, gain: 0.1 });
    step('delete_clip', { clipId: fm.t2 });
    // a template sound on our track (not placed by the run)
    doc = structuredClone(doc);
    doc.assets.ast_tpl = { ...doc.assets[Object.keys(doc.assets).find((id) => doc.assets[id]!.provenance.procedural?.id === 'sfx.thud')!]!, id: 'ast_tpl', contentHash: HASH(72) };
    const tpl = applyTransaction(doc, [{ op: 'add_clip', args: { assetId: 'ast_tpl', trackId: out.trackId, start: fm.f(1600), withLinkedAudio: false } }], { idSeed: 'tpl_', actor: 'user:local' });
    doc = tpl.doc;
    const tplClip = tpl.results[0]!.output!.clipId as string;
    const p2 = planSoundSuggestions(doc, OWNER);
    expect(p2.removedByHand).toEqual([{ key: `title:${fm.t1}`, kind: 'title', anchorClipId: fm.t1, sfxId: 'sfx.thud' }]);
    expect(p2.suggestions.some((s) => s.key === `title:${fm.t1}`)).toBe(false);
    expect(p2.kept).toEqual([
      { clipId: out.clipIds[`freeze:${fm.c4}`]!, key: `freeze:${fm.c4}`, why: 'edited' },
      { clipId: out.clipIds[`title:${fm.t2}`]!, key: `title:${fm.t2}`, why: 'cue-gone' },
    ].sort((a, b) => (a.key < b.key ? -1 : 1)));
    // the template sound on our track is never listed as ours (C2a)
    expect(p2.kept.some((k) => k.clipId === tplClip)).toBe(false);
    expect(p2.removedByHand.some((k) => k.key.includes(tplClip))).toBe(false);
    expect(soundDesignRunOf(doc)!.params.cues[`title:${fm.t1}`]).toBeDefined();
  });
  it('a clip on our track that the run did not place makes a cue track-busy when the sound would overlap it', () => {
    const b = builder({ num: 30, den: 1 });
    b.video(0, 600);
    const t = b.title(60, 30);
    b.sfxAsset('ast_x', 80, 'sfx.whoosh');
    const fx = b.step('add_track', { kind: 'audio', name: 'אפקטים קוליים' }).trackId as string;
    // a run that owns fx but placed nothing here yet; a loud built-in music bed? no — a plain (non-effect) audio clip, so existing-sound does not fire
    b.audioAsset('ast_bed', 81, 20);
    b.step('add_clip', { assetId: 'ast_bed', trackId: fx, start: b.f(0), duration: b.f(300) });
    const d = structuredClone(b.doc);
    d.recipeRuns.run_sd = { id: 'run_sd', recipeId: 'sounddesign', params: { version: 1, sequenceId: d.mainSequenceId, trackId: fx, cues: {} }, createdIds: [], fingerprints: {}, steps: [] };
    const p = planSoundSuggestions(d, OWNER);
    expect(p.trackId).toBe(fx);
    expect(p.skipped).toEqual([{ key: `title:${t}`, why: 'track-busy' }]);
  });
});

describe('D9 core half: determinism', () => {
  it('two plans of structuredClone copies are deep-equal; keys tie-break with < (code-unit order, not locale)', () => {
    const fm = d2Film();
    const a = planSoundSuggestions(fm.doc, { ...OWNER, peaks: { 'sfx.thud': -2.5, 'sfx.riser': -6 } });
    const b = planSoundSuggestions(structuredClone(fm.doc), { ...OWNER, peaks: { 'sfx.thud': -2.5, 'sfx.riser': -6 } });
    expect(b).toEqual(a);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    // two titles at the same frame, ids that order differently under < and under a Hebrew/English locale compare
    const bb = builder({ num: 30, den: 1 });
    bb.video(0, 600);
    const x = bb.title(0, 30), y = bb.title(0, 30);
    const d = structuredClone(bb.doc);
    for (const t of d.sequences[d.mainSequenceId]!.tracks) for (const c of t.clips) { if (c.id === x) c.id = 'clp_B'; if (c.id === y) c.id = 'clp_a'; }
    expect(validateProject(d)).toEqual([]);
    const p = planSoundSuggestions(d, OWNER);
    // 'title:clp_B' < 'title:clp_a' in code units ('B' 0x42 < 'a' 0x61); localeCompare would put clp_a first
    expect(p.suggestions.map((s) => s.key)).toEqual(['title:clp_B']);
    expect(p.skipped).toEqual([{ key: 'title:clp_a', why: 'gap' }]);
  });
});
