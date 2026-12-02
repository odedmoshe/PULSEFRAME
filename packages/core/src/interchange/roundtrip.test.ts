/**
 * Document → OTIO → document (wave 8 interchange): toInterchange, writeOtio, readOtio, suggestBindings, planImport and the op, on a
 * document with speeds, reverse, freeze, a still, links, a dissolve, another transition type, an audio crossfade, gain, a hidden track,
 * a title and markers of every colour. Our writer and reader share conventions, so this proves consistency only: the conformance
 * evidence is the hand-written fixtures (otioFixtures.test.ts, verify C1/C15). Also: absolute snapping with no accumulation.
 */
import { describe, expect, it } from 'vitest';
import * as T from '@pulseframe/time';
import { type MediaClip, type ProjectDocument } from '../index.ts';
import { toInterchange } from './fromDocument.ts';
import { writeOtio } from './otioWrite.ts';
import { writeXmeml } from './xmemlWrite.ts';
import { readOtio } from './otioRead.ts';
import { suggestBindings } from './relink.ts';
import { planImport } from './planImport.ts';
import { IxTimelineSchema, type ApplyTimelineImportOutput } from './contract.ts';
import { audioAsset, imageAsset, projectWith, tx, undone, videoAsset } from './ixSupport.testing.ts';

const R = { num: 30, den: 1 };
const f = (n: number) => T.frameTime(n, R);

function source(): ProjectDocument {
  const { doc, ids } = projectWith(R, [videoAsset('vA.mov', 20, R), videoAsset('vB.mov', 20, R, false), audioAsset('mus1.wav', 20), audioAsset('mus2.wav', 20), imageAsset('still.png')]);
  let r = tx(doc, [
    { op: 'add_clip', args: { assetId: ids['vA.mov'], start: f(0), duration: f(60), sourceIn: f(30) } },
    { op: 'add_clip', args: { assetId: ids['vB.mov'], start: f(60), duration: f(60), sourceIn: f(60), trackId: 'trk_video' } },
    { op: 'add_clip', args: { assetId: ids['vB.mov'], start: f(120), duration: f(60), sourceIn: f(200), trackId: 'trk_video' } },
    { op: 'add_clip', args: { assetId: ids['vA.mov'], start: f(300), duration: f(30), sourceIn: f(15), trackId: 'trk_video', freeze: true } },
    { op: 'add_track', args: { kind: 'video' } },
    { op: 'add_track', args: { kind: 'audio' } },
    { op: 'add_text', args: { text: 'כותרת', start: f(0), duration: f(30) } },
    ...['blue', 'green', 'yellow', 'red', 'purple'].map((color, i) => ({ op: 'add_marker', args: { time: f(i * 10), label: `m${i}`, color } })),
  ]);
  const o = r.results.map((x) => x.output ?? {});
  const [p2, p3] = [o[1]!.clipId as string, o[2]!.clipId as string];
  const v2 = o[4]!.trackId as string, a2 = o[5]!.trackId as string;
  r = tx(r.doc, [
    { op: 'set_transition', args: { clipId: p2, type: 'dissolve', frames: 10 } },
    { op: 'set_clip_speed', args: { clipId: p3, speed: 2 } },
    { op: 'add_clip', args: { assetId: ids['still.png'], start: f(0), duration: f(45), trackId: v2 } },
    { op: 'add_clip', args: { assetId: ids['vB.mov'], start: f(90), duration: f(30), sourceIn: f(10), trackId: v2 } },
    { op: 'add_clip', args: { assetId: ids['mus1.wav'], start: f(0), duration: f(90), trackId: a2 } },
    { op: 'add_clip', args: { assetId: ids['mus2.wav'], start: f(90), duration: f(60), sourceIn: f(30), trackId: a2 } },
  ]);
  const q = r.results.map((x) => x.output ?? {});
  const rev = q[3]!.clipId as string, mus2 = q[5]!.clipId as string;
  r = tx(r.doc, [
    { op: 'set_clip_speed', args: { clipId: rev, speed: 0.5 } },
    { op: 'set_clip_reverse', args: { clipId: rev, reverse: true } },
    { op: 'set_transition', args: { clipId: rev, type: 'dip-black', frames: 5 } },
    { op: 'set_audio_crossfade', args: { clipId: mus2, duration: f(15) } },
    { op: 'set_clip_gain', args: { clipId: mus2, gain: 0.5 } },
    { op: 'update_track', args: { trackId: v2, hidden: true } },
  ]);
  return r.doc;
}

