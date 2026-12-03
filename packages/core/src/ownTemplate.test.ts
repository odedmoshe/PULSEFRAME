/**
 * Capture of an own template (wave 8 owntemplate, builder W1; verifier C2, C5, C6, C8, C9, C13). Synthetic, labelled test data:
 * nothing here is a measurement and nobody has looked at a film made from these definitions.
 * The fixture film: 30 fps, a music file with a steady 80 BPM grid from 0.5 s (a bar every four beats from beat 0), the first cut
 * two beats into the first bar, cuts at 0, 2, 3½, 4 and 6⅔ beats after it and the end at 8 (proof check K1), and every kind of
 * thing a template does not keep (K12).
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import {
  applyTransaction, captureOwnTemplate, createProject, DEFAULT_CAPTION_STYLE, DEFAULT_TEXT_STYLE, MAX_TEMPLATE_OPS, MUSIC_GENERATOR, MUSIC_RECORDED_GENERATOR, OWN_TEMPLATE_REFUSALS, ownSchematic, OwnTemplateRefusal,
  partitionProblems, TemplateDefSchema, TICKS_PER_BEAT, type Asset, type MediaClip, type ProjectDocument, type TextClip,
} from './index.ts';

const RATE = { num: 30, den: 1 };
const hash = (n: number) => `sha256:${n.toString(16).padStart(64, '0')}`;
const prov = { origin: 'fixture' as const, importedAt: '2026-11-26T00:00:00.000Z', importedBy: 'test' };
const origin = { method: 'test grid (synthetic)', params: {}, createdAt: '2026-11-26T00:00:00.000Z', createdBy: 'test', edited: false };
let seq = 1;
const image = (id: string, name = `${id}.png`): Asset => ({ id, kind: 'image', name, contentHash: hash(seq++), byteSize: 100, container: 'png', mimeType: 'image/png', duration: T.ZERO, image: { width: 1920, height: 1080, codec: 'png', hasAlpha: false }, provenance: prov });
const video = (id: string, seconds = 60): Asset => ({ id, kind: 'video', name: `${id}.mp4`, contentHash: hash(seq++), byteSize: 1000, container: 'mp4', mimeType: 'video/mp4', duration: T.rt(seconds, 1), video: { width: 1920, height: 1080, frameRate: RATE, codec: 'h264', rotation: 0, frameCount: null }, audio: { sampleRate: 48000, channels: 2, codec: 'aac' }, provenance: prov });
const sound = (id: string, seconds = 60, p: Asset['provenance'] = prov): Asset => ({ id, kind: 'audio', name: `${id}.wav`, contentHash: hash(seq++), byteSize: 100, container: 'wav', mimeType: 'audio/wav', duration: T.rt(seconds, 1), audio: { sampleRate: 48000, channels: 2, codec: 'pcm_s16le' }, provenance: p });
/** 80 BPM from 0.5 s: beat k at (500 + 750k) ms. */
const BEATS80 = Array.from({ length: 76 }, (_, k) => T.rt(500 + 750 * k, 1000));
const fr = (f: number) => T.frameTime(f, RATE);

function base(id = 'prj_own'): ProjectDocument {
  const doc = createProject({ id, name: 'Summer at the lake', width: 1920, height: 1080, frameRate: RATE });
  for (const k of ['img_a', 'img_b', 'img_c', 'img_d', 'img_e', 'img_pip']) doc.assets[k] = image(k);
  doc.assets.vid_a = video('vid_a');
  doc.assets.mus = sound('mus');
  doc.analyses.mus = { assetId: 'mus', beats: { origin, bpm: 80, confidence: 0.9, beats: BEATS80, downbeats: BEATS80.filter((_, i) => i % 4 === 0), meter: 4 } } as never;
  return doc;
}
let n = 0;
function run(doc: ProjectDocument, op: string, args: Record<string, unknown>): { doc: ProjectDocument; out: Record<string, unknown> } {
  const r = applyTransaction(doc, [{ op, args }], { idSeed: `t${n++}_`, actor: 'test' });
  return { doc: r.doc, out: (r.results[0] as { output?: Record<string, unknown> }).output ?? {} };
}
const clipOf = (doc: ProjectDocument, id: string) => doc.sequences[doc.mainSequenceId]!.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!;
/** Cut frames of the fixture: the first cut at beat 2 (2.0 s), then 2, 3½, 4, 6⅔ and 8 beats later at 80 BPM, each on its nearest frame. */
const CUTS = [60, 105, 139, 150, 210, 240];