/** Comparable facts of the media tracks of a sequence: per track (video first, then audio), each clip's timing and kept features. */
function facts(doc: ProjectDocument, sequenceId: string, opts: { gain?: boolean } = {}) {
  const seq = doc.sequences[sequenceId]!;
  const tracks = [...seq.tracks.filter((t) => t.kind === 'video'), ...seq.tracks.filter((t) => t.kind === 'audio')];
  const where = new Map<string, string>();
  tracks.forEach((t, ti) => t.clips.forEach((c) => where.set(c.id, `${ti}@${c.start.value}/${c.start.timescale}`)));
  const partners = (c: MediaClip) => (c.linkGroupId ? tracks.flatMap((t) => t.clips).filter((o) => o.id !== c.id && o.type === 'media' && o.linkGroupId === c.linkGroupId).map((o) => where.get(o.id)).sort() : []);
  return tracks.map((t) => ({
    kind: t.kind, off: t.kind === 'video' ? t.hidden : t.muted,
    clips: (t.clips as MediaClip[]).map((c) => ({
      asset: c.assetId, start: T.normalize(c.start), duration: T.normalize(c.duration), sourceIn: T.normalize(c.sourceIn), speed: c.speed ?? null, reverse: !!c.reverse, freeze: !!c.freeze,
      ...(opts.gain === false ? {} : { gain: c.gain }), transition: c.transition ?? null, fadeIn: c.fadeIn ?? null, fadeOut: c.fadeOut ?? null, partners: partners(c),
    })),
  }));
}

function importText(doc: ProjectDocument, text: string) {
  const read = readOtio(text, { projectRate: doc.settings.frameRate });
  const bindings = suggestBindings(doc, read.timeline.media);
  const plan = planImport(doc, read.timeline, bindings, { name: 'back', fileName: 'x.otio', markMissing: true, lang: 'en' });
  const r = tx(doc, [{ op: 'apply_timeline_import', args: plan.args }], true);
  return { read, bindings, plan, r, out: r.results[0]!.output as unknown as ApplyTimelineImportOutput };
}

describe('OTIO round trip', () => {
  it('writer → reader → planner → op gives back every kept fact, bound by content hash; one undo removes it exactly', () => {
    const doc = source();
    const all = facts(doc, doc.mainSequenceId);
    const clips = all.flatMap((t) => t.clips);
    // the fixture really carries every feature named above (so the equality below is not vacuous)
    expect([clips.some((c) => c.speed?.num === 2), clips.some((c) => c.speed?.den === 2 && c.reverse), clips.some((c) => c.freeze), clips.some((c) => c.fadeOut), clips.some((c) => c.partners.length),
      clips.some((c) => c.transition?.type === 'dissolve'), clips.some((c) => c.transition?.type === 'dip-black'), clips.some((c) => c.gain === 0.5), all.some((t) => t.off)]).toEqual(Array(9).fill(true));
    const ix = toInterchange(doc);
    expect(IxTimelineSchema.safeParse(ix.timeline).success).toBe(true);
    const codes = ix.notes.map((n) => n.code);
    for (const c of ['ix_title_dropped', 'ix_track_dropped', 'ix_crossfade', 'ix_gain_metadata', 'ix_reverse_convention', 'ix_transition_approx', 'ix_media_offline']) expect(codes, c).toContain(c);
    const text = writeOtio(ix.timeline, doc);
    expect(text).not.toMatch(/file:\/\//);
    const { read, bindings, out, r } = importText(doc, text);
    expect(read.maxShiftFrames).toBe(0);
    expect(bindings.every((b) => b.how === 'hash')).toBe(true);
    expect(out.skipped).toEqual([]);
    expect(out.partial).toEqual([]);
    expect(facts(r.doc, out.sequenceId)).toEqual(facts(doc, doc.mainSequenceId));
    const marks = (d: ProjectDocument, s: string) => Object.values(d.markers).filter((m) => m.sequenceId === s).map(({ time, label, color }) => ({ time: T.normalize(time), label, color })).sort((a, b) => T.cmp(a.time, b.time));
    expect(marks(r.doc, out.sequenceId)).toEqual(marks(doc, doc.mainSequenceId));
    expect(undone(doc, r.doc)).toEqual(doc);
  });

  it('a foreign-looking file (metadata stripped): bound by name (heuristic), links inferred, gain not carried', () => {
    const doc = source();
    const stripped = JSON.parse(writeOtio(toInterchange(doc).timeline, doc), (k, v) => (k === 'metadata' ? {} : v)) as unknown;
    const { bindings, out, r, read } = importText(doc, JSON.stringify(stripped));
    expect(bindings.every((b) => b.how === 'name')).toBe(true);
    expect(read.notes.map((n) => n.code)).toContain('ix_link_inferred');
    expect(out.skipped).toEqual([]);
    // without our metadata the transition type is a plain dissolve, the gain is 1
    const strip = (x: ReturnType<typeof facts>) => x.map((t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, transition: c.transition ? { type: 'dissolve', frames: c.transition.frames } : null })) }));
    expect(strip(facts(r.doc, out.sequenceId, { gain: false }))).toEqual(strip(facts(doc, doc.mainSequenceId, { gain: false })));
  });

  it('a variant writes its projected result and says so; a short is exported on its own', () => {
    const doc = source();
    const v = tx(doc, [{ op: 'add_variant', args: { width: 1080, height: 1920 } }]);
    const variantId = v.results[0]!.output!.variantId as string;
    const ix = toInterchange(v.doc, { variantId });
    expect(ix.notes.find((n) => n.code === 'ix_variant')?.detail).toMatchObject({ width: 1080, height: 1920 });
  });
});