/** The K1 film: shots only, on the music, no gaps. */
function rhythmFilm(o: { cuts?: number[]; music?: boolean } = {}): { doc: ProjectDocument; shots: string[] } {
  let doc = base();
  const cuts = o.cuts ?? CUTS, shots: string[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const r = run(doc, 'add_clip', { assetId: ['img_a', 'img_b', 'img_c', 'img_d', 'img_e'][i % 5], trackId: 'trk_video', start: fr(cuts[i]!), duration: fr(cuts[i + 1]! - cuts[i]!) });
    doc = r.doc; shots.push(r.out.clipId as string);
  }
  if (o.music !== false) doc = run(doc, 'add_clip', { assetId: 'mus', trackId: 'trk_audio', start: T.ZERO }).doc;
  return { doc, shots };
}
const opts = { name: 'Our rhythm', genre: 'memories' as const, lang: 'he' as const, keepWords: false };

describe('capture: positions on the beat axis (K1, C12)', () => {
  it('cuts at 0, 2, 3½, 4, 6⅔ and 8 beats after the first are kept as ticks [0, 384, 672, 768, 1280, 1536] after the lead, each with the smallest denominator', () => {
    const { def, report } = captureOwnTemplate(rhythmFilm().doc, opts);
    expect(def.own).toMatchObject({ axis: 'beats', lead: 2 * TICKS_PER_BEAT, meter: 4, rate: RATE, origin: { bpm: 80, slots: 5 } });
    let p = 0;
    const rel = [0, ...def.slots.map((s) => (p += (s.span as { ticks: number }).ticks))];
    expect(rel).toEqual([0, 384, 672, 768, 1280, 1536]);
    expect(report.axis).toBe('beats');
    expect(report.axisReason).toBeNull();
    expect(report.notKept.map((r) => r.code)).not.toContain('cut_rounded');
    expect(def.tempo.fallbackBpm).toBe(80);
    expect(def.music).toEqual({ need: 'optional', startAt: 'first-downbeat' });
    expect(def.slotUse).toEqual({ mode: 'all', min: 1 });
  });
  it('a film without music is saved in frames from the first cut (music_none); two songs give music_many; a sped song music_speed', () => {
    const none = captureOwnTemplate(rhythmFilm({ music: false }).doc, opts);
    expect(none.report).toMatchObject({ axis: 'frames', axisReason: 'music_none' });
    expect(none.def.own).toMatchObject({ axis: 'frames', lead: 0 });
    expect(none.def.slots.map((s) => (s.span as { frames: number }).frames)).toEqual([45, 34, 11, 60, 30]);
    let two = rhythmFilm().doc;
    const t2 = run(two, 'add_track', { kind: 'audio' });
    two = run(t2.doc, 'add_clip', { assetId: 'mus', trackId: t2.out.trackId, start: fr(30) }).doc;
    expect(captureOwnTemplate(two, opts).report.axisReason).toBe('music_many');
    const sped = rhythmFilm().doc;
    const m = sped.sequences[sped.mainSequenceId]!.tracks.find((t) => t.kind === 'audio')!.clips[0] as MediaClip;
    m.speed = { num: 2, den: 1 };
    expect(captureOwnTemplate(sped, opts).report.axisReason).toBe('music_speed');
  });
  it('a muted sound track gives no axis', () => {
    const { doc } = rhythmFilm();
    doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.kind === 'audio')!.muted = true;
    expect(captureOwnTemplate(doc, opts).report.axisReason).toBe('music_none');
  });
  it('the id is tpl.own- and 12 hex of the definition without id and name: the same film gives the same id, another name too', () => {
    const a = captureOwnTemplate(rhythmFilm().doc, opts).def, b = captureOwnTemplate(rhythmFilm().doc, { ...opts, name: 'Another name' }).def;
    expect(a.id).toMatch(/^tpl\.own-[0-9a-f]{12}$/);
    expect(b.id).toBe(a.id);
    expect(b.name).toEqual({ he: 'Another name', en: 'Another name' });
    const c = captureOwnTemplate(rhythmFilm({ cuts: [60, 105, 150, 210, 240] }).doc, opts).def;
    expect(c.id).not.toBe(a.id);
  });
});

/** The K12 film: the rhythm film plus everything a template does not keep, each at a known frame. */
function fullFilm(): { doc: ProjectDocument; ids: Record<string, string> } {
  let { doc, shots } = rhythmFilm({ cuts: [60, 105, 139, 150, 210, 240, 270] });
  const ids: Record<string, string> = {};
  // a camera move (apply_motion_preset)
  doc = run(doc, 'apply_motion_preset', { clipId: shots[1], presetId: 'motion.in.zoom-in' }).doc;
  // shot effects: a date stamp with typed digits (its text is dropped), a colour table (dropped whole), a sepia (kept)
  doc = run(doc, 'add_effect', { clipId: shots[0], type: 'stylize.date-stamp', params: { text: "'05 7 14", corner: 'top-left' } }).doc;
  doc = run(doc, 'add_effect', { clipId: shots[0], type: 'color.lut', params: { lut: '' } }).doc;
  doc = run(doc, 'add_effect', { clipId: shots[0], type: 'color.sepia', params: { amount: 0.4 } }).doc;
  // a picture on V2 (picture in picture)
  const v2 = run(doc, 'add_track', { kind: 'video' });
  const pip = run(v2.doc, 'add_clip', { assetId: 'img_pip', trackId: v2.out.trackId, start: fr(150), duration: fr(30) });
  doc = pip.doc; ids.pip = pip.out.clipId as string;
  // narration on its own sound track
  doc.assets.narr = sound('narr', 5);
  const a2 = run(doc, 'add_track', { kind: 'audio' });
  const narr = run(a2.doc, 'add_clip', { assetId: 'narr', trackId: a2.out.trackId, start: fr(90) });
  doc = narr.doc; ids.narr = narr.out.clipId as string;
  // titles: one with a person field and a free-string font, one credits card, one plain title with a style and a letter animation
  doc.people = { per_1: { id: 'per_1', name: 'Noa', birthDate: null } };
  const t1 = run(doc, 'add_text', { trackId: 'trk_text', text: 'Happy birthday {name:per_1}, {hebrewDate}', start: fr(75), duration: fr(60), fields: true, style: { fontFamily: 'My Hand Font', color: '#FFD400' } });
  doc = t1.doc; ids.t1 = t1.out.clipId as string;
  const t2 = run(doc, 'add_text', { trackId: 'trk_text', text: 'Photos: library', start: fr(240), duration: fr(30) });
  doc = t2.doc; ids.credits = t2.out.clipId as string;
  (clipOf(doc, ids.credits) as TextClip).role = 'credits';
  const t3 = run(doc, 'add_text', { trackId: 'trk_text', text: 'At the lake', start: fr(150), duration: fr(45), presetId: 'yellow-pop', animation: { by: 'letter', in: 'rise', out: 'fade', loop: null, inFrames: 12, outFrames: 9 }, transform: { x: 0.1, y: 0.3 } });
  doc = t3.doc; ids.t3 = t3.out.clipId as string;
  // a drawn clip on the text track (any kind: capture never draws it)
  doc.sequences[doc.mainSequenceId]!.tracks.find((t) => t.kind === 'text')!.clips.push({ id: 'drw_1', type: 'drawn', start: fr(200), duration: fr(20), transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, drawn: { kind: 'ink' } } as never);
  ids.drawn = 'drw_1';
  // set directly at the end (capture only reads the keys; the document is not validated again): a gap after shot 5 (it ends 10
  // frames before shot 6 starts), a speed on shot 3, a privacy region on shot 4
  const s5 = clipOf(doc, shots[4]!) as MediaClip;
  s5.duration = T.sub(s5.duration, fr(10));
  (clipOf(doc, shots[2]!) as MediaClip).speed = { num: 2, den: 1 };
  (clipOf(doc, shots[3]!) as MediaClip).redact = [{}] as never;
  return { doc, ids };
}