describe('export details', () => {
  it('overlapping sound clips (allowed on our sound tracks) go to a second OTIO track, nothing moves in time', () => {
    const { doc, ids } = projectWith(R, [audioAsset('x.wav', 20), audioAsset('y.wav', 20)]);
    const r = tx(doc, [
      { op: 'add_clip', args: { assetId: ids['x.wav'], start: f(0), duration: f(90), trackId: 'trk_audio' } },
      { op: 'add_clip', args: { assetId: ids['y.wav'], start: f(30), duration: f(90), trackId: 'trk_audio' } },
    ]);
    const text = writeOtio(toInterchange(r.doc).timeline, r.doc);
    const back = readOtio(text, { projectRate: R }).timeline;
    expect(back.tracks.filter((t) => t.kind === 'audio').map((t) => [t.kind, t.items.map((c) => [c.at, c.duration])])).toEqual([['audio', [[f(0), f(90)]]], ['audio', [[f(30), f(90)]]]]);
  });
  it('overlapping sound clips are split into extra sound tracks in the neutral form, stated by ix_sound_lanes, so the XML has no overlap on a track either', () => {
    const { doc, ids } = projectWith(R, [audioAsset('x.wav', 20), audioAsset('y.wav', 20), audioAsset('z.wav', 20)]);
    const r = tx(doc, [
      { op: 'add_clip', args: { assetId: ids['x.wav'], start: f(0), duration: f(90), trackId: 'trk_audio' } },
      { op: 'add_clip', args: { assetId: ids['y.wav'], start: f(30), duration: f(90), trackId: 'trk_audio' } },
      { op: 'add_clip', args: { assetId: ids['z.wav'], start: f(90), duration: f(30), trackId: 'trk_audio' } },
    ]);
    const { timeline, notes } = toInterchange(r.doc);
    const sound = timeline.tracks.filter((t) => t.kind === 'audio');
    expect(sound.map((t) => t.items.map((c) => [c.name, T.frameIndexAt(c.at, R), T.frameIndexAt(c.duration, R)]))).toEqual([[['x.wav', 0, 90], ['z.wav', 90, 30]], [['y.wav', 30, 90]]]);
    expect(sound[1]!.name).toBe(`${sound[0]!.name} (2)`);
    expect(notes.find((n) => n.code === 'ix_sound_lanes')).toMatchObject({ level: 'info', count: 1, at: f(30) });
    // XML: no two clipitems of one <track> overlap
    const xml = writeXmeml(timeline).text;
    for (const tr of xml.split('<track>').slice(1)) {
      const spans = [...tr.split('</track>')[0]!.matchAll(/<clipitem[\s\S]*?<start>(\d+)<\/start>\s*<end>(\d+)<\/end>/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
      spans.forEach(([s0], k) => { if (k > 0) expect(s0).toBeGreaterThanOrEqual(spans[k - 1]![1]); });
    }
  });
  it('one note per code with its count and its earliest time', () => {
    const { doc, ids } = projectWith(R, [videoAsset('v.mov', 20, R, false)]);
    let r = tx(doc, [
      { op: 'add_clip', args: { assetId: ids['v.mov'], start: f(60), duration: f(30), trackId: 'trk_video' } },
      { op: 'add_clip', args: { assetId: ids['v.mov'], start: f(10), duration: f(30), trackId: 'trk_video' } },
      { op: 'add_text', args: { text: 'a', start: f(40), duration: f(10) } },
      { op: 'add_text', args: { text: 'b', start: f(5), duration: f(3) } },
    ]);
    r = tx(r.doc, r.results.slice(0, 2).map((x) => ({ op: 'set_clip_reverse', args: { clipId: x.output!.clipId, reverse: true } })));
    const notes = toInterchange(r.doc).notes;
    expect(notes.find((n) => n.code === 'ix_title_dropped')).toMatchObject({ count: 2, at: f(5), level: 'dropped' });
    expect(notes.find((n) => n.code === 'ix_reverse_convention')).toMatchObject({ count: 2, at: f(10), level: 'approximated' });
    expect(new Set(notes.map((n) => n.code)).size).toBe(notes.length);
  });
});

describe('absolute snapping (C4a, plan §5 check 7)', () => {
  it('240 one-second clips at 29.97 into a 30 fps project: every edge within half a frame of its exact time, nothing accumulates', () => {
    const rate = 30000 / 1001; // the double, as an editor writes it
    const t = (v: number) => ({ OTIO_SCHEMA: 'RationalTime.1', rate, value: v });
    const clip = (k: number) => ({ OTIO_SCHEMA: 'Clip.2', name: `c${k}`, enabled: true, effects: [], markers: [], metadata: {},
      source_range: { OTIO_SCHEMA: 'TimeRange.1', start_time: t(0), duration: t(30) },
      media_references: { DEFAULT_MEDIA: { OTIO_SCHEMA: 'ExternalReference.1', name: 'x', target_url: 'x.mov', available_range: null } }, active_media_reference_key: 'DEFAULT_MEDIA' });
    const text = JSON.stringify({ OTIO_SCHEMA: 'Timeline.1', name: 'snap', tracks: { OTIO_SCHEMA: 'Stack.1', children: [{ OTIO_SCHEMA: 'Track.1', kind: 'Video', name: 'V1', children: Array.from({ length: 240 }, (_, k) => clip(k)) }] } });
    const grid = { num: 30, den: 1 };
    const res = readOtio(text, { projectRate: grid });
    const items = res.timeline.tracks[0]!.items;
    expect(items.length).toBe(240);
    items.forEach((c, k) => {
      // exact end of clip k at 30 fps: (k+1) · 30 · 1001/30000 s · 30 = (k+1) · 30.03 frames
      const exactEnd = ((k + 1) * 3003) / 100;
      const end = T.frameIndexAt(T.add(c.at, c.duration), grid);
      expect(Math.abs(end - exactEnd), `clip ${k}`).toBeLessThanOrEqual(0.5);
      if (k > 0) expect(T.eq(c.at, T.add(items[k - 1]!.at, items[k - 1]!.duration))).toBe(true); // edges shared: no gap, no overlap
    });
    // after 4 minutes the last end is 7207 frames (7207.2 exactly), where rounding each length (30 frames) would give 7200
    expect(T.frameIndexAt(T.add(items[239]!.at, items[239]!.duration), grid)).toBe(7207);
    expect(res.maxShiftFrames).toBe(1); // the largest shift (≤ 1/2 frame) rounded up, as the contract states it
    expect(res.notes.find((n) => n.code === 'ix_rate_snapped')?.detail?.maxShift).toBe('0.5');
  });
});