describe('capture: what is kept and what is not (K12, C2, C6, C13)', () => {
  it('the report lists exactly gap_closed, camera_move, redact, speed, drawn, other_pictures, own_sound, effect_text_param, lut, credits_card, person_field, font_family, with times', () => {
    const { doc } = fullFilm();
    const { def, report } = captureOwnTemplate(doc, opts);
    // the K12 list, plus music_file: this film's music is a file (built-in music is kept as its style instead, below)
    expect(report.notKept.map((r) => r.code).sort()).toEqual(['camera_move', 'credits_card', 'drawn', 'effect_text_param', 'font_family', 'gap_closed', 'lut', 'music_file', 'other_pictures', 'own_sound', 'person_field', 'redact', 'speed'].sort());
    const at = Object.fromEntries(report.notKept.map((r) => [r.code, r.atFrames]));
    expect(at).toMatchObject({ gap_closed: [230], camera_move: [105], speed: [139], redact: [150], effect_text_param: [60], lut: [60], other_pictures: [150], own_sound: [90], person_field: [75], font_family: [75], credits_card: [240], drawn: [200] });
    // the template holds none of them
    const json = JSON.stringify(def);
    for (const word of ['color.lut', "'05 7 14", 'My Hand Font', 'per_1', 'Photos', 'Noa', 'narr', 'img_', 'Summer', 'ink', 'keyframes', 'redact', 'speed']) expect(json, word).not.toContain(word);
    // every clip of the main sequence is in exactly one list
    expect(partitionProblems(doc, report)).toEqual([]);
    expect(TemplateDefSchema.safeParse(def).success).toBe(true);
  });
  it('the «מה נשמר» counts are computed from the saved definition itself (C6)', () => {
    const { def, report } = captureOwnTemplate(fullFilm().doc, { ...opts, keepWords: true });
    const kept = Object.fromEntries(report.kept.map((k) => [k.kind, k.count]));
    expect(kept).toEqual({
      shots: def.slots.length, titles: def.texts.length, looks: def.adjust.length, transitions: def.slots.filter((s) => s.transitionIn).length,
      shot_effects: def.slots.reduce((x, s) => x + (s.effects?.length ?? 0), 0), music_style: 0, title_words: 2,
    });
    expect(kept).toMatchObject({ shots: 6, titles: 2, shot_effects: 2 });
    expect(def.hint).toEqual({ he: '6 צילומים על הפעימות של המוזיקה · 2 כותרות · 0 מראות', en: '6 shots on the beats of the music · 2 titles · 0 looks' });
    const verdicts = report.clips.filter((v) => v.kept);
    expect(verdicts.filter((v) => v.kept && v.as === 'slot')).toHaveLength(def.slots.length);
    expect(verdicts.filter((v) => v.kept && v.as === 'title')).toHaveLength(def.texts.length);
  });
  it('person tokens become the placeholder (person_field); fontFamily outside FONT_CATALOG becomes the default (font_family); color.lut is dropped whole (lut); credits cards are not kept', () => {
    const { doc, ids } = fullFilm();
    const off = captureOwnTemplate(doc, opts);
    const title1 = off.def.texts[0]!;
    // words not kept: only the live tokens of FIELD_NAMES, with the placeholder as fallback
    expect(title1.default).toEqual({ he: '{hebrewDate}', en: '{hebrewDate}' });
    expect(title1.fallback).toEqual({ he: 'כותרת 1', en: 'Title 1' });
    expect(title1.style?.fontFamily).toBe(DEFAULT_TEXT_STYLE.fontFamily);
    expect(title1.style?.color).toBe('#FFD400');
    expect(off.def.texts[1]!.default).toEqual({ he: 'כותרת 2', en: 'Title 2' });
    const on = captureOwnTemplate(doc, { ...opts, keepWords: true });
    expect(on.def.texts[0]!.default).toEqual({ he: 'Happy birthday , {hebrewDate}', en: 'Happy birthday , {hebrewDate}' });
    expect(on.def.texts[1]!.default.en).toBe('At the lake');
    expect(on.def.own?.keptWords).toBe(true);
    const shot1 = off.def.slots[0]!;
    expect(shot1.effects).toEqual([{ type: 'stylize.date-stamp', params: { size: 0.045, corner: 'top-left', color: '#FF9A2E', glow: 0.5 } }, { type: 'color.sepia', params: { amount: 0.4 } }]);
    expect(off.report.clips.find((v) => v.clipId === ids.credits)).toEqual({ clipId: ids.credits, kept: false, code: 'credits_card' });
    expect(off.report.clips.find((v) => v.clipId === ids.drawn)).toEqual({ clipId: ids.drawn, kept: false, code: 'drawn' });
  });
  it('titles keep their own from/to on the axis, their style, place and letter animation (seconds at the film\'s rate)', () => {
    const { def } = captureOwnTemplate(fullFilm().doc, opts);
    const t = def.texts[1]!; // "At the lake", frames 150–195
    // positions are from the axis origin (the bar start): frame 150 is 5.0 s = beat 6, frame 195 is beat 8
    expect(t.on).toEqual({ slot: 'shot4', from: 6 * 192, to: 8 * 192 });
    expect(t.place).toEqual({ x: 0.1, y: 0.3 });
    expect(t.anim).toEqual({ by: 'letter', in: 'rise', out: 'fade', loop: null, inSeconds: 0.4, outSeconds: 0.3 });
    expect(t.style).toMatchObject({ fontFamily: 'Rubik', color: '#FFE600', stroke: '#000000', strokeFrac: 0.1, sizeFrac: 0.07 });
    expect(t.presetId).toBe('yellow-pop');
    expect(t.maxChars).toBe(60);
    expect(ownSchematic(def)).toMatchObject({ unit: 'ticks', meter: 4, lead: 384, texts: [{ from: def.texts[0]!.on!.from, to: def.texts[0]!.on!.to }, { from: 1152, to: 1536 }] });
    expect(ownSchematic(def).slots.map((s) => s.accept)).toEqual(['image', 'image', 'image', 'image', 'image', 'image']);
  });
  it('capture never spreads a style, effect or clip object: a planted unknown key on each read schema never reaches the def', () => {
    const { doc, shots } = rhythmFilm();
    let d = run(doc, 'add_effect', { clipId: shots[0], type: 'color.sepia', params: { amount: 0.5 } }).doc;
    d = run(d, 'set_transition', { clipId: shots[1], type: 'dissolve', frames: 6 }).doc;
    d = run(d, 'add_text', { trackId: 'trk_text', text: 'x', start: fr(60), duration: fr(30), animation: { by: 'word', in: 'fade', out: null, loop: null, inFrames: 10, outFrames: 10 } }).doc;
    d = run(d, 'add_adjustment', { span: { start: fr(60), duration: fr(60) }, effects: [{ type: 'color.grayscale', params: { amount: 0.5 } }] }).doc;
    const all = d.sequences[d.mainSequenceId]!.tracks.flatMap((t) => t.clips);
    const plant = (o: object) => { (o as Record<string, unknown>).zzPlanted = 'PLANTED-VALUE'; };
    for (const c of all) {
      plant(c); plant(c.transform);
      for (const e of c.effects ?? []) { plant(e); plant(e.params); }
      if (c.type === 'media' && c.transition) plant(c.transition);
      if (c.type === 'text') { plant(c.style); if (c.animation) plant(c.animation); }
    }
    for (const t of d.sequences[d.mainSequenceId]!.tracks) plant(t);
    const { def, report } = captureOwnTemplate(d, opts);
    expect(JSON.stringify(def)).not.toMatch(/zzPlanted|PLANTED-VALUE/);
    expect(def.slots[1]!.transitionIn).toEqual({ type: 'dissolve', seconds: 0.2, dir: 'fixed' });
    expect(def.adjust).toHaveLength(1);
    expect(partitionProblems(d, report)).toEqual([]);
  });
  it('recorded-kit music is never music.builtin (only the synth generator); no music seed is stored', () => {
    for (const [generator, builtin] of [[MUSIC_GENERATOR, 'music.calm'], [MUSIC_RECORDED_GENERATOR, undefined]] as const) {
      const { doc } = rhythmFilm();
      doc.assets.mus = { ...doc.assets.mus!, provenance: { ...prov, origin: 'generated', procedural: { id: 'music.calm', version: 1, generator, params: { bars: 8, seed: 4242, bpm: 80, meter: 4, synth: 1 } } } };
      const { def, report } = captureOwnTemplate(doc, opts);
      expect(def.music.builtin).toBe(builtin);
      expect(JSON.stringify(def)).not.toContain('4242');
      // built-in music is kept as its style (no row in «מה לא נשמר»); recorded-kit music is listed
      if (builtin) expect(report.notKept.map((r) => r.code)).not.toContain('music_file');
      else expect(report.notKept.map((r) => r.code)).toContain('recorded_music');
      expect(report.kept.find((k) => k.kind === 'music_style')!.count).toBe(builtin ? 1 : 0);
    }
  });
  it('a look keeps its effects, its fade (the planner\'s own opacity shape) and its own from/to', () => {
    const { doc } = rhythmFilm();
    let d = run(doc, 'add_adjustment', { span: { start: fr(105), duration: fr(60) }, effects: [{ type: 'color.grayscale', params: { amount: 0.5 } }] });
    const id = d.out.clipId as string;
    for (const [f, v] of [[0, 0], [9, 1], [51, 1], [60, 0]] as const) d = run(d.doc, 'set_keyframe', { clipId: id, property: 'opacity', time: fr(f), value: v });
    const { def } = captureOwnTemplate(d.doc, opts);
    expect(def.adjust).toEqual([{ key: 'look1', span: { slots: ['shot2'] }, effects: [{ type: 'color.grayscale', params: { amount: 0.5 } }], fadeSeconds: 0.3, on: { slot: 'shot2', from: 768, to: 768 + 512 } }]);
  });
});

describe('capture: the partition rows beyond the clips (C6)', () => {
  it('caption clips and the caption track\'s style, and other sequences, are listed; every clip of the main sequence is in exactly one list', () => {
    const { doc } = rhythmFilm();
    const main = doc.sequences[doc.mainSequenceId]!;
    main.tracks.push({ id: 'trk_cap', kind: 'caption', name: 'C', locked: false, muted: false, hidden: false, caption: { mode: 'manual', linkedTrackId: null, style: { ...DEFAULT_CAPTION_STYLE } }, clips: [{ id: 'cap_1', type: 'caption', start: fr(90), duration: fr(30), transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, text: 'words of the film' }] } as never);
    doc.sequences.seq_other = { ...structuredClone(main), id: 'seq_other' } as never;
    const { def, report } = captureOwnTemplate(doc, opts);
    expect(partitionProblems(doc, report)).toEqual([]);
    expect(report.clips.find((v) => v.clipId === 'cap_1')).toEqual({ clipId: 'cap_1', kept: false, code: 'captions' });
    const rowsOf = Object.fromEntries(report.notKept.map((r) => [r.code, r]));
    expect(rowsOf.captions).toEqual({ code: 'captions', count: 1, atFrames: [90] });
    expect(rowsOf.caption_style).toEqual({ code: 'caption_style', count: 1, atFrames: [0] });
    expect(rowsOf.other_sequences).toEqual({ code: 'other_sequences', count: 1, atFrames: [0] });
    expect(JSON.stringify(def)).not.toContain('words of the film');
  });
});

describe('capture: refusals at save (C5, C8)', () => {
  it('a film without shots: nothing_to_save', () => {
    let err: unknown;
    try { captureOwnTemplate(base(), opts); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(OwnTemplateRefusal);
    expect((err as OwnTemplateRefusal).code).toBe('nothing_to_save');
  });
  it('121 shots: too_many_slots with the numbers', () => {
    const cuts = Array.from({ length: 122 }, (_, i) => i * 12);
    let err: unknown;
    try { captureOwnTemplate(rhythmFilm({ cuts, music: false }).doc, opts); } catch (e) { err = e; }
    expect((err as OwnTemplateRefusal).code).toBe('too_many_slots');
    expect((err as OwnTemplateRefusal).message).toContain('121');
  });
  it('capture refuses too_many_operations at save with the numbers when ownTemplateOpCount exceeds MAX_TEMPLATE_OPS (C8)', () => {
    const cuts = Array.from({ length: 121 }, (_, i) => i * 12);
    const { doc } = rhythmFilm({ cuts, music: false });
    for (const c of doc.sequences[doc.mainSequenceId]!.tracks[0]!.clips) c.effects = Array.from({ length: 16 }, (_, j) => ({ id: `fx${c.id}${j}`, type: 'color.sepia', enabled: true, params: { amount: (j + 1) / 20 } }));
    let err: unknown;
    try { captureOwnTemplate(doc, opts); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(OwnTemplateRefusal);
    expect((err as OwnTemplateRefusal).code).toBe('too_many_operations');
    // 1 picture track + 120 × (1 clip + 16 effects) + 2 music steps
    expect((err as OwnTemplateRefusal).message).toBe(`this template would need ${1 + 120 * 17 + 2} operations to apply; at most ${MAX_TEMPLATE_OPS} fit in one step`);
  });
  it('more than 80 titles: too_many_items from the contract table, with the numbers (integration: was thrown without a row)', () => {
    let { doc } = rhythmFilm();
    for (let i = 0; i < 81; i++) doc = run(doc, 'add_text', { text: 'x', start: fr(60 + i), duration: fr(10) }).doc;
    let err: unknown;
    try { captureOwnTemplate(doc, opts); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(OwnTemplateRefusal);
    expect((err as OwnTemplateRefusal).code).toBe('too_many_items');
    expect((err as OwnTemplateRefusal).message).toBe(OWN_TEMPLATE_REFUSALS.tooManyItems.message(81, 0, 80, 16));
    expect((err as OwnTemplateRefusal).hint).toBe(OWN_TEMPLATE_REFUSALS.tooManyItems.hint);
  });
  it('a transition longer than the 2 s a template holds is kept at 2 s and listed transition_long with its time (integration: was clamped silently)', () => {
    const { doc, shots } = rhythmFilm({ cuts: [60, 150, 240] });
    (clipOf(doc, shots[1]!) as MediaClip).transition = { type: 'dissolve', frames: 75 };
    const { def, report } = captureOwnTemplate(doc, opts);
    expect(def.slots[1]!.transitionIn).toMatchObject({ type: 'dissolve', seconds: 2 });
    expect(report.notKept.find((r) => r.code === 'transition_long')).toEqual({ code: 'transition_long', count: 1, atFrames: [150] });
    // 2 s exactly is kept as it is, with no row
    (clipOf(doc, shots[1]!) as MediaClip).transition = { type: 'dissolve', frames: 60 };
    const exact = captureOwnTemplate(doc, opts);
    expect(exact.def.slots[1]!.transitionIn).toMatchObject({ seconds: 2 });
    expect(exact.report.notKept.map((r) => r.code)).not.toContain('transition_long');
  });
  it('cuts closer than the flash gap are reported cuts_close with times (C5)', () => {
    const { report } = captureOwnTemplate(rhythmFilm({ cuts: [60, 105, 110, 150, 210, 240] }).doc, opts);
    expect(report.cutsClose).toEqual({ atFrames: [110], gapFrames: 11 });
    expect(report.notKept.find((r) => r.code === 'cuts_close')).toEqual({ code: 'cuts_close', count: 1, atFrames: [110] });
  });
  it('a video shot keeps its own sound when its linked sound is on and loud; its source window is reported', () => {
    let doc = base();
    doc = run(doc, 'add_clip', { assetId: 'vid_a', trackId: 'trk_video', start: fr(60), sourceIn: fr(30), duration: fr(45) }).doc;
    const { def, report } = captureOwnTemplate(doc, opts);
    expect(def.slots[0]).toMatchObject({ accept: 'video', keepAudio: true });
    expect(report.notKept.map((r) => r.code)).toEqual(['source_window']);
    expect(partitionProblems(doc, report)).toEqual([]);
  });
});
